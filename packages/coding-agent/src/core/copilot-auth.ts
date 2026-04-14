import { CopilotClient, type GetAuthStatusResponse } from "@github/copilot-sdk";
import type { AuthStorage } from "./auth-storage.js";
import { CODING_AGENT_PROVIDER } from "./copilot.js";

export async function getCopilotAuthStatus(cwd: string): Promise<GetAuthStatusResponse> {
	const client = new CopilotClient({ cwd, telemetry: undefined });
	await client.start();
	try {
		return await client.getAuthStatus();
	} finally {
		await client.stop();
	}
}

export async function syncCopilotRuntimeAuth(authStorage: AuthStorage, cwd: string): Promise<GetAuthStatusResponse> {
	try {
		const status = await getCopilotAuthStatus(cwd);
		authStorage.setRuntimeAuthState(CODING_AGENT_PROVIDER, status.isAuthenticated);
		return status;
	} catch {
		authStorage.setRuntimeAuthState(CODING_AGENT_PROVIDER, false);
		return {
			isAuthenticated: false,
			statusMessage: "GitHub Copilot auth status unavailable",
		};
	}
}
