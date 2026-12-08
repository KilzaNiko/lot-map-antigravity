---
name: lot-map
description: Open or explain the Lot Map live activity pane beside the chat, including single-agent, subagent, workflow, swarm, and Orchestrator monitoring and live settings.
---

# Lot Map

`lot-map` renders a live radial activity map in Antigravity's auxiliary side pane. It tracks model steps, files, shell commands, web/MCP calls, browser actions, memory, skills, hooks, subagents, workflows, swarms, and Orchestrator sessions locally without reading or storing prompt or file content.

## Opening the Pane

Surface the clickable pill on its own line so the user can toggle the auxiliary pane immediately:

[Lot Map](sidecar://lot-map/lot-map/)

The user can also open **Lot Map** at any time from the **+** menu in the conversation header.

## Supported Modes & Scopes

- **Auto (default)**: Automatically detects whether the conversation is **Single**, **Subagents**, **Swarm** (native `/swarm` roster & board), or **Orchestrator** (multi-level subagent tree, `run_workflow`, or Plan/Execute handoffs).
- **Single**: Focuses the radial map and feed strictly on the active conversation.
- **Orchestrator**: Aggregates the active conversation together with sibling conversations and child agents in the same Antigravity project so you can monitor parallel work from one map, filter by agent, or jump directly to any agent's chat.

## Configuring Options

All visual and routing options (language, center label, theme, layout, reduced motion, `contextCost`, `subagentNames`, `memoryServers`, `memoryPaths`, `serverStations`, `commandStations`, and custom palette colors) can be adjusted live from the **Settings** (`⚙`) drawer inside the Lot Map pane.
