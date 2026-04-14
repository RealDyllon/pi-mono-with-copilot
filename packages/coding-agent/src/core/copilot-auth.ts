import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CopilotClient, type CopilotClientOptions, type GetAuthStatusResponse } from "@github/copilot-sdk";
import { getCopilotConfigPath, getCopilotHomeDir } from "../config.js";
import type { AuthStorage } from "./auth-storage.js";
import { CODING_AGENT_PROVIDER } from "./copilot.js";

type CopilotConfig = {
	storeTokenPlaintext?: boolean;
};

export function ensureCopilotStorageConfig(): void {
	const configPath = getCopilotConfigPath();
	const configDir = dirname(configPath);
	if (!existsSync(configDir)) {
		mkdirSync(configDir, { recursive: true, mode: 0o700 });
	}

	let config: CopilotConfig = {};
	if (existsSync(configPath)) {
		config = JSON.parse(readFileSync(configPath, "utf-8")) as CopilotConfig;
	}

	if (config.storeTokenPlaintext === true) {
		return;
	}

	writeFileSync(configPath, JSON.stringify({ ...config, storeTokenPlaintext: true }, null, 2), "utf-8");
	chmodSync(configPath, 0o600);
}

export function getCopilotCliEnv(baseEnv: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
	ensureCopilotStorageConfig();
	return {
		...baseEnv,
		COPILOT_HOME: getCopilotHomeDir(),
		COPILOT_DISABLE_KEYTAR: "1",
	};
}

export function createCopilotClient(
	cwd: string,
	options: Omit<CopilotClientOptions, "cwd" | "telemetry" | "env"> = {},
): CopilotClient {
	return new CopilotClient({
		...options,
		cwd,
		env: getCopilotCliEnv(),
		telemetry: undefined,
	});
}

export async function getCopilotAuthStatus(cwd: string): Promise<GetAuthStatusResponse> {
	const client = createCopilotClient(cwd);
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
