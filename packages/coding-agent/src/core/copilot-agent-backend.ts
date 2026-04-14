import {
	approveAll,
	type CopilotClientOptions,
	type CopilotSession,
	type Tool as CopilotTool,
	type MessageOptions,
	type SessionConfig,
	type SessionEvent,
} from "@github/copilot-sdk";
import type {
	AfterToolCallContext,
	AgentMessage,
	AgentState,
	AgentTool,
	BeforeToolCallContext,
	ThinkingLevel,
	ToolExecutionMode,
} from "@mariozechner/pi-agent-core";
import type {
	AssistantMessage,
	AssistantMessageEvent,
	ImageContent,
	Model,
	TextContent,
	ThinkingContent,
	ToolCall,
	ToolResultMessage,
	Transport,
	Usage,
	UserMessage,
} from "@mariozechner/pi-ai";
import { getCopilotHomeDir } from "../config.js";
import type {
	AgentBackend,
	AgentBackendAfterToolCall,
	AgentBackendBeforeToolCall,
	AgentBackendEvent,
} from "./agent-backend.js";
import { createCopilotClient } from "./copilot-auth.js";

const EMPTY_USAGE: Usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const DEFAULT_MODEL = {
	id: "gpt-4o",
	name: "gpt-4o",
	api: "openai-responses",
	provider: "github-copilot",
	baseUrl: "https://api.githubcopilot.com",
	reasoning: true,
	input: ["text"] as ("text" | "image")[],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128000,
	maxTokens: 16384,
} satisfies Model<any>;

type QueueMode = "all" | "one-at-a-time";

type MutableAgentState = Omit<AgentState, "isStreaming" | "streamingMessage" | "pendingToolCalls" | "errorMessage"> & {
	isStreaming: boolean;
	streamingMessage?: AgentMessage;
	pendingToolCalls: Set<string>;
	errorMessage?: string;
};

type ActiveRun = {
	promise: Promise<void>;
	resolve: () => void;
	abortController: AbortController;
	assistantMessage?: AssistantMessage;
	toolResults: ToolResultMessage[];
	assistantStarted: boolean;
	turnStarted: boolean;
	completed: boolean;
	messageIndexById: Map<string, number>;
	reasoningIndexById: Map<string, number>;
	toolCallNames: Map<string, string>;
	inputMessages: AgentMessage[];
};

type SdkToolExecutionCompleteEvent = Extract<SessionEvent, { type: "tool.execution_complete" }>;
type SdkToolExecutionContents = NonNullable<NonNullable<SdkToolExecutionCompleteEvent["data"]["result"]>["contents"]>;

export interface CopilotAgentBackendOptions {
	initialState?: Partial<Omit<AgentState, "pendingToolCalls" | "isStreaming" | "streamingMessage" | "errorMessage">>;
	steeringMode?: QueueMode;
	followUpMode?: QueueMode;
	sessionId?: string;
	cwd?: string;
	toolExecution?: ToolExecutionMode;
	clientOptions?: Omit<CopilotClientOptions, "cwd" | "telemetry">;
}

class PendingMessageQueue {
	private messages: AgentMessage[] = [];

	constructor(public mode: QueueMode) {}

	enqueue(message: AgentMessage): void {
		this.messages.push(message);
	}

	hasItems(): boolean {
		return this.messages.length > 0;
	}

	drain(): AgentMessage[] {
		if (this.mode === "all") {
			const drained = this.messages.slice();
			this.messages = [];
			return drained;
		}

		const first = this.messages[0];
		if (!first) {
			return [];
		}
		this.messages = this.messages.slice(1);
		return [first];
	}

	clear(): void {
		this.messages = [];
	}

	getItems(): AgentMessage[] {
		return this.messages.slice();
	}
}

