import { Agent, type AgentMessage, type AgentOptions, type StreamFn } from "@mariozechner/pi-agent-core";
import type { Transport } from "@mariozechner/pi-ai";
import type {
	AgentBackend,
	AgentBackendAfterToolCall,
	AgentBackendBeforeToolCall,
	AgentBackendEvent,
	AgentBackendState,
} from "./agent-backend.js";

export class LegacyAgentBackend implements AgentBackend {
	private readonly agent: Agent;
	readonly kind = "legacy" as const;

	constructor(options: AgentOptions) {
		this.agent = new Agent(options);
	}

	get state(): AgentBackendState {
		return this.agent.state;
	}

	get beforeToolCall(): AgentBackendBeforeToolCall | undefined {
		return this.agent.beforeToolCall;
	}

	set beforeToolCall(value: AgentBackendBeforeToolCall | undefined) {
		this.agent.beforeToolCall = value;
	}

	get afterToolCall(): AgentBackendAfterToolCall | undefined {
		return this.agent.afterToolCall;
	}

	set afterToolCall(value: AgentBackendAfterToolCall | undefined) {
		this.agent.afterToolCall = value;
	}

	get streamFn(): StreamFn {
		return this.agent.streamFn;
	}

	set streamFn(value: StreamFn) {
		this.agent.streamFn = value;
	}

	get transport(): Transport {
		return this.agent.transport;
	}

	set transport(value: Transport) {
		this.agent.transport = value;
	}

	get steeringMode(): "all" | "one-at-a-time" {
		return this.agent.steeringMode;
	}

	set steeringMode(value: "all" | "one-at-a-time") {
		this.agent.steeringMode = value;
	}

	get followUpMode(): "all" | "one-at-a-time" {
		return this.agent.followUpMode;
	}

	set followUpMode(value: "all" | "one-at-a-time") {
		this.agent.followUpMode = value;
	}

	get signal(): AbortSignal | undefined {
		return this.agent.signal;
	}

	subscribe(listener: (event: AgentBackendEvent, signal: AbortSignal) => Promise<void> | void): () => void {
		return this.agent.subscribe(listener);
	}

	async prompt(message: AgentMessage | AgentMessage[]): Promise<void> {
		await this.agent.prompt(message);
	}

	async continue(): Promise<void> {
		await this.agent.continue();
	}

	steer(message: AgentMessage): void {
		this.agent.steer(message);
	}

	followUp(message: AgentMessage): void {
		this.agent.followUp(message);
	}

	replaceMessages(messages: AgentMessage[]): void {
		this.agent.state.messages = messages;
	}

	clearAllQueues(): void {
		this.agent.clearAllQueues();
	}

	hasQueuedMessages(): boolean {
		return this.agent.hasQueuedMessages();
	}

	abort(): void {
		this.agent.abort();
	}

	async waitForIdle(): Promise<void> {
		await this.agent.waitForIdle();
	}
}

export function createLegacyAgentBackend(options: AgentOptions): AgentBackend {
	return new LegacyAgentBackend(options);
}
