import type { Api, Model } from "@mariozechner/pi-ai";

export const CODING_AGENT_PROVIDER = "github-copilot";
export const CODING_AGENT_PROVIDER_NAME = "GitHub Copilot";
export const CODING_AGENT_DEFAULT_MODEL = "gpt-4o";
export const CODING_AGENT_MCP_PACKAGE = "npm:pi-mcp-adapter";
export const CODING_AGENT_MCP_PACKAGE_NAME = "pi-mcp-adapter";

export function isCodingAgentMcpPackageSource(source: string): boolean {
	if (!source.startsWith("npm:")) {
		return false;
	}

	const spec = source.slice("npm:".length).trim();
	const match = spec.match(/^(@?[^@]+(?:\/[^@]+)?)(?:@.+)?$/);
	const packageName = match?.[1] ?? spec;
	return packageName === CODING_AGENT_MCP_PACKAGE_NAME;
}

export function isCodingAgentProvider(provider: string | undefined): provider is typeof CODING_AGENT_PROVIDER {
	return provider === CODING_AGENT_PROVIDER;
}

export function filterCodingAgentModels<T extends Model<Api>>(models: readonly T[]): T[] {
	return models.filter((model) => model.provider === CODING_AGENT_PROVIDER);
}

export function getCodingAgentProviderError(_provider: string): string {
	return `Only ${CODING_AGENT_PROVIDER_NAME} is supported. Use --provider ${CODING_AGENT_PROVIDER} or omit --provider.`;
}
