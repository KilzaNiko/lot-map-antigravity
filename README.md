# Lot Map for Antigravity

> **Antigravity Fork** — This repository is a dedicated fork of [alexeyw/lot-map](https://github.com/alexeyw/lot-map) (originally created for Claude Code by Aleksei Volodin) adapted natively for **Google Antigravity** (Antigravity 2.0, Antigravity IDE, and `agy` CLI).

`lot-map` is a live radial activity map in Antigravity's auxiliary side pane beside the chat. Every model step, file operation, shell command, web/MCP call, browser action, skill, hook, subagent, workflow, swarm worker, and Orchestrator handoff sends a pulse from the centre to its station — so you see the whole architecture working at a glance instead of scrolling through raw tool logs.

It runs **100% locally** on your machine and sends nothing anywhere. Like any local monitor, it inspects session metadata strictly to extract names, hosts, and timing — never prompts, file contents, command payloads, or search queries. See [PRIVACY.md](PRIVACY.md) and [PRINCIPLES.md](PRINCIPLES.md).

![The map during a work session](docs/demo.gif)

*Visual style from the original `lot-map` renderer (`drawMap`) ported directly to an Antigravity Web UI sidecar.*

---

## Single-Agent, Multi-Agent, Swarm & Orchestrator Support

`lot-map` automatically adapts its view to how you work in Antigravity, and lets you switch scopes live from the pane header (`Auto` / `Single` / `Orchestrator`):

| Mode | How it works |
| --- | --- |
| **Single Agent** | Tracks the active conversation at the core (`AGY` or custom `coreName`), showing model steps, context window %, model switches, and every tool pulse. |
| **Subagents & Workflows** | Automatically discovers child agents launched via `invoke_subagent` and `run_workflow` (recursively up to 4 levels deep). Active children orbit the **Agents** station and attribute their tool calls from **Agents** (`[Role] label`). |
| **Native Swarms (`/swarm`)** | Detects coordinator and worker conversations from `.system_generated/swarm/members.json` (whether you open the pane on the coordinator or any worker). Reads board activity metadata without reading post text, displays the swarm title, and lists every member's live status (`working`, `waiting`, `killed`). |
| **Orchestrator** | Supports Antigravity's **Orchestrator**, Plan/Execute handoffs (`enter_plan_mode` / `exit_plan_mode`), `/boost`, and `/teamwork` multi-agent pipelines. Switching scope to **Orchestrator** aggregates the root conversation, all nested subagents/workflows, and sibling conversations in the same Antigravity project via `ConversationService`. |

In any multi-agent view, a **Roster Strip** appears beneath the map:
- Click **`All (N)`** to see the unified multi-agent map.
- Click any agent chip to focus the map strictly on that agent's model, context %, and calls.
- Click **`↗`** on any chip to jump directly to that agent's conversation (`sidecar.ui.toggleConversation`).

---

## Install in Antigravity

### Option 1: Clone directly into your global Antigravity plugins folder (recommended)

Clone directly into `~/.gemini/config/plugins/lot-map` (on Windows: `%USERPROFILE%\.gemini\config\plugins\lot-map`):

```bash
git clone https://github.com/KilzaNiko/lot-map-antigravity.git ~/.gemini/config/plugins/lot-map
```

Antigravity discovers plugins in `~/.gemini/config/plugins/` automatically without needing a restart.

### Option 2: Validate and install with `agy` CLI

```bash
git clone https://github.com/KilzaNiko/lot-map-antigravity.git
cd lot-map-antigravity
agy plugin validate . --strict
agy plugin install .
```

*(Note: on Windows, if `agy plugin install .` encounters a rename lock while Antigravity is running, copy the repository files excluding `.git` into `%USERPROFILE%\.gemini\config\plugins\lot-map`.)*

### Option 3: Project / Workspace-scoped plugin

Place or clone this repository into `.agents/plugins/lot-map` at the root of any project repository so your whole team shares it.

### Opening the Pane

- Click **`+`** in the conversation header and select **Lot Map**.
- Or ask the agent to open `/lot-map` (the bundled `lot-map` skill surfaces a clickable `[Lot Map](sidecar://lot-map/lot-map/)` pill in chat).

---

## What Lights Up (Antigravity Mapping)

| Station | Antigravity Tools & Events |
| --- | --- |
| **You** | User messages (`USER_INPUT`), `ask_question`, `update_focus`, `update_steps`, `enter_plan_mode`, `exit_plan_mode`, `notify_user`, `generate_image`, user-facing artifacts (`ArtifactMetadata.UserFacing`), answer ready (`●`) / turn interrupted |
| **Model** | `PLANNER_RESPONSE` steps, context window usage ring (amber ≥ 70%, red ≥ 90%), context compaction, and model switches (including Plan ↔ Execute and cross-session switches) |
| **Memory** | Files under `/.gemini/.../memory/`, `MEMORY.md`, custom `memoryPaths`, MCP servers in `memoryServers`, `memoryCommands`, and optional `[#123]` hook records |
| **Files** | `read_file`, `view_file`, `write_file`, `write_to_file`, `edit_file`, `replace_file_content`, `multi_replace_file_content`, `grep_search`, `find_by_name`, `list_dir`, `view_file_outline`, `view_code_item`, plus file-only shell commands (`cat`, `rg`, `sed`, `Get-Content`, `Select-String`, etc.) |
| **Shell** | `run_command`, `command_status`, `send_command_input`, `read_terminal` (with PowerShell & POSIX command-name parsing) |
| **Network** | `search_web`, `read_url_content` (host only), `call_mcp_tool` / `list_resources` / `read_resource`, and network shell commands (`curl`, `git push`, `npm install`, `agy plugin install`, `Invoke-WebRequest`, etc.) |
| **Browser** | `browser_subagent`, `open_browser_url`, `click_browser_pixel`, `browser_*`, and browser MCP servers (`chrome-devtools`, `playwright`, `puppeteer`) |
| **Agents** | `invoke_subagent`, `define_subagent`, `manage_subagents`, `send_message`, `run_workflow`, `schedule`, `manage_task`, `swarm`, `post_message`, `read_board`, `swarm_wait`, `manage_swarm`, `handoff`, `orchestrate`, `delegate`, and `paseo` MCP tools |
| **Skills** | Reading `.../skills/<name>/SKILL.md`, `search_marketplace`, `list_plugin_accounts`, `enable_toolset`, `list_toolsets` |
| **Hooks** | `SessionStart`, `Stop`, custom hook terminations (`TERMINAL_CUSTOM_HOOK`), and optional `hookRecords` |

---

## Live Options (Settings Drawer)

Click the **`⚙`** gear button inside the Lot Map pane to adjust any option live (persisted locally in `sidecar_data/lot-map/lot-map/data/settings.json`):

| Option | Default | Description |
| --- | --- | --- |
| `language` | `en` | `en`, `es`, `ru`, `fr`, `de`, `it`, `pt`, `pt-BR`, or `vi` |
| `zoom` | `100` | Global UI zoom percentage (`50` to `200`, scales the entire plugin pane) |
| `viewMode` | `radial` | Live layout: classic radial, radial with side panel, branch map, category grid, or expandable table |
| `detailRing` | `true` | Show the 2nd-level orbital ring in the classic radial view. The other views reveal targets when you select a category. |
| `coreName` | `AGY` | Label inside the centre circle (up to 10 characters) |
| `scope` | `auto` | `auto` (detects Single/Subagents/Swarm/Orchestrator), `single`, or `orchestrator` |
| `theme` | `auto` | `auto` (tracks Antigravity's theme dynamically), `dark`, or `light` |
| `layout` | `you-top` | `you-top` or `you-bottom` |
| `motion` | `full` | `full` or `reduced` (disables flying pulses and spinning dots) |
| `logRows` | `16` | `16`, `32`, or `fill` |
| `textSize` | `footnote` | `caption`, `footnote`, or `body` |
| `background` | `solid` | `solid` or `transparent` |
| `contextCost` | `false` | Show estimated `+tokens` growth per call and station totals |
| `subagentNames` | `true` | Prefix multi-agent rows and model steps with each agent's role/name |
| `hookRecords` | `false` | Highlight `[#123]` memory record references in system messages |
| `memoryServers` | `memory` | Comma-separated MCP servers routed to Memory |
| `memoryPaths` | none | Comma-separated path substrings routed to Memory |
| `serverStations` | none | `server=station` overrides (`files`, `shell`, `web`, `browser`, `agents`, `skills`, `you`) |
| `commandStations` | none | `command=station` overrides |
| `colors` | none | Custom palette overrides as `name=#rrggbb` |

---

## Architecture

```text
lot-map-antigravity/
├── plugin.json                  # Antigravity plugin manifest
├── hooks.json                   # Lightweight SessionStart & Stop hooks
├── scripts/
│   ├── hook.mjs                 # Privacy-safe hook handler (writes hashed cwd & model switches)
│   └── check-surface.mjs        # Privacy, offline UI, and i18n surface audit
├── skills/lot-map/SKILL.md      # /lot-map skill to surface the sidecar pill
├── rules/AGENTS.md              # Plugin rule for surfacing the sidecar pill on request
├── assets/logo.png              # Plugin icon
├── sidecars/lot-map/
│   ├── sidecar.json             # Auxiliary pane web UI sidecar declaration
│   ├── main.mjs                 # Sidecar HTTP server (SidecarApp + loopback fallback)
│   ├── engine/                  # Zero-dependency pure ESM core
│   │   ├── classify.mjs         # Antigravity + MCP + Claude tool classifier
│   │   ├── shell.mjs            # POSIX & PowerShell command classifier
│   │   ├── label.mjs            # Host/path/model/hash sanitizers
│   │   ├── transcript.mjs       # Incremental JSONL tail reader & event normalizer
│   │   ├── orchestrator.mjs     # Single / Subagent / Workflow / Swarm / Orchestrator resolver
│   │   ├── cost.mjs             # Context window & step token-growth estimator
│   │   ├── feed.mjs             # Consecutive-row folding & active-line summary
│   │   ├── draw.mjs             # Calm 10-station radial SVG + SMIL renderer
│   │   ├── palette.mjs          # Dark/light palettes & custom color mapping
│   │   ├── setup.mjs            # Option parser & defaults
│   │   └── text.mjs             # All 9 language tables
│   └── web/                     # Offline-only Web UI (index.html, styles.css, app.js)
└── tests/                       # Node built-in test suite (classify, transcript, orchestrator, draw, hook, server)
```

---

## Developing & Testing

Requires Node.js >= 20 and the Antigravity CLI (`agy`):

```bash
npm test
node scripts/check-surface.mjs
agy plugin validate . --strict
```

Before sending changes, please review [CONTRIBUTING.md](CONTRIBUTING.md), [PRINCIPLES.md](PRINCIPLES.md), and [PRIVACY.md](PRIVACY.md).

## Credits & License

- **Original project:** [alexeyw/lot-map](https://github.com/alexeyw/lot-map) by Aleksei Volodin.
- **Antigravity adaptation & multi-agent/Orchestrator support:** [KilzaNiko/lot-map-antigravity](https://github.com/KilzaNiko/lot-map-antigravity).
- **License:** [MIT](LICENSE)