function createMutableAgentState(
	initialState?: Partial<Omit<AgentState, "pendingToolCalls" | "isStreaming" | "streamingMessage" | "errorMessage">>,
): MutableAgentState {
	let tools = initialState?.tools?.slice() ?? [];
	let messages = initialState?.messages?.slice() ?? [];
	let systemPrompt = initialState?.systemPrompt ?? "";
	let model = initialState?.model ?? DEFAULT_MODEL;
	let thinkingLevel = initialState?.thinkingLevel ?? "off";

	return {
		get systemPrompt() {
			return systemPrompt;
		},
		set systemPrompt(value: string) {
			systemPrompt = value;
		},
		get model() {
			return model;
		},
		set model(value: Model<any>) {
			model = value;
		},
		get thinkingLevel() {
			return thinkingLevel;
		},
		set thinkingLevel(value: ThinkingLevel) {
			thinkingLevel = value;
		},
		get tools() {
			return tools;
		},
		set tools(nextTools: AgentTool<any>[]) {
			tools = nextTools.slice();
		},
		get messages() {
			return messages;
		},
		set messages(nextMessages: AgentMessage[]) {
			messages = nextMessages.slice();
		},
		isStreaming: false,
		streamingMessage: undefined,
		pendingToolCalls: new Set<string>(),
		errorMessage: undefined,
	};
}

function cloneUsage(usage: Usage): Usage {
	return {
		input: usage.input,
		output: usage.output,
		cacheRead: usage.cacheRead,
		cacheWrite: usage.cacheWrite,
		totalTokens: usage.totalTokens,
		cost: { ...usage.cost },
	};
}

function createAssistantMessage(model: Model<any>): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: cloneUsage(EMPTY_USAGE),
		stopReason: "stop",
		timestamp: Date.now(),
	};
}

function createAssistantMessageEvent(
	type: AssistantMessageEvent["type"],
	partial: AssistantMessage,
	extra: Partial<AssistantMessageEvent> = {},
): AssistantMessageEvent {
	const base = { type, partial } as AssistantMessageEvent;
	return { ...base, ...extra } as AssistantMessageEvent;
}

function extractPrompt(
	message: AgentMessage,
): { prompt: string; attachments?: MessageOptions["attachments"] } | undefined {
	if (message.role !== "user") {
		return undefined;
	}

	if (typeof message.content === "string") {
		return { prompt: message.content };
	}

	const textParts: string[] = [];
	const attachments: NonNullable<MessageOptions["attachments"]> = [];
	for (const part of message.content) {
		if (part.type === "text") {
			textParts.push(part.text);
			continue;
		}
		attachments.push({
			type: "blob",
			data: part.data,
			mimeType: part.mimeType,
		});
	}

	return {
		prompt: textParts.join("\n"),
		attachments: attachments.length > 0 ? attachments : undefined,
	};
}

function mapThinkingLevel(level: ThinkingLevel | "off"): SessionConfig["reasoningEffort"] | undefined {
	if (level === "off") return undefined;
	if (level === "minimal") return "low";
	return level;
}

function toolResultToSdkResult(
	result: { content: Array<TextContent | ImageContent>; details: unknown },
	isError: boolean,
) {
	const textParts = result.content.filter((content): content is TextContent => content.type === "text");
	const imageParts = result.content.filter((content): content is ImageContent => content.type === "image");
	return {
		textResultForLlm: textParts.map((content) => content.text).join("\n"),
		binaryResultsForLlm: imageParts.map((content) => ({
			data: content.data,
			mimeType: content.mimeType,
			type: "image",
		})),
		resultType: isError ? "failure" : "success",
		sessionLog: typeof result.details === "string" ? result.details : undefined,
	};
}

function sdkContentToPiContent(contents: SdkToolExecutionContents): Array<TextContent | ImageContent> {
	if (!contents || contents.length === 0) {
		return [];
	}

	const mapped: Array<TextContent | ImageContent> = [];
	for (const content of contents) {
		if (content.type === "text" || content.type === "terminal") {
			mapped.push({ type: "text", text: content.text });
			continue;
		}
		if (content.type === "image") {
			mapped.push({ type: "image", data: content.data, mimeType: content.mimeType });
		}
	}
	return mapped;
}

