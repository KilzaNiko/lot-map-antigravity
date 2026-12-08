// Which station an Antigravity (or Claude Code) action belongs to and what to call it: a name, never content.
import { clean, hostOf, isMemoryPath, lastTwo, slashes, str } from './label.mjs'
import { classifyShell } from './shell.mjs'

const BROWSER_MCP_SERVERS = new Set(['chrome-devtools', 'playwright', 'puppeteer', 'browser', 'Claude_Browser', 'claude-in-chrome'])
const AGENT_MCP_SERVERS = new Set(['paseo', 'swarm', 'orchestrator'])

function skillNameFromPath(path) {
  const p = slashes(path)
  const m = /\/skills\/([^/]+)\/SKILL\.md$/i.exec(p)
  return m ? m[1] : undefined
}

function fileTarget(path, fallback, isMemory = false) {
  const lt = lastTwo(path)
  if (!lt) return { id: `file:${fallback.toLowerCase()}`, label: clean(fallback, 18), kind: isMemory ? 'memory' : 'file' }
  const parts = lt.split('/')
  if (parts.length === 2 && !isMemory) {
    return { id: `dir:${parts[0].toLowerCase()}`, label: clean(`${parts[0]}/`, 18), kind: 'dir' }
  }
  const leaf = parts[parts.length - 1] || lt
  return { id: `${isMemory ? 'mem' : 'file'}:${leaf.toLowerCase()}`, label: clean(leaf, 18), kind: isMemory ? 'memory' : 'file' }
}

function domainTarget(url, fallback) {
  const h = hostOf(url) || fallback
  return { id: `domain:${h.toLowerCase()}`, label: clean(h, 18), kind: 'domain' }
}

function classifyMcp(server, name, input, setup) {
  if (setup.memoryServers.has(server)) {
    const id = typeof input.id === 'number' || (typeof input.id === 'string' && /^[\w-]{1,24}$/.test(input.id)) ? ` #${input.id}` : ''
    return {
      station: 'memory',
      label: clean((setup.memoryLabels.get(name) ?? name.replace(/_+/g, ' ')) + id),
      target: { id: `mem:${server.toLowerCase()}`, label: clean(server, 18), kind: 'memory' },
    }
  }
  const chosen = setup.serverStations.get(server)
  if (chosen !== undefined) {
    return {
      station: chosen,
      label: clean(`${server}: ${name.replace(/_+/g, ' ')}`),
      target: { id: `mcp:${server.toLowerCase()}`, label: clean(server, 18), kind: 'mcp' },
    }
  }

  const remote = server === 'remote-devices' ? /^Claude_Browser__(.+)$/.exec(name) : null
  if (BROWSER_MCP_SERVERS.has(server) || server.includes('chrome-devtools') || server.includes('playwright') || remote !== null) {
    const url = str(input.url) || str(input.Url)
    const action = remote?.[1] ?? name
    return {
      station: 'browser',
      label: clean(url && /^[a-z]+:/i.test(url) ? hostOf(url) : action.replace(/_+/g, ' ')),
      target: url && /^[a-z]+:/i.test(url) ? domainTarget(url, server) : { id: `browser:${server.toLowerCase()}`, label: clean(server, 18), kind: 'domain' },
    }
  }
  if (AGENT_MCP_SERVERS.has(server)) {
    return {
      station: 'agents',
      label: clean(`${server}: ${name.replace(/_+/g, ' ')}`),
      target: { id: `agent:${server.toLowerCase()}`, label: clean(server, 18), kind: 'agent' },
    }
  }
  if (server === 'terminal') {
    return {
      station: 'shell',
      label: clean(name.replace(/_+/g, ' ')),
      target: { id: 'prog:terminal', label: 'terminal', kind: 'program' },
    }
  }
  if (server === 'visualize' || server.startsWith('ccd_')) {
    return {
      station: 'you',
      label: clean(name.replace(/_+/g, ' ')),
      target: { id: `you:${server.toLowerCase()}`, label: clean(server, 18), kind: 'plan' },
    }
  }
  if (server === 'plugin-authoring') {
    return {
      station: 'skills',
      label: clean(name.replace(/_+/g, ' ')),
      target: { id: 'skill:plugins', label: 'plugins', kind: 'skill' },
    }
  }
  return {
    station: 'web',
    label: clean(`${server}: ${name.replace(/_+/g, ' ')}`),
    target: { id: `mcp:${server.toLowerCase()}`, label: clean(server, 18), kind: 'mcp' },
  }
}

