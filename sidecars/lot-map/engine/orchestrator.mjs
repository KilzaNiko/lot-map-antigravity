// Multi-mode topology resolver and board aggregator for Antigravity:
// supports Single Agent, Subagents, Workflows (run_workflow), Native Swarms (/swarm),
// and Project-wide Orchestrator sessions. Strictly read-only, privacy-preserving, path-safe.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { drawMap, TARGET_ICONS } from './draw.mjs'
import { LIST_ROWS, foldRows, nowParts } from './feed.mjs'
import { clean, isValidConvId, shortModel } from './label.mjs'
import { DARK, LIGHT } from './palette.mjs'
import { STATIONS } from './setup.mjs'
import { viewStringsFor } from './text.mjs'
import { parseTranscriptToEvents, readJsonlIncremental } from './transcript.mjs'

const MAX_DEPTH = 4
const MAX_AGENTS = 48
const MAX_BOARD_ENTRIES = 120
const SWARM_SCAN_TTL_MS = 3000
const LS_CACHE_TTL_MS = 2500
const LS_TIMEOUT_MS = 1500
const RECENT_BRAIN_WINDOW_MS = 30 * 60 * 1000

const jsonlCache = new Map()
const brainPrefixCache = new Map()
let swarmScanCache = { key: '', at: 0, entries: [] }

export function clearCaches() {
  jsonlCache.clear()
  brainPrefixCache.clear()
  swarmScanCache = { key: '', at: 0, entries: [] }
}

function safeReaddir(path) {
  try {
    return readdirSync(path, { withFileTypes: true })
  } catch {
    return []
  }
}

function brainPrefix(appData) {
  const now = Date.now()
  const hit = brainPrefixCache.get(appData)
  if (hit && now - hit.at < 2000) return hit.prefix
  try {
    const real = realpathSync(join(appData, 'brain'))
    const prefix = real.endsWith(sep) ? real : real + sep
    brainPrefixCache.set(appData, { prefix, at: now })
    return prefix
  } catch {
    brainPrefixCache.delete(appData)
    return ''
  }
}

export function safeBrainDir(appData, convId) {
  if (!appData || !isValidConvId(convId)) return null
  const root = resolve(appData, 'brain')
  const candidate = resolve(root, ...convId.split('/'))
  const rootPrefix = root.endsWith(sep) ? root : root + sep
  if (!candidate.startsWith(rootPrefix)) return null
  if (!existsSync(candidate)) return null
  const realPrefix = brainPrefix(appData)
  if (!realPrefix) return null
  try {
    const real = realpathSync(candidate)
    if (!real.startsWith(realPrefix)) return null
    return real
  } catch {
    return null
  }
}

export function findAppDataDirs(explicitDirs) {
  if (Array.isArray(explicitDirs) && explicitDirs.length > 0) {
    return explicitDirs.filter(d => existsSync(join(d, 'brain')))
  }
  const envDirs = process.env.LOT_MAP_APP_DATA_DIRS
  if (envDirs) {
    return envDirs.split(/[;,]/).map(s => s.trim()).filter(d => d && isAbsolute(d) && existsSync(join(d, 'brain')))
  }
  const sidecarDir = process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR
  if (sidecarDir && isAbsolute(sidecarDir) && existsSync(join(sidecarDir, 'brain'))) {
    return [resolve(sidecarDir)]
  }
  const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  if (dataDir) {
    for (let d = dataDir; d !== dirname(d); d = dirname(d)) {
      if (basename(d) !== 'sidecar_data') continue
      const appData = dirname(d)
      if (existsSync(join(appData, 'brain'))) return [appData]
      break
    }
  }
  const root = join(homedir(), '.gemini')
  return safeReaddir(root)
    .filter(e => e.isDirectory())
    .map(e => join(root, e.name))
    .filter(dir => existsSync(join(dir, 'brain')))
    .sort()
}

export function resolveHookEventsDir(appData) {
  if (process.env.LOT_MAP_DATA_DIR) return join(resolve(process.env.LOT_MAP_DATA_DIR), 'events')
  if (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) return join(resolve(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR), 'events')
  if (appData) return join(appData, 'sidecar_data', 'lot-map', 'lot-map', 'data', 'events')
  return join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'lot-map', 'lot-map', 'data', 'events')
}