export class CopilotAgentBackend implements AgentBackend {
	readonly kind = "copilot-sdk" as const;
	private readonly stateImpl: MutableAgentState;
	private readonly listeners = new Set<(event: AgentBackendEvent, signal: AbortSignal) => Promise<void> | void>();
	private readonly steeringQueue: PendingMessageQueue;
	private readonly followUpQueue: PendingMessageQueue;
	private readonly client: ReturnType<typeof createCopilotClient>;
	private session?: CopilotSession;
	private sessionCreated = false;
	private sessionUnsubscribers: Array<() => void> = [];
	private activeRun?: ActiveRun;
	private readonly cwd: string;
	private readonly sessionId?: string;

	beforeToolCall?: AgentBackendBeforeToolCall;
	afterToolCall?: AgentBackendAfterToolCall;
	transport: Transport;
	streamFn = async () => {
		throw new Error("CopilotAgentBackend routes model calls through @github/copilot-sdk sessions.");
	};

	constructor(options: CopilotAgentBackendOptions = {}) {
		this.stateImpl = createMutableAgentState(options.initialState);
		this.steeringQueue = new PendingMessageQueue(options.steeringMode ?? "one-at-a-time");
		this.followUpQueue = new PendingMessageQueue(options.followUpMode ?? "one-at-a-time");
		this.cwd = options.cwd ?? process.cwd();
		this.sessionId = options.sessionId;
		void options.toolExecution satisfies ToolExecutionMode | undefined;
		this.transport = options.initialState?.model ? "sse" : "auto";
		this.client = createCopilotClient(this.cwd, {
			...(options.clientOptions ?? {}),
		});
	}

	get state(): AgentState {
		return this.stateImpl;
	}

	get steeringMode(): QueueMode {
		return this.steeringQueue.mode;
	}

	set steeringMode(mode: QueueMode) {
		this.steeringQueue.mode = mode;
	}

	get followUpMode(): QueueMode {
		return this.followUpQueue.mode;
	}

	set followUpMode(mode: QueueMode) {
		this.followUpQueue.mode = mode;
	}

	get signal(): AbortSignal | undefined {
		return this.activeRun?.abortController.signal;
	}

