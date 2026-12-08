# Privacy

`lot-map` for Antigravity renders a live map of agent work in Antigravity's auxiliary side pane. It runs 100% locally on your computer: there is no external service, no telemetry, no analytics, and no remote server.

## What the plugin reads

- **Transcripts (read-only):** The sidecar reads `transcript.jsonl` inside your local `~/.gemini/<app>/brain/<conversationId>/.system_generated/logs/` directory incrementally by byte offset. From each step it extracts **only** tool names, timestamps, token counts (`input_tokens`, `cache_read_tokens`), model IDs, and spawned subagent conversation IDs.
- **Swarm metadata (read-only):** When a conversation belongs to a native `/swarm`, the sidecar reads `members.json` (roster names, roles, conversation IDs) and `board.jsonl` line counts/metadata — never message text.
- **Local Language Server (`ConversationService`):** When `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` are present, the sidecar queries local `GetConversation` and `ListConversations` over `http://127.0.0.1` solely to discover parent/root/sibling conversations in Orchestrator mode.
- **Lifecycle hooks (`SessionStart` / `Stop`):** `scripts/hook.mjs` runs only at session start and stop (never on individual tool calls), always returns `{}` without modifying anything, and records only a 16-hex FNV-1a hash of the workspace folder (`folderHash`), the model name, and the termination reason.

## What a label keeps (never content)

- **Files:** last two path segments (`dir/file.ext`).
- **Web URLs:** hostname only (`example.com`), never login credentials, paths, or query strings.
- **Shell commands:** the short `toolSummary` / `description`, or a known command name (`git`, `npm`, `agy`, `Get-Content`), or literally `shell` for unknown scripts. Never command arguments or file content.
- **Searches:** `"web search"` or tool name + target directory — never the search query or regex pattern.
- **Subagents / Workflows / Swarms:** the short `Role` / `Description` / `action` + `name` — never prompts, scripts, or briefs.

## What it persists locally

Under `~/.gemini/<app>/sidecar_data/lot-map/lot-map/data/`:
- `settings.json`: your visual and routing preferences from the Settings drawer.
- `last-models.json`: map of 16-hex `folderHash` -> last model name (never raw workspace paths).
- `events/<conversationId>.jsonl`: sanitized `SessionStart` and `Stop` timestamps/model switches.

## What it does not do

- Zero external network requests (enforced by `scripts/check-surface.mjs`).
- Zero modification of tool calls, prompts, permissions, or Antigravity state.
- Zero reading of file contents or injection into the model context.
