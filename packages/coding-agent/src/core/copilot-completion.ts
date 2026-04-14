import { approveAll } from "@github/copilot-sdk";
import { getCopilotHomeDir } from "../config.js";
import { createCopilotClient } from "./copilot-auth.js";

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
	const client = createCopilotClient(options.cwd);
	await client.start();
	const session = await client.createSession({
		model: options.model,
		reasoningEffort: options.reasoningEffort,
		configDir: getCopilotHomeDir(),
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