	subscribe(listener: (event: AgentBackendEvent, signal: AbortSignal) => Promise<void> | void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	steer(message: AgentMessage): void {
		this.steeringQueue.enqueue(message);
	}

	followUp(message: AgentMessage): void {
		this.followUpQueue.enqueue(message);
	}

	replaceMessages(messages: AgentMessage[]): void {
		this.stateImpl.messages = messages;
		this.sessionCreated = false;
		this.stateImpl.streamingMessage = undefined;
		this.stateImpl.pendingToolCalls = new Set<string>();
		void this.session?.disconnect();
		this.session = undefined;
		this.clearSessionListeners();
	}

	clearAllQueues(): void {
		this.steeringQueue.clear();
		this.followUpQueue.clear();
	}

	hasQueuedMessages(): boolean {
		return this.steeringQueue.hasItems() || this.followUpQueue.hasItems();
	}

	abort(): void {
		this.activeRun?.abortController.abort();
		void this.session?.abort();
	}

	async waitForIdle(): Promise<void> {
		await this.activeRun?.promise;
	}

	async prompt(message: AgentMessage | AgentMessage[]): Promise<void> {
		if (this.activeRun) {
			throw new Error(
				"Agent is already processing a prompt. Use steer() or followUp() to queue messages, or wait for completion.",
			);
		}

		const messages = Array.isArray(message) ? message : [message];
		const historyBeforePrompt = this.stateImpl.messages.slice();
		const shouldReplayContext = !this.sessionCreated && historyBeforePrompt.length > 0;
		await this.runWithLifecycle(messages, async () => {
			const session = await this.ensureSession();
			for (const entry of messages) {
				await this.processInputMessage(entry);
			}

			const promptMessage = this.findLastUserMessage(messages);
			if (!promptMessage) {
				return;
			}

			const prompt = extractPrompt(promptMessage);
			if (!prompt) {
				return;
			}

			await session.send({
				...prompt,
				prompt: shouldReplayContext ? this.buildReplayPrompt(historyBeforePrompt, prompt.prompt) : prompt.prompt,
				mode: "immediate",
			});
			await this.waitForSessionIdle();
		});
	}

	async continue(): Promise<void> {
		if (this.activeRun) {
			throw new Error("Agent is already processing. Wait for completion before continuing.");
		}

		const queuedSteering = this.steeringQueue.drain();
		if (queuedSteering.length > 0) {
			await this.prompt(queuedSteering);
			return;
		}

		const queuedFollowUps = this.followUpQueue.drain();
		if (queuedFollowUps.length > 0) {
			await this.prompt(queuedFollowUps);
			return;
		}

		const lastUserMessage = this.findLastUserMessage(this.stateImpl.messages);
		if (!lastUserMessage) {
			throw new Error("No messages to continue from");
		}

		await this.prompt(lastUserMessage);
	}

	private async runWithLifecycle(inputMessages: AgentMessage[], work: () => Promise<void>): Promise<void> {
		const abortController = new AbortController();
		let resolvePromise = () => {};
		const promise = new Promise<void>((resolve) => {
			resolvePromise = resolve;
		});
		this.activeRun = {
			promise,
			resolve: resolvePromise,
			abortController,
			toolResults: [],
			assistantStarted: false,
			turnStarted: false,
			completed: false,
			messageIndexById: new Map<string, number>(),
			reasoningIndexById: new Map<string, number>(),
			toolCallNames: new Map<string, string>(),
			inputMessages,
		};
		this.stateImpl.isStreaming = true;
		this.stateImpl.streamingMessage = undefined;
		this.stateImpl.errorMessage = undefined;

		await this.emit({ type: "agent_start" });

		try {
			await work();
		} catch (error) {
			await this.handleRunFailure(error);
		} finally {
			if (!this.activeRun?.completed) {
				await this.completeRun();
			}
		}
	}

	private async handleRunFailure(error: unknown): Promise<void> {
		const currentRun = this.activeRun;
		if (!currentRun) {
			return;
		}

		const message = currentRun.assistantMessage ?? createAssistantMessage(this.stateImpl.model);
		message.content = message.content.length > 0 ? message.content : [{ type: "text", text: "" }];
		message.stopReason = currentRun.abortController.signal.aborted ? "aborted" : "error";
		message.errorMessage = error instanceof Error ? error.message : String(error);
		message.timestamp = Date.now();
		if (!currentRun.assistantStarted) {
			await this.emit({ type: "message_start", message });
		}
		this.stateImpl.streamingMessage = undefined;
		this.stateImpl.messages.push(message);
		this.stateImpl.errorMessage = message.errorMessage;
		await this.emit({ type: "message_end", message });
	}

	private async completeRun(): Promise<void> {
		const currentRun = this.activeRun;
		if (!currentRun || currentRun.completed) {
			return;
		}
		currentRun.completed = true;

		const assistantMessage = currentRun.assistantMessage;
		if (currentRun.turnStarted && assistantMessage) {
			await this.emit({
				type: "turn_end",
				message: assistantMessage,
				toolResults: currentRun.toolResults,
			});
		}

		this.stateImpl.isStreaming = false;
		this.stateImpl.streamingMessage = undefined;
		this.stateImpl.pendingToolCalls = new Set<string>();
		await this.emit({ type: "agent_end", messages: this.stateImpl.messages.slice() });

		currentRun.resolve();
		this.activeRun = undefined;
	}

	private async ensureSession(): Promise<CopilotSession> {
		await this.client.start();
		await this.session?.disconnect();
		this.clearSessionListeners();

		const config = this.buildSessionConfig();
		this.session =
			this.sessionCreated && this.sessionId
				? await this.client.resumeSession(this.sessionId, config)
				: await this.client.createSession(config);
		this.sessionCreated = true;
		this.attachSessionListeners(this.session);
		return this.session;
	}

	private buildSessionConfig(): SessionConfig {
		return {
			sessionId: this.sessionId,
			model: this.stateImpl.model.id,
			reasoningEffort: mapThinkingLevel(this.stateImpl.thinkingLevel),
			configDir: getCopilotHomeDir(),
			systemMessage: {
				mode: "replace",
				content: this.stateImpl.systemPrompt,
			},
			tools: this.translateTools(this.stateImpl.tools),
			availableTools: this.stateImpl.tools.map((tool) => tool.name),
			onPermissionRequest: approveAll,
			workingDirectory: this.cwd,
			streaming: true,
			enableConfigDiscovery: false,
		};
	}

	private translateTools(tools: AgentTool<any>[]): CopilotTool[] {
		return tools.map((tool) => ({
			name: tool.name,
			description: tool.description,
			parameters: tool.parameters as Record<string, unknown>,
			overridesBuiltInTool: true,
			handler: async (args) => {
				const currentRun = this.activeRun;
				const assistantMessage = currentRun?.assistantMessage ?? createAssistantMessage(this.stateImpl.model);
				const preparedArgs = (tool.prepareArguments ? tool.prepareArguments(args) : args) as Record<
					string,
					unknown
				>;

				if (this.beforeToolCall) {
					const beforeResult = await this.beforeToolCall(
						{
							assistantMessage,
							toolCall: {
								type: "toolCall",
								id: currentRun?.assistantMessage?.responseId ?? tool.name,
								name: tool.name,
								arguments: preparedArgs,
							},
							args: preparedArgs,
							context: {
								systemPrompt: this.stateImpl.systemPrompt,
								messages: this.stateImpl.messages.slice(),
								tools: this.stateImpl.tools.slice(),
							},
						} satisfies BeforeToolCallContext,
						this.signal,
					);
					if (beforeResult?.block) {
						return toolResultToSdkResult(
							{
								content: [{ type: "text", text: beforeResult.reason || "Tool execution was blocked" }],
								details: {},
							},
							true,
						);
					}
				}

				let isError = false;
				let result: { content: Array<TextContent | ImageContent>; details: unknown };
				try {
					result = await tool.execute(
						currentRun?.assistantMessage?.responseId ?? tool.name,
						preparedArgs as never,
						this.signal,
						(partialResult) => {
							void this.emit({
								type: "tool_execution_update",
								toolCallId: currentRun?.assistantMessage?.responseId ?? tool.name,
								toolName: tool.name,
								args: preparedArgs,
								partialResult,
							});
						},
					);
				} catch (error) {
					isError = true;
					result = {
						content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
						details: {},
					};
				}

				if (this.afterToolCall) {
					const afterResult = await this.afterToolCall(
						{
							assistantMessage,
							toolCall: {
								type: "toolCall",
								id: currentRun?.assistantMessage?.responseId ?? tool.name,
								name: tool.name,
								arguments: preparedArgs,
							},
							args: preparedArgs,
							result,
							isError,
							context: {
								systemPrompt: this.stateImpl.systemPrompt,
								messages: this.stateImpl.messages.slice(),
								tools: this.stateImpl.tools.slice(),
							},
						} satisfies AfterToolCallContext,
						this.signal,
					);
					if (afterResult) {
						result = {
							content: afterResult.content ?? result.content,
							details: afterResult.details ?? result.details,
						};
						isError = afterResult.isError ?? isError;
					}
				}

				return toolResultToSdkResult(result, isError);
			},
		}));
	}

	private attachSessionListeners(session: CopilotSession): void {
		this.sessionUnsubscribers.push(
			session.on((event) => {
				void this.handleSessionEvent(event);
			}),
		);
	}

	private clearSessionListeners(): void {
		for (const unsubscribe of this.sessionUnsubscribers) {
			unsubscribe();
		}
		this.sessionUnsubscribers = [];
	}

	private async handleSessionEvent(event: SessionEvent): Promise<void> {
		const currentRun = this.activeRun;
		if (!currentRun) {
			return;
		}

		switch (event.type) {
			case "assistant.turn_start": {
				if (!currentRun.turnStarted) {
					currentRun.turnStarted = true;
					await this.emit({ type: "turn_start" });
				}
				break;
			}
			case "assistant.reasoning_delta": {
				await this.ensureAssistantStarted();
				const assistantMessage = currentRun.assistantMessage;
				if (!assistantMessage) break;
				const contentIndex = this.ensureReasoningContent(currentRun, event.data.reasoningId, assistantMessage);
				const content = assistantMessage.content[contentIndex] as ThinkingContent;
				content.thinking += event.data.deltaContent;
				assistantMessage.timestamp = Date.now();
				this.stateImpl.streamingMessage = assistantMessage;
				await this.emit({
					type: "message_update",
					message: assistantMessage,
					assistantMessageEvent: createAssistantMessageEvent("thinking_delta", assistantMessage, {
						contentIndex,
						delta: event.data.deltaContent,
					}),
				});
				break;
			}
			case "assistant.message_delta": {
				await this.ensureAssistantStarted();
				const assistantMessage = currentRun.assistantMessage;
				if (!assistantMessage) break;
				const contentIndex = this.ensureTextContent(currentRun, event.data.messageId, assistantMessage);
				const content = assistantMessage.content[contentIndex] as TextContent;
				content.text += event.data.deltaContent;
				assistantMessage.timestamp = Date.now();
				this.stateImpl.streamingMessage = assistantMessage;
				await this.emit({
					type: "message_update",
					message: assistantMessage,
					assistantMessageEvent: createAssistantMessageEvent("text_delta", assistantMessage, {
						contentIndex,
						delta: event.data.deltaContent,
					}),
				});
				break;
			}
			case "assistant.message": {
				await this.ensureAssistantStarted();
				const assistantMessage = currentRun.assistantMessage;
				if (!assistantMessage) break;
				assistantMessage.timestamp = Date.now();
				assistantMessage.content = this.buildAssistantContent(assistantMessage, event.data);
				assistantMessage.stopReason =
					event.data.toolRequests && event.data.toolRequests.length > 0 ? "toolUse" : "stop";
				assistantMessage.responseId = event.data.messageId;
				assistantMessage.errorMessage = undefined;
				for (const toolRequest of event.data.toolRequests ?? []) {
					currentRun.toolCallNames.set(toolRequest.toolCallId, toolRequest.name);
				}
				this.stateImpl.streamingMessage = assistantMessage;
				break;
			}
			case "assistant.usage": {
				const assistantMessage = currentRun.assistantMessage;
				if (!assistantMessage) break;
				assistantMessage.usage = {
					input: event.data.inputTokens ?? 0,
					output: event.data.outputTokens ?? 0,
					cacheRead: event.data.cacheReadTokens ?? 0,
					cacheWrite: event.data.cacheWriteTokens ?? 0,
					totalTokens:
						(event.data.inputTokens ?? 0) +
						(event.data.outputTokens ?? 0) +
						(event.data.cacheReadTokens ?? 0) +
						(event.data.cacheWriteTokens ?? 0),
					cost: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						total: event.data.cost ?? 0,
					},
				};
				break;
			}
			case "tool.execution_start": {
				const pending = new Set(this.stateImpl.pendingToolCalls);
				pending.add(event.data.toolCallId);
				this.stateImpl.pendingToolCalls = pending;
				currentRun.toolCallNames.set(event.data.toolCallId, event.data.toolName);
				await this.emit({
					type: "tool_execution_start",
					toolCallId: event.data.toolCallId,
					toolName: event.data.toolName,
					args: event.data.arguments ?? {},
				});
				break;
			}
			case "tool.execution_partial_result": {
				await this.emit({
					type: "tool_execution_update",
					toolCallId: event.data.toolCallId,
					toolName: currentRun.toolCallNames.get(event.data.toolCallId) ?? event.data.toolCallId,
					args: {},
					partialResult: { content: [{ type: "text", text: event.data.partialOutput }], details: {} },
				});
				break;
			}
			case "tool.execution_progress": {
				await this.emit({
					type: "tool_execution_update",
					toolCallId: event.data.toolCallId,
					toolName: currentRun.toolCallNames.get(event.data.toolCallId) ?? event.data.toolCallId,
					args: {},
					partialResult: { content: [{ type: "text", text: event.data.progressMessage }], details: {} },
				});
				break;
			}
			case "tool.execution_complete": {
				const pending = new Set(this.stateImpl.pendingToolCalls);
				pending.delete(event.data.toolCallId);
				this.stateImpl.pendingToolCalls = pending;
				const toolName = currentRun.toolCallNames.get(event.data.toolCallId) ?? event.data.toolCallId;
				const content: Array<TextContent | ImageContent> = event.data.result?.contents
					? sdkContentToPiContent(event.data.result.contents)
					: [
							{
								type: "text" as const,
								text:
									event.data.result?.detailedContent ??
									event.data.result?.content ??
									event.data.error?.message ??
									"",
							},
						];
				const toolResult: ToolResultMessage = {
					role: "toolResult",
					toolCallId: event.data.toolCallId,
					toolName,
					content,
					details: event.data.toolTelemetry ?? event.data.result,
					isError: !event.data.success,
					timestamp: Date.now(),
				};
				currentRun.toolResults.push(toolResult);
				await this.emit({
					type: "tool_execution_end",
					toolCallId: event.data.toolCallId,
					toolName,
					result: {
						content: toolResult.content,
						details: toolResult.details,
					},
					isError: toolResult.isError,
				});
				this.stateImpl.messages.push(toolResult);
				await this.emit({ type: "message_start", message: toolResult });
				await this.emit({ type: "message_end", message: toolResult });
				break;
			}
			case "session.error": {
				throw new Error(event.data.message);
			}
			case "session.idle": {
				const assistantMessage = currentRun.assistantMessage;
				if (assistantMessage) {
					this.stateImpl.messages.push(assistantMessage);
					this.stateImpl.streamingMessage = undefined;
					if (assistantMessage.stopReason === "error" || assistantMessage.stopReason === "aborted") {
						this.stateImpl.errorMessage = assistantMessage.errorMessage;
					}
					await this.emit({ type: "message_end", message: assistantMessage });
				}
				await this.completeRun();
				break;
			}
		}
	}