export function createLsClient({
  lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS,
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN,
} = {}) {
  const cache = new Map()
  const enabled = Boolean(lsAddress && csrfToken)

  async function call(method, body) {
    if (!enabled) return null
    const cacheKey = `${method}:${JSON.stringify(body)}`
    const now = Date.now()
    const hit = cache.get(cacheKey)
    if (hit && now - hit.at < LS_CACHE_TTL_MS) return hit.value

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), LS_TIMEOUT_MS)
    try {
      const res = await fetch(`http://${lsAddress}/product.v1.ConversationService/${method}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!res.ok) return null
      const json = await res.json()
      cache.set(cacheKey, { at: now, value: json })
      if (cache.size > 256) cache.delete(cache.keys().next().value)
      return json
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    enabled,
    getConversation: conversationId => call('GetConversation', { conversationId }),
    listConversations: params => call('ListConversations', params),
  }
}

function findConvBrainLocation(appDataDirs, convId) {
  for (const appData of appDataDirs) {
    const dir = safeBrainDir(appData, convId)
    if (dir) return { appData, dir }
  }
  return null
}

function readSwarmRoster(dir) {
  const membersFile = join(dir, '.system_generated', 'swarm', 'members.json')
  if (!existsSync(membersFile)) return null
  try {
    const parsed = JSON.parse(readFileSync(membersFile, 'utf8'))
    if (parsed && typeof parsed === 'object' && parsed.members && typeof parsed.members === 'object') {
      return parsed
    }
  } catch {
    return null
  }
  return null
}

function findSwarmForConv(appDataDirs, convId) {
  const direct = findConvBrainLocation(appDataDirs, convId)
  if (direct) {
    const roster = readSwarmRoster(direct.dir)
    if (roster) return { appData: direct.appData, coordinatorId: convId, swarmDir: join(direct.dir, '.system_generated', 'swarm'), roster }
  }

  // Scan brain dirs (cached for 2s, or 250ms if empty) to see if convId is a worker/narrator/monitor in someone else's swarm.
  const now = Date.now()
  const key = appDataDirs.join('|')
  const ttl = swarmScanCache.entries.length > 0 ? SWARM_SCAN_TTL_MS : 200
  if (swarmScanCache.key !== key || now - swarmScanCache.at >= ttl) {
    const found = []
    for (const appData of appDataDirs) {
      const brainDir = join(appData, 'brain')
      for (const entry of safeReaddir(brainDir)) {
        if (!entry.isDirectory() || !isValidConvId(entry.name)) continue
        const convDir = safeBrainDir(appData, entry.name)
        if (!convDir) continue
        const roster = readSwarmRoster(convDir)
        if (roster) {
          found.push({ appData, coordinatorId: entry.name, swarmDir: join(convDir, '.system_generated', 'swarm'), roster })
        }
      }
    }
    swarmScanCache = { key, at: now, entries: found }
  }

  for (const item of swarmScanCache.entries) {
    for (const member of Object.values(item.roster.members)) {
      if (member && member.conversation_id === convId) return item
    }
  }
  return null
}

function loadHookEvents(appData, convId) {
  if (!isValidConvId(convId)) return []
  const eventsDir = resolveHookEventsDir(appData)
  const file = join(eventsDir, `${convId.replace(/\//g, '__')}.jsonl`)
  if (!existsSync(file)) return []
  return readJsonlIncremental(file, jsonlCache).items
}

function loadAgentTranscript(appDataDirs, convId) {
  const loc = findConvBrainLocation(appDataDirs, convId)
  if (!loc) return { appData: appDataDirs[0], steps: [], hookEvents: [], exists: false }
  const tp = join(loc.dir, '.system_generated', 'logs', 'transcript.jsonl')
  const steps = existsSync(tp) ? readJsonlIncremental(tp, jsonlCache).items : []
  const hookEvents = loadHookEvents(loc.appData, convId)
  return { appData: loc.appData, steps, hookEvents, exists: existsSync(tp) }
}

/**
 * Resolves the agent topology for a conversation under `scope`:
 * - `auto`: swarm if in a swarm, else recursive subagents/workflows/orchestrator tree, else single
 * - `single`: only the target conversation
 * - `orchestrator`: root conversation + all descendants + project sibling conversations
 */
export async function resolveSessionTopology(convId, {
  scope = 'auto',
  appDataDirs = findAppDataDirs(),
  lsClient = createLsClient(),
} = {}) {
  if (!isValidConvId(convId)) {
    return { mode: 'single', scope, convId, rootId: convId, members: [], projectTitle: '' }
  }

  if (scope === 'single') {
    const convMeta = await lsClient.getConversation(convId)
    const label = clean(convMeta?.annotations?.title || convMeta?.state?.summary || convId.slice(0, 8), 32)
    return {
      mode: 'single',
      scope,
      convId,
      rootId: convId,
      members: [{ id: convId, name: label, role: 'core', isCore: true }],
    }
  }

  // 1. Check Swarm membership first in `auto` or `orchestrator` mode.
  const swarm = findSwarmForConv(appDataDirs, convId)
  if (swarm && scope === 'auto') {
      const members = []
      const seen = new Set()
      // Coordinator first.
      members.push({
        id: swarm.coordinatorId,
        name: 'coordinator',
        role: 'coordinator',
        isCore: true,
        killed: false,
      })
      seen.add(swarm.coordinatorId)
      for (const [name, info] of Object.entries(swarm.roster.members)) {
        const mid = info?.conversation_id
        if (!mid || !isValidConvId(mid) || seen.has(mid)) continue
        seen.add(mid)
        members.push({
          id: mid,
          name: clean(name, 24),
          role: clean(info?.role || name, 24),
          isCore: false,
          killed: Boolean(info?.killed),
          modelHint: info?.model,
        })
      }
      // Read board.jsonl metadata ONLY (post count + timestamps, zero text!).
      const boardFile = join(swarm.swarmDir, 'board.jsonl')
      const boardPosts = existsSync(boardFile) ? readJsonlIncremental(boardFile, jsonlCache).items : []
      return {
        mode: 'swarm',
        scope,
        convId,
        rootId: swarm.coordinatorId,
        swarmTitle: clean(String(swarm.roster.title || ''), 48),
        boardPostsCount: boardPosts.length,
        members,
      }
    }

  // 2. Discover parent/root/project via ConversationService (gracefully null if LS unavailable).
  const convInfo = await lsClient.getConversation(convId)
  const parentId = convInfo?.metadata?.parentConversationId
  const rootConvId = convInfo?.metadata?.rootConversationId
  const projectId = convInfo?.metadata?.projectId || process.env.ANTIGRAVITY_PROJECT_ID || ''

  const startRoot =
    scope === 'orchestrator' && isValidConvId(rootConvId)
      ? rootConvId
      : convId

  const members = []
  const visited = new Set()
  let maxDepth = 0
  let hasWorkflow = false

  async function walkTree(id, role, depth) {
    if (!isValidConvId(id) || visited.has(id) || depth > MAX_DEPTH || members.length >= MAX_AGENTS) return
    visited.add(id)
    if (depth > maxDepth) maxDepth = depth

    const { steps } = loadAgentTranscript(appDataDirs, id)
    for (const st of steps) {
      if (st?.type === 'PLANNER_RESPONSE' && Array.isArray(st.tool_calls)) {
        if (st.tool_calls.some(tc => tc?.name === 'run_workflow' || tc?.name === 'swarm')) hasWorkflow = true
      }
    }

    const isCore = id === startRoot
    members.push({
      id,
      name: clean(role || (isCore ? 'core' : id.slice(0, 8)), 28),
      role: clean(role || (isCore ? 'core' : 'subagent'), 28),
      isCore,
      depth,
    })

    // Discover children from transcript `invoke_subagent` calls.
    const childQueue = []
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i]
      if (st?.type === 'PLANNER_RESPONSE' && Array.isArray(st.tool_calls)) {
        for (let k = 0; k < st.tool_calls.length; k++) {
          const tc = st.tool_calls[k]
          if (tc?.name !== 'invoke_subagent') continue
          const resStep = steps[i + 1 + k]
          const m = typeof resStep?.content === 'string' ? /"conversationId"\s*:\s*"([^"]+)"/.exec(resStep.content) : null
          if (m && isValidConvId(m[1])) {
            let childRole = 'subagent'
            try {
              const rawRole = tc.args?.Role ?? tc.args?.TypeName
              childRole = typeof rawRole === 'string' && rawRole.startsWith('"') ? JSON.parse(rawRole) : String(rawRole || 'subagent')
            } catch {}
            childQueue.push({ id: m[1], role: childRole })
          }
        }
      }
    }

    // Also query LS ListConversations for children started via run_workflow or Orchestrator.
    const listed = await lsClient.listConversations({ parentConversationId: id, pageSize: 30, includeArchived: false })
    if (Array.isArray(listed?.conversations)) {
      for (const c of listed.conversations) {
        if (c?.id && isValidConvId(c.id)) {
          const label = c.annotations?.title || c.state?.summary || 'agent'
          childQueue.push({ id: c.id, role: clean(label, 28) })
        }
      }
    }

    for (const child of childQueue) {
      await walkTree(child.id, child.role, depth + 1)
    }
  }

  const rootTitle = clean(convInfo?.annotations?.title || 'core', 28)
  await walkTree(startRoot, rootTitle, 0)

  // 3. In explicit `orchestrator` scope, also attach sibling project conversations (or recent active brain dirs).
  if (scope === 'orchestrator') {
    let siblings = []
    if (projectId) {
      const projList = await lsClient.listConversations({ projectId, pageSize: 30, includeArchived: false })
      if (Array.isArray(projList?.conversations)) {
        siblings = projList.conversations.map(c => ({
          id: c.id,
          role: clean(c.annotations?.title || c.state?.summary || c.id.slice(0, 8), 28),
          running: c.state?.runState === 'RUN_STATE_RUNNING',
          updatedAt: Date.parse(c.state?.updateTime || '') || 0,
        }))
      }
    }
    if (siblings.length === 0) {
      // Fallback: scan recently active brain directories (last 30 minutes) without reading content.
      const cutoff = Date.now() - RECENT_BRAIN_WINDOW_MS
      for (const appData of appDataDirs) {
        const brainDir = join(appData, 'brain')
        for (const entry of safeReaddir(brainDir)) {
          if (!entry.isDirectory() || !isValidConvId(entry.name)) continue
          const tp = join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl')
          try {
            const s = statSync(tp)
            if (s.mtimeMs >= cutoff) {
              siblings.push({ id: entry.name, role: entry.name.slice(0, 8), running: false, updatedAt: s.mtimeMs })
            }
          } catch {}
        }
      }
      siblings.sort((a, b) => b.updatedAt - a.updatedAt)
    }
    for (const sib of siblings.slice(0, 16)) {
      if (!visited.has(sib.id) && members.length < MAX_AGENTS) {
        await walkTree(sib.id, sib.role, 1)
      }
    }
    if (swarm) {
      await walkTree(swarm.coordinatorId, 'coordinator', 0)
      for (const [name, info] of Object.entries(swarm.roster.members)) {
        if (info?.conversation_id && isValidConvId(info.conversation_id) && !visited.has(info.conversation_id) && members.length < MAX_AGENTS) {
          await walkTree(info.conversation_id, clean(name, 24), 1)
        }
      }
    }
  }

  let mode = 'single'
  if (scope === 'orchestrator') mode = 'orchestrator'
  else if (maxDepth > 1 || hasWorkflow || members.length > 2) mode = 'orchestrator'
  else if (members.length > 1 || isValidConvId(parentId)) mode = 'subagents'

  return {
    mode,
    scope,
    convId,
    rootId: startRoot,
    parentId: isValidConvId(parentId) ? parentId : undefined,
    members,
  }
}

