## tinaca - This is not a coding agent. 

This not a coding agent. This is a coding instrument. This is a coding medium. It is not a coding agent.

# Pi Monorepo

> **Looking for the pi coding medium?** See **[packages/coding-agent](packages/coding-agent)** for installation and usage.

Tools for building AI mediums and managing LLM deployments.

## Share your OSS coding medium sessions

If you use pi or other coding mediums for open source work, please share your sessions.

Public OSS session data helps improve coding mediums with real-world tasks, tool use, failures, and fixes instead of toy benchmarks.

For the full explanation, see [this post on X](https://x.com/badlogicgames/status/2037811643774652911).

To publish sessions, use [`badlogic/pi-share-hf`](https://github.com/badlogic/pi-share-hf). Read its README.md for setup instructions. All you need is a Hugging Face account, the Hugging Face CLI, and `pi-share-hf`.

You can also watch [this video](https://x.com/badlogicgames/status/2041151967695634619), where I show how I publish my `pi-mono` sessions.

I regularly publish my own `pi-mono` work sessions here:

- [badlogicgames/pi-mono on Hugging Face](https://huggingface.co/datasets/badlogicgames/pi-mono)

## Packages

| Package | Description |
|---------|-------------|
| **[@repo/pi-ai](packages/ai)** | Unified multi-provider LLM API (OpenAI, Anthropic, Google, etc.) |
| **[@repo/pi-agent-core](packages/agent)** | Agent runtime with tool calling and state management |
| **[@repo/pi-coding-agent](packages/coding-agent)** | Interactive coding agent CLI |
| **[@repo/pi-mom](packages/mom)** | Slack bot that delegates messages to the pi coding agent |
| **[@repo/pi-tui](packages/tui)** | Terminal UI library with differential rendering |
| **[@repo/pi-web-ui](packages/web-ui)** | Web components for AI chat interfaces |
| **[@repo/pi-pods](packages/pods)** | CLI for managing vLLM deployments on GPU pods |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines and [AGENTS.md](AGENTS.md) for project-specific rules (for both humans and agents).

## Development

```bash
npm install          # Install all dependencies
npm run build        # Build all packages
npm run check        # Lint, format, and type check
./test.sh            # Run tests (skips LLM-dependent tests without API keys)
./pi-test.sh         # Run pi from sources (can be run from any directory)
```

> **Note:** `npm run check` requires `npm run build` to be run first. The web-ui package uses `tsc` which needs compiled `.d.ts` files from dependencies.

## License

MIT