	private buildAssistantContent(
		assistantMessage: AssistantMessage,
		messageData: Extract<SessionEvent, { type: "assistant.message" }>["data"],
	): Array<TextContent | ThinkingContent | ToolCall> {
		const content: Array<TextContent | ThinkingContent | ToolCall> = assistantMessage.content.filter(
			(entry): entry is TextContent | ThinkingContent => entry.type === "text" || entry.type === "thinking",
		);
		for (const toolRequest of messageData.toolRequests ?? []) {
			content.push({
				type: "toolCall",
				id: toolRequest.toolCallId,
				name: toolRequest.name,
				arguments: (toolRequest.arguments ?? {}) as Record<string, unknown>,
			});
		}
		if (content.length === 0 && messageData.content.length > 0) {
			content.push({ type: "text", text: messageData.content });
		}
		return content;
	}

	private async ensureAssistantStarted(): Promise<void> {
		const currentRun = this.activeRun;
		if (!currentRun || currentRun.assistantStarted) {
			return;
		}

		currentRun.assistantMessage = createAssistantMessage(this.stateImpl.model);
		currentRun.assistantStarted = true;
		this.stateImpl.streamingMessage = currentRun.assistantMessage;
		await this.emit({ type: "message_start", message: currentRun.assistantMessage });
	}