function buildSatellites(entries) {
  const byStation = {}
  const maps = new Map()
  for (const e of entries) {
    if (e.mark === 'switch' || e.mark === 'done') continue
    const tgt = e.target ?? { id: `${e.station}:${e.label.toLowerCase()}`, label: clean(e.label, 18), kind: 'program' }
    if (!tgt || !tgt.id) continue
    let stMap = maps.get(e.station)
    if (!stMap) {
      stMap = new Map()
      maps.set(e.station, stMap)
    }
    let rec = stMap.get(tgt.id)
    if (!rec) {
      rec = {
        id: tgt.id,
        label: tgt.label,
        kind: tgt.kind,
        station: e.station,
        count: 0,
        runningCount: 0,
        errorCount: 0,
        firstAt: e.startedAt,
        lastAt: e.endedAt ?? e.startedAt,
      }
      stMap.set(tgt.id, rec)
    }
    rec.count++
    if (e.status === 'run') rec.runningCount++
    if (e.status === 'err' || e.status === 'block') rec.errorCount++
    const t = e.endedAt ?? e.startedAt
    if (t > rec.lastAt) rec.lastAt = t
    if (e.startedAt < rec.firstAt) rec.firstAt = e.startedAt
  }
  for (const [st, stMap] of maps.entries()) {
    byStation[st] = [...stMap.values()]
      .sort((a, b) => (b.runningCount > 0) - (a.runningCount > 0) || b.lastAt - a.lastAt || b.count - a.count)
      .slice(0, 12)
  }
  return byStation
}