export function classify(tool, input = {}, setup) {
  const { t } = setup
  const obj = typeof input === 'object' && input !== null ? input : {}

  switch (tool) {
    // ---- Antigravity & Claude Code file tools -------------------------------------------------
    case 'read_file':
    case 'view_file':
    case 'view_file_outline':
    case 'view_code_item':
    case 'Read': {
      const path = str(obj.Path) || str(obj.AbsolutePath) || str(obj.file_path) || str(obj.path)
      const skill = skillNameFromPath(path)
      if (skill) {
        return {
          station: 'skills',
          label: clean(skill),
          target: { id: `skill:${skill.toLowerCase()}`, label: clean(skill, 18), kind: 'skill' },
        }
      }
      const isMem = isMemoryPath(path, setup)
      return {
        station: isMem ? 'memory' : 'files',
        label: clean(lastTwo(path) || tool),
        target: fileTarget(path, tool, isMem),
      }
    }
    case 'write_file':
    case 'write_to_file':
    case 'edit_file':
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'Write':
    case 'Edit':
    case 'NotebookEdit': {
      const path = str(obj.Path) || str(obj.TargetFile) || str(obj.file_path) || str(obj.notebook_path) || str(obj.path)
      const meta = obj.ArtifactMetadata
      if (meta && typeof meta === 'object' && meta.UserFacing === true) {
        return {
          station: 'you',
          label: clean(lastTwo(path) || t.artifact),
          target: { id: 'you:artifact', label: clean(t.artifact, 18), kind: 'plan' },
        }
      }
      const isMem = isMemoryPath(path, setup)
      return {
        station: isMem ? 'memory' : 'files',
        label: clean(lastTwo(path) || tool),
        target: fileTarget(path, tool, isMem),
      }
    }
    case 'grep_search':
    case 'find_by_name':
    case 'list_dir':
    case 'Grep':
    case 'Glob':
    case 'LSP': {
      const dir = str(obj.SearchPath) || str(obj.SearchDirectory) || str(obj.DirectoryPath)
      const base = dir ? lastTwo(dir) : ''
      const dirSeg = base ? (base.split('/').pop() || base) : tool
      return {
        station: 'files',
        label: clean(base ? `${tool} · ${base}` : tool),
        target: { id: `dir:${dirSeg.toLowerCase()}`, label: clean(base ? `${dirSeg}/` : tool, 18), kind: 'dir' },
      }
    }

    // ---- Shell & terminal tools ----------------------------------------------------------------
    case 'run_command':
    case 'Bash': {
      const cmd = str(obj.CommandLine) || str(obj.command)
      const desc = str(obj.toolSummary) || str(obj.description)
      const res = classifyShell(cmd, desc, setup, false)
      return { station: res.station, label: clean(res.label), target: res.target }
    }
    case 'PowerShell': {
      const res = classifyShell(str(obj.command), str(obj.description), setup, true)
      return { station: res.station, label: clean(res.label), target: res.target }
    }
    case 'command_status':
    case 'send_command_input':
    case 'read_terminal':
      return {
        station: 'shell',
        label: clean(tool),
        target: { id: 'prog:terminal', label: 'terminal', kind: 'program' },
      }
    case 'Monitor': {
      const res = classifyShell(str(obj.command), '', setup)
      return {
        station: 'shell',
        label: clean(str(obj.description) || res.label),
        target: res.target,
      }
    }

    // ---- Web & MCP tools -----------------------------------------------------------------------
    case 'search_web':
    case 'WebSearch':
      return {
        station: 'web',
        label: clean(t.webSearch),
        target: { id: 'web:search', label: clean(t.webSearch, 18), kind: 'domain' },
      }
    case 'read_url_content':
    case 'WebFetch': {
      const url = str(obj.Url) || str(obj.url)
      return {
        station: 'web',
        label: clean(hostOf(url) || tool),
        target: domainTarget(url, tool),
      }
    }
    case 'call_mcp_tool': {
      const server = str(obj.ServerName) || str(obj.server)
      const name = str(obj.ToolName) || str(obj.tool) || tool
      const args = typeof obj.Arguments === 'object' && obj.Arguments !== null ? obj.Arguments : {}
      return classifyMcp(server || 'mcp', name, args, setup)
    }
    case 'list_resources':
    case 'read_resource':
    case 'ListMcpResourcesTool':
    case 'ReadMcpResourceTool':
    case 'ReadMcpResourceDirTool': {
      const server = str(obj.ServerName) || str(obj.server)
      const station = setup.memoryServers.has(server) ? 'memory' : (setup.serverStations.get(server) ?? 'web')
      return {
        station,
        label: clean(server ? `${server}: ${tool}` : tool),
        target: { id: `${station === 'memory' ? 'mem' : 'mcp'}:${(server || 'mcp').toLowerCase()}`, label: clean(server || 'mcp', 18), kind: station === 'memory' ? 'memory' : 'mcp' },
      }
    }
    case 'Artifact':
      return { station: 'web', label: clean(t.artifact) }
    case 'ArtifactComments':
    case 'ArtifactData':
    case 'SendToProject':
    case 'SendToProjectContext':
    case 'Projects':
    case 'ClaudeDesign':
    case 'DesignSync':
    case 'ShareOnboardingGuide':
    case 'PublishPlugin':
      return { station: 'web', label: clean(tool) }

    // ---- Browser tools -------------------------------------------------------------------------
    case 'browser_subagent':
    case 'open_browser_url':
    case 'click_browser_pixel': {
      const url = str(obj.Url) || str(obj.url)
      return {
        station: 'browser',
        label: clean(url ? hostOf(url) : tool),
        target: url ? domainTarget(url, 'browser') : { id: 'browser:webview', label: 'Browser', kind: 'domain' },
      }
    }

    // ---- Agents, Swarm, Workflows & Orchestrator tools -----------------------------------------
    case 'invoke_subagent': {
      const role = str(obj.Role) || str(obj.TypeName)
      const name = role || t.subagent
      return {
        station: 'agents',
        label: clean(name),
        target: { id: `agent:${name.toLowerCase()}`, label: clean(name, 18), kind: 'agent' },
      }
    }
    case 'define_subagent': {
      const name = str(obj.Name)
      return {
        station: 'agents',
        label: clean(name ? `define: ${name}` : tool),
        target: { id: `agent:${(name || 'subagent').toLowerCase()}`, label: clean(name || 'subagent', 18), kind: 'agent' },
      }
    }
    case 'manage_subagents': {
      const action = str(obj.Action)
      return {
        station: 'agents',
        label: clean(action ? `subagents: ${action}` : tool),
        target: { id: 'agent:subagents', label: clean(t.subagent, 18), kind: 'agent' },
      }
    }
    case 'run_workflow':
    case 'Workflow': {
      const desc = str(obj.Description) || t.workflow
      return {
        station: 'agents',
        label: clean(desc, 80),
        target: { id: 'agent:workflow', label: clean(desc, 18), kind: 'agent' },
      }
    }
    case 'swarm':
    case 'manage_swarm': {
      const action = str(obj.action)
      const name = str(obj.name)
      const label = action && name ? `swarm ${action}: ${name}` : action ? `swarm: ${action}` : tool
      return {
        station: 'agents',
        label: clean(label),
        target: { id: `agent:swarm:${(name || 'board').toLowerCase()}`, label: clean(name || 'Swarm', 18), kind: 'agent' },
      }
    }
    case 'post_message':
    case 'read_board':
    case 'swarm_wait':
      return {
        station: 'agents',
        label: clean(tool),
        target: { id: 'agent:swarm', label: 'Swarm', kind: 'agent' },
      }
    case 'send_message':
    case 'manage_task':
    case 'schedule':
    case 'handoff':
    case 'orchestrate':
    case 'delegate':
      return {
        station: 'agents',
        label: clean(tool),
        target: { id: `agent:${tool}`, label: clean(tool, 18), kind: 'agent' },
      }
    case 'Agent': {
      const name = str(obj.description) || t.subagent
      return {
        station: 'agents',
        label: clean(name),
        target: { id: `agent:${name.toLowerCase()}`, label: clean(name, 18), kind: 'agent' },
      }
    }
    case 'SendMessage':
    case 'TaskStop':
    case 'ListAgents':
    case 'CronCreate':
    case 'CronDelete':
    case 'CronList':
    case 'ScheduleWakeup':
    case 'RemoteTrigger':
    case 'SubagentHandback':
    case 'SendFile':
    case 'Poll':
    case 'Yield':
    case 'ReadNotifications':
      return {
        station: 'agents',
        label: clean(tool),
        target: { id: `agent:${tool.toLowerCase()}`, label: clean(tool, 18), kind: 'agent' },
      }

    // ---- Skills, plugins & toolsets ------------------------------------------------------------
    case 'Skill': {
      const name = str(obj.skill) || t.skill
      return {
        station: 'skills',
        label: clean(name),
        target: { id: `skill:${name.toLowerCase()}`, label: clean(name, 18), kind: 'skill' },
      }
    }
    case 'ToolSearch':
      return {
        station: 'skills',
        label: clean(t.loadingTools),
        target: { id: 'skill:tools', label: clean(t.loadingTools, 18), kind: 'skill' },
      }
    case 'enable_toolset': {
      const name = str(obj.toolset) || str(obj.name)
      return {
        station: 'skills',
        label: clean(name ? `toolset: ${name}` : tool),
        target: { id: `skill:${(name || 'toolset').toLowerCase()}`, label: clean(name || 'toolset', 18), kind: 'skill' },
      }
    }
    case 'search_marketplace':
    case 'list_plugin_accounts':
    case 'list_toolsets':
    case 'ListSkills':
    case 'SearchSkills':
    case 'SuggestSkills':
    case 'ListPlugins':
    case 'SearchPlugins':
    case 'SuggestPluginInstall':
    case 'ListConnectors':
    case 'SearchMcpRegistry':
    case 'SuggestConnectors':
    case 'WaitForMcpServers':
      return {
        station: 'skills',
        label: clean(tool),
        target: { id: `skill:${tool.toLowerCase()}`, label: clean(tool === 'search_marketplace' ? 'Marketplace' : tool, 18), kind: 'skill' },
      }

    // ---- You (user interaction, plan mode, status) ---------------------------------------------
    case 'ask_question':
    case 'AskUserQuestion':
      return {
        station: 'you',
        label: clean(t.questionForYou),
        target: { id: 'you:question', label: clean(t.questionForYou, 18), kind: 'plan' },
      }
    case 'SendUserFile':
      return {
        station: 'you',
        label: clean(t.fileForYou),
        target: { id: 'you:file', label: clean(t.fileForYou, 18), kind: 'plan' },
      }
    case 'update_focus':
      return {
        station: 'you',
        label: clean(str(obj.focus) || tool, 60),
        target: { id: 'you:focus', label: 'Focus', kind: 'plan' },
      }
    case 'enter_plan_mode':
    case 'exit_plan_mode':
    case 'EnterPlanMode':
    case 'ExitPlanMode':
      return {
        station: 'you',
        label: clean(tool),
        target: { id: 'you:plan', label: clean(t.planMode, 18), kind: 'plan' },
      }
    case 'update_steps':
    case 'notify_user':
    case 'generate_image':
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskList':
    case 'TaskGet':
    case 'TodoWrite':
    case 'PushNotification':
    case 'ReportFindings':
    case 'SendUserMessage':
    case 'FetchInboxMessage':
    case 'SendFeedback':
    case 'ProposeGoal':
    case 'propose_skills':
    case 'WrapUp':
    case 'ShowOnboardingRolePicker':
    case 'OfferChromeSetup':
    case 'ReadWidgetContext':
    case 'EndConversation':
      return {
        station: 'you',
        label: clean(tool),
        target: { id: `you:${tool.toLowerCase()}`, label: clean(tool, 18), kind: 'plan' },
      }
  }

  if (tool.startsWith('browser_')) {
    const url = str(obj.Url) || str(obj.url)
    return {
      station: 'browser',
      label: clean(url ? hostOf(url) : tool),
      target: url ? domainTarget(url, 'browser') : { id: 'browser:webview', label: 'Browser', kind: 'domain' },
    }
  }

  const mcp = /^mcp__([^_].*?)__(.+)$/.exec(tool)
  if (mcp !== null) {
    const [, server = '', name = ''] = mcp
    return classifyMcp(server, name, obj, setup)
  }

  return {
    station: 'shell',
    label: clean(tool),
    target: { id: `prog:${tool.toLowerCase()}`, label: clean(tool, 18), kind: 'program' },
  }
}