	private ensureTextContent(currentRun: ActiveRun, messageId: string, assistantMessage: AssistantMessage): number {
		const existingIndex = currentRun.messageIndexById.get(messageId);
		if (existingIndex !== undefined) {
			return existingIndex;
		}
		const index = assistantMessage.content.push({ type: "text", text: "" }) - 1;
		currentRun.messageIndexById.set(messageId, index);
		return index;
	}

	private ensureReasoningContent(
		currentRun: ActiveRun,
		reasoningId: string,
		assistantMessage: AssistantMessage,
	): number {
		const existingIndex = currentRun.reasoningIndexById.get(reasoningId);
		if (existingIndex !== undefined) {
			return existingIndex;
		}
		const index = assistantMessage.content.push({ type: "thinking", thinking: "" }) - 1;
		currentRun.reasoningIndexById.set(reasoningId, index);
		return index;
	}

	private async processInputMessage(message: AgentMessage): Promise<void> {
		await this.emit({ type: "message_start", message });
		this.stateImpl.messages.push(message);
		await this.emit({ type: "message_end", message });
	}

	private buildReplayPrompt(history: AgentMessage[], currentPrompt: string): string {
		const serializedHistory = history
			.filter((message) => message.role === "user" || message.role === "assistant" || message.role === "toolResult")
			.map((message) => {
				if (message.role === "user") {
					return `<user>${this.renderUserContent(message.content)}</user>`;
				}
				if (message.role === "toolResult") {
					return `<tool_result name="${message.toolName}" id="${message.toolCallId}" error="${message.isError}">${this.renderToolResultContent(message.content)}</tool_result>`;
				}
				return `<assistant>${this.renderAssistantContent(message)}</assistant>`;
			})
			.join("\n\n");

		return [
			"The following pi conversation transcript is the current local session context. Use it as prior conversation state.",
			"<pi_transcript>",
			serializedHistory,
			"</pi_transcript>",
			"Continue from that context and respond to the following user message:",
			currentPrompt,
		].join("\n\n");
	}

