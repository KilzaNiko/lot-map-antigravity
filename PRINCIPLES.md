# Principles

Six principles `lot-map` for Antigravity holds to, each verified by automated checks:

```bash
npm test
node scripts/check-surface.mjs
agy plugin validate . --strict
```

## 1. It watches and changes nothing

Hooks (`SessionStart`, `Stop` in `hooks.json`) always exit `0` and write `{}` to stdout without modifying prompts, tool arguments, permissions, or model responses (`tests/hook.test.mjs`). The sidecar never calls mutating agent APIs (`agent_permissions.allows_user_interactions: false`).

## 2. A label holds a name, never content

`classify` in `sidecars/lot-map/engine/classify.mjs`, `classifyShell` in `shell.mjs`, `label.mjs`, and `transcript.mjs` strip prompts, file bodies, command arguments, queries, and URL paths/credentials. Verified by the canary secret test in `tests/classify.test.mjs`, `tests/orchestrator.test.mjs`, and `tests/hook.test.mjs`.

## 3. It costs next to nothing

Zero model tokens. Incremental byte-offset JSONL tailing keeps transcript reads `O(delta)`, ETag caching avoids redundant SVG/UI updates on idle polls, and `classify`/`drawMap` stay within strict millisecond budgets (`tests/draw.test.mjs`).

## 4. A fault on the map never reaches the work

`scripts/hook.mjs` catches all errors and always returns `{}` with exit code `0`. Sidecar transcript/LS failures degrade gracefully without interrupting any conversation or tool call.

## 5. A calm map

Fixed 10-station radial SVG layout (`draw.mjs`), bounded entry history, and clean multi-agent roster chips (`All` / focus / `↗` jump) so single-agent, swarm, and Orchestrator views stay readable at a glance.

## 6. It works with nothing set, and persists safely

Every option in `setup.mjs` has a sensible default (`AGY`, `scope: 'auto'`, `subagentNames: true`, `theme: 'auto'`). Settings changes in the pane are validated and saved cleanly in `settings.json` (`tests/server.test.mjs`).
