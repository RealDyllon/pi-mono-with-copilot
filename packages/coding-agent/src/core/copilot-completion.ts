import { approveAll, CopilotClient } from "@github/copilot-sdk";

export interface CopilotCompletionOptions {
	cwd: string;
	model: string;
	systemPrompt: string;
	prompt: string;
	signal?: AbortSignal;
	maxTokens?: number;
	reasoningEffort?: "low" | "medium" | "high" | "xhigh";
}

export interface CopilotCompletionResult {
	text: string;
	aborted?: boolean;
	error?: string;
}

export async function completeWithCopilotSdk(options: CopilotCompletionOptions): Promise<CopilotCompletionResult> {
	const client = new CopilotClient({ cwd: options.cwd, telemetry: undefined });
	await client.start();
	const session = await client.createSession({
		model: options.model,
		reasoningEffort: options.reasoningEffort,
		systemMessage: { mode: "replace", content: options.systemPrompt },
		tools: [],
		availableTools: [],
		onPermissionRequest: approveAll,
		workingDirectory: options.cwd,
		streaming: true,
		enableConfigDiscovery: false,
	});

	const abortHandler = () => {
		void session.abort();
	};

	if (options.signal) {
		options.signal.addEventListener("abort", abortHandler, { once: true });
	}

	try {
		const response = await session.sendAndWait({ prompt: options.prompt, mode: "immediate" }, 120000);
		if (options.signal?.aborted) {
			return { text: "", aborted: true };
		}
		return {
			text: response?.data.content ?? "",
		};
	} catch (error) {
		if (options.signal?.aborted) {
			return { text: "", aborted: true };
		}
		return {
			text: "",
			error: error instanceof Error ? error.message : String(error),
		};
	} finally {
		options.signal?.removeEventListener("abort", abortHandler);
		await session.disconnect();
		await client.stop();
	}
}
