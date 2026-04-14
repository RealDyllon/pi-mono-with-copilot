# Copilot-Only Coding Client Migration

## Objective
- Migrate the interactive coding client path to use only the official GitHub Copilot SDK, with no custom GitHub OAuth implementation for that path.
- Keep other packages and providers untouched unless they are required for the coding client to function.

## Scope
- **In scope**: `packages/coding-agent` runtime behavior, its public-facing configuration UI/CLI flow, and the provider/auth wiring it consumes from `packages/ai` where needed.
- **Out of scope**: Global provider removals in non-coding-agent packages, repository-wide documentation overhaul, migration tooling for existing installs.

## Target outcomes
- Coding client login/session and request handling uses official `@github/copilot-sdk` rather than `packages/ai` custom GitHub Copilot OAuth helper.
- Coding client provider surface is GitHub Copilot only.
- MCP is controlled by a single boolean toggle and disabled by default for confidential mode.
- Telemetry and tracking are disabled in the coding client path.
- Existing non-coding-agent flows continue to use their current providers unless they are directly impacted by required shared API changes.

## Constraints
- Preserve interactive behavior and UX where practical.
- Favor minimal and reversible changes per step; avoid broad refactors.
- No legacy auth migration needed for local users without a prior install.
- Follow repository instructions for type safety and non-disruptive edits.
- If commits are requested, make atomic commits using conventional commit messages.

## Validation checklist
- Build and typecheck pass for edited packages.
- Coding-client config exposes only GitHub Copilot provider options.
- MCP toggle consistently gates all MCP capability paths.
- Telemetry endpoints are not invoked from the coding-client runtime path.
