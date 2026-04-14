import type {
	AfterToolCallContext,
	AfterToolCallResult,
	AgentEvent,
	AgentMessage,
	AgentState,
	AgentTool,
	BeforeToolCallContext,
	BeforeToolCallResult,
	StreamFn,
} from "@mariozechner/pi-agent-core";
import type { Transport } from "@mariozechner/pi-ai";

export type AgentBackendEvent = AgentEvent;
export type AgentBackendMessage = AgentMessage;
export type AgentBackendState = AgentState;
export type AgentBackendTool = AgentTool;
export type AgentBackendBeforeToolCall = (
	context: BeforeToolCallContext,
	signal?: AbortSignal,
) => Promise<BeforeToolCallResult | undefined>;
export type AgentBackendAfterToolCall = (
	context: AfterToolCallContext,
	signal?: AbortSignal,
) => Promise<AfterToolCallResult | undefined>;

export interface AgentBackend {
	readonly kind?: "legacy" | "copilot-sdk";
	state: AgentBackendState;
	beforeToolCall?: AgentBackendBeforeToolCall;
	afterToolCall?: AgentBackendAfterToolCall;
	streamFn: StreamFn;
	transport: Transport;
	steeringMode: "all" | "one-at-a-time";
	followUpMode: "all" | "one-at-a-time";
	readonly signal: AbortSignal | undefined;
	subscribe(listener: (event: AgentBackendEvent, signal: AbortSignal) => Promise<void> | void): () => void;
	prompt(message: AgentBackendMessage | AgentBackendMessage[]): Promise<void>;
	continue(): Promise<void>;
	steer(message: AgentBackendMessage): void;
	followUp(message: AgentBackendMessage): void;
	replaceMessages?(messages: AgentBackendMessage[]): void;
	clearAllQueues(): void;
	hasQueuedMessages(): boolean;
	abort(): void;
	waitForIdle(): Promise<void>;
}
