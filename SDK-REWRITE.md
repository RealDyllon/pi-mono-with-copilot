# SDK Rewrite

## Goal

Replace the coding-agent request/runtime path with `@github/copilot-sdk` while preserving the published coding-agent UX where practical.

## Subtasks

- [x] Confirm current public package-facing migration work is in place (Copilot-only CLI/TUI/docs, telemetry off, MCP toggle).
- [x] Audit the current `pi-agent-core` / `AgentSession` contract used by interactive, print, and RPC modes.
- [x] Audit the installed `@github/copilot-sdk` Node API and identify the closest session/event/tooling equivalents.
- [x] Choose the migration seam: backend adapter into existing session APIs vs. new session/runtime implementation.
- [x] Extract an internal backend seam so `AgentSession` no longer depends directly on `pi-agent-core.Agent`.
- [x] Add an initial `CopilotAgentBackend` implementation and wire `createAgentSession()` to select it for the GitHub Copilot provider.
- [x] Implement the minimal runtime replacement for interactive/print/RPC modes.
- [x] Replace GitHub Copilot auth flow to rely on the official SDK/CLI path instead of custom OAuth storage.
- [x] Update docs and changelog for the SDK-backed runtime behavior.
- [x] Run validation and document any remaining blockers.

## Notes

- Repo-wide `npm run check` currently reaches `packages/web-ui` and fails there on unresolved local package imports unrelated to this coding-agent work.
- The narrowest viable seam is to keep `AgentSession` as the stable app-facing facade and replace the backend under it.
- The current SDK appears sufficient for session forking (`sessions.fork`) and destructive history changes (`session.history.truncate`), but not for current non-destructive `/tree` DAG semantics without keeping sidecar session state.
- I extracted `AgentBackend` plus `LegacyAgentBackend` so the next step can add a Copilot-backed backend without changing interactive/print/RPC callers first.
- The SDK exposes the event shapes needed for a turn adapter (`user.message`, `assistant.message_delta`, `assistant.message`, `assistant.reasoning(_delta)`, `tool.execution_*`, `session.idle`, `session.compaction_*`, usage, model switch RPCs, MCP RPCs).
- The largest unresolved design choice is how to preserve current `SessionManager` tree semantics while using SDK session history underneath.
- User clarified that keeping pi session storage/tree machinery is acceptable as long as model/API calls go through the official Copilot SDK path.
- `AgentSession` transcript rewrites now go through `agent.replaceMessages()` when available so the Copilot backend can reset its upstream session and replay pi-managed context when local history changes.
- Full `npm run check` is currently green again after scoping the root Biome invocation to workspace paths instead of the repo root, which avoided nested `.worktrees` configs.
