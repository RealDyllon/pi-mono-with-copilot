## tinaca - This Is Not A Coding Agent. 

Agents are autonomous. Instruments require you.

This not a coding agent. This is a coding **instrument**.

✅ Uses official Copilot SDK!
✅ No MCP support!
✅ No telemetry!
✅ No share functionality!
✅ No web UI! [In Progress]

It's basically like using Copilot in your IDE!

# tinaca Monorepo

> **Looking for the tinaca coding instrument?** See **[packages/coding-agent](packages/coding-agent)** for installation and usage.

Tools for building AI instruments and managing LLM deployments.

## Packages

| Package | Description |
|---------|-------------|
| **[@repo/tinaca-ai](packages/ai)** | Unified multi-provider LLM API (OpenAI, Anthropic, Google, etc.) |
| **[@repo/tinaca-agent-core](packages/agent)** | Instrument runtime with tool calling and state management |
| **[@repo/tinaca-coding-agent](packages/coding-agent)** | Interactive coding agent CLI |
| **[@repo/tinaca-mom](packages/mom)** | Slack bot that delegates messages to the tinaca coding agent |
| **[@repo/tinaca-tui](packages/tui)** | Terminal UI library with differential rendering |
| **[@repo/tinaca-web-ui](packages/web-ui)** | Web components for AI chat interfaces |
| **[@repo/tinaca-pods](packages/pods)** | CLI for managing vLLM deployments on GPU pods |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines and [AGENTS.md](AGENTS.md) for project-specific rules (for both humans and agents).

## Development

```bash
npm install          # Install all dependencies
npm run build        # Build all packages
npm run check        # Lint, format, and type check
./test.sh            # Run tests (skips LLM-dependent tests without API keys)
./tinaca-test.sh         # Run tinaca from sources (can be run from any directory)
```

> **Note:** `npm run check` requires `npm run build` to be run first. The web-ui package uses `tsc` which needs compiled `.d.ts` files from dependencies.

## License

MIT