	private renderUserContent(content: UserMessage["content"]): string {
		if (typeof content === "string") {
			return content;
		}
		return content
			.map((part) => {
				if (part.type === "text") {
					return part.text;
				}
				return `[image:${part.mimeType}]`;
			})
			.join("\n");
	}

	private renderAssistantContent(message: AssistantMessage): string {
		return message.content
			.map((part) => {
				if (part.type === "text") {
					return part.text;
				}
				if (part.type === "thinking") {
					return `<thinking>${part.thinking}</thinking>`;
				}
				return `<tool_call name="${part.name}" id="${part.id}">${JSON.stringify(part.arguments)}</tool_call>`;
			})
			.join("\n");
	}

	private renderToolResultContent(content: Array<TextContent | ImageContent>): string {
		return content
			.map((part) => {
				if (part.type === "text") {
					return part.text;
				}
				return `[image:${part.mimeType}]`;
			})
			.join("\n");
	}

	private findLastUserMessage(messages: AgentMessage[]): Extract<AgentMessage, { role: "user" }> | undefined {
		for (let i = messages.length - 1; i >= 0; i--) {
			const entry = messages[i];
			if (entry.role === "user") {
				return entry;
			}
		}
		return undefined;
	}

	private async waitForSessionIdle(): Promise<void> {
		const currentRun = this.activeRun;
		if (!currentRun) {
			return;
		}
		await currentRun.promise;
	}

	private async emit(event: AgentBackendEvent): Promise<void> {
		const signal = this.activeRun?.abortController.signal;
		if (!signal) {
			return;
		}
		for (const listener of this.listeners) {
			await listener(event, signal);
		}
	}
}

export function createCopilotAgentBackend(options: CopilotAgentBackendOptions = {}): AgentBackend {
	return new CopilotAgentBackend(options);
}