/**
 * Parses all members in the topology and builds the unified Board, SVG, feed rows, and roster summary.
 */
export function buildUnifiedBoard(topology, setup, {
  focusAgentId,
  focusStation,
  themeOverride,
  now = Date.now(),
  appDataDirs = findAppDataDirs(),
} = {}) {
  const effectiveTheme = setup.theme === 'auto' && (themeOverride === 'dark' || themeOverride === 'light') ? themeOverride : setup.theme
  const renderSetup = effectiveTheme === setup.theme ? setup : { ...setup, theme: effectiveTheme }
  const members = topology.members.length > 0
    ? topology.members
    : [{ id: topology.convId, name: 'core', role: 'core', isCore: true }]

  const validFocus = focusAgentId && members.some(m => m.id === focusAgentId) ? focusAgentId : undefined
  const validStation = focusStation && STATIONS.some(s => s.id === focusStation) ? focusStation : undefined

  const parsedByMember = new Map()
  for (const m of members) {
    const { steps, hookEvents } = loadAgentTranscript(appDataDirs, m.id)
    const isCoreTarget = validFocus ? m.id === validFocus : m.isCore
    const parsed = parseTranscriptToEvents(steps, {
      convId: m.id,
      role: m.name || m.role,
      isCore: isCoreTarget,
      setup: renderSetup,
      hookEvents,
      now,
    })
    parsedByMember.set(m.id, parsed)
  }

  // Merge entries, settle invoke_subagent entries whose child has finished, and compute roster summaries.
  const mergedEntries = []
  const mergedCounts = {}
  const mergedFaults = {}
  const activeAgents = []
  const agentSummaries = []
  let coreBoard = null

  for (const m of members) {
    const parsed = parsedByMember.get(m.id)
    if (!parsed) continue
    const b = parsed.board
    const isCoreTarget = validFocus ? m.id === validFocus : m.isCore
    if (isCoreTarget) coreBoard = b

    const includeInMap = !validFocus || m.id === validFocus
    if (includeInMap) {
      for (const e of b.entries) {
        // Settle invoke_subagent entries once the child conversation stops running.
        if (e.task !== undefined && e.status === 'run') {
          const child = parsedByMember.get(e.task)
          if (child && !child.isRunning) {
            mergedEntries.push({
              ...e,
              status: child.hasError ? 'err' : 'ok',
              endedAt: child.lastActivityAt || e.startedAt,
            })
            continue
          }
        }
        mergedEntries.push(e)
      }
      for (const [st, cnt] of Object.entries(b.counts)) {
        mergedCounts[st] = (mergedCounts[st] ?? 0) + cnt
      }
      if (b.faults) {
        for (const [st, cnt] of Object.entries(b.faults)) {
          mergedFaults[st] = (mergedFaults[st] ?? 0) + cnt
        }
      }
    }

    if (!isCoreTarget && parsed.isRunning && !m.killed) {
      activeAgents.push(m.id)
    }

    const lastEntry = b.entries[b.entries.length - 1]
    const runningEntry = b.entries.findLast(e => e.status === 'run')
    const status = m.killed
      ? 'killed'
      : parsed.isRunning
        ? 'working'
        : parsed.hasError
          ? 'error'
          : 'waiting'

    agentSummaries.push({
      id: m.id,
      name: m.name,
      role: m.role,
      isCore: m.isCore,
      status,
      model: b.model ? shortModel(b.model) : (m.modelHint ? shortModel(m.modelHint) : ''),
      steps: b.step ?? 0,
      context: b.context,
      lastStation: lastEntry?.station,
      lastLabel: lastEntry?.label,
      lastActivityAt: parsed.lastActivityAt,
      runningLabel: runningEntry?.label,
      runningStation: runningEntry?.station,
    })
  }

  mergedEntries.sort((a, b) => a.startedAt - b.startedAt)
  const satellites = buildSatellites(mergedEntries)
  // Keep newest MAX_BOARD_ENTRIES plus any still-running entries.
  const keepFrom = Math.max(0, mergedEntries.length - MAX_BOARD_ENTRIES)
  const boundedEntries = mergedEntries.filter((e, idx) => idx >= keepFrom || e.status === 'run')

  const board = {
    entries: boundedEntries,
    counts: mergedCounts,
    satellites,
    model: coreBoard?.model,
    step: coreBoard?.step,
    pushed: coreBoard?.pushed,
    faults: Object.keys(mergedFaults).length ? mergedFaults : undefined,
    agents: activeAgents.length ? activeAgents : undefined,
    context: coreBoard?.context,
    spent: coreBoard?.spent,
    switchedAt: coreBoard?.switchedAt,
  }

  const maxRows = renderSetup.logRows === 'fill' ? 64 : renderSetup.logRows || LIST_ROWS
  const feedSource = validStation ? board.entries.filter(e => e.station === validStation) : board.entries
  const rows = foldRows(feedSource, maxRows, renderSetup.subagentNames)
  const { viewMode } = renderSetup
  const classicRadial = viewMode === 'radial'
  const nowInfo = nowParts(board, renderSetup.t, !classicRadial && members.length > 1 && renderSetup.subagentNames)

  // Compute deterministic ETag over state + settings (excluding `now` unless active animation state changed).
  const sigInput = JSON.stringify({
    mode: topology.mode,
    scope: topology.scope,
    focus: validFocus || '',
    station: validStation || '',
    viewMode,
    swarmTitle: topology.swarmTitle,
    detailRing: renderSetup.detailRing,
    theme: renderSetup.theme,
    layout: renderSetup.layout,
    motion: renderSetup.motion,
    core: renderSetup.core,
    lang: renderSetup.language,
    bg: renderSetup.background,
    colors: renderSetup.colors,
    contextCost: renderSetup.contextCost,
    subagentNames: renderSetup.subagentNames,
    logRows: renderSetup.logRows,
    board: {
      model: board.model,
      step: board.step,
      context: board.context,
      counts: board.counts,
      faults: board.faults,
      agents: board.agents,
      switchedAt: board.switchedAt,
      spent: board.spent,
      satellites: Object.entries(satellites).map(([st, list]) => [st, list.map(s => [s.id, s.count, s.runningCount, s.errorCount])]),
      entries: board.entries.map(e => [e.id, e.status, e.endedAt, e.tokens, e.label]),
    },
    agents: agentSummaries,
  })
  const etag = createHash('sha256').update(sigInput).digest('hex').slice(0, 24)
  const svg = classicRadial
    ? drawMap(board, now, renderSetup, validStation)
    : viewMode === 'radial-panel'
      ? drawMap(board, now, { ...renderSetup, detailRing: false, background: 'transparent' })
      : undefined
  const view = classicRadial ? undefined : {
    mode: viewMode,
    core: renderSetup.core,
    model: board.model ? shortModel(board.model) : '',
    stations: STATIONS,
    targetIcons: TARGET_ICONS,
    palette: { ...(renderSetup.theme === 'light' ? LIGHT : DARK), ...renderSetup.colors },
    background: renderSetup.background,
    motion: renderSetup.motion,
  }

  return {
    etag,
    mode: topology.mode,
    scope: topology.scope,
    conversationId: topology.convId,
    rootId: topology.rootId,
    parentId: topology.parentId,
    swarmTitle: topology.swarmTitle,
    focusedAgentId: validFocus ?? null,
    focusedStation: validStation ?? null,
    agents: agentSummaries,
    board,
    rows,
    nowParts: nowInfo,
    view,
    svg,
    strings: {
      stations: renderSetup.t.stations,
      idle: renderSetup.t.idle,
      nothingYet: renderSetup.t.nothingYet,
      running: renderSetup.t.running,
      andMore: renderSetup.t.andMore(1),
      scopeAuto: renderSetup.t.scopeAuto,
      scopeSingle: renderSetup.t.scopeSingle,
      scopeOrchestrator: renderSetup.t.scopeOrchestrator,
      allAgents: renderSetup.t.allAgents,
      orchestrator: renderSetup.t.orchestrator,
      swarm: renderSetup.t.swarm,
      subagentsMode: renderSetup.t.subagentsMode,
      singleMode: renderSetup.t.singleMode,
      openChat: renderSetup.t.openChat,
      settings: renderSetup.t.settings,
      hideMap: renderSetup.t.hideMap,
      showMap: renderSetup.t.showMap,
      waiting: renderSetup.t.waiting,
      detailRing: renderSetup.t.detailRing,
      backToMap: renderSetup.t.backToMap,
      noSubtargets: renderSetup.t.noSubtargets,
      views: viewStringsFor(renderSetup.language),
    },
  }
}
