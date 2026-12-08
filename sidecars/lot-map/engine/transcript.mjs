// Incremental Antigravity transcript.jsonl reader and privacy-preserving event normalizer.
// Extracts tool names, timestamps, token counts, model names, and subagent IDs only — never prompt/file content.
import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'
import { classify } from './classify.mjs'
import { charged, contextWindowFor, stepCosts } from './cost.mjs'
import { clean, isValidConvId, memoryIds, shortModel } from './label.mjs'

const ANCHOR_BYTES = 64
const MAX_CACHE_ENTRIES = 512

function statOf(path) {
  try {
    const s = statSync(path)
    return { mtime: s.mtimeMs, size: s.size, ino: s.ino }
  } catch {
    return { mtime: 0, size: -1, ino: 0 }
  }
}

function readExact(fd, length, position) {
  if (length <= 0) return Buffer.alloc(0)
  const buf = Buffer.allocUnsafe(length)
  let total = 0
  while (total < length) {
    const n = readSync(fd, buf, total, length - total, position + total)
    if (n <= 0) return null
    total += n
  }
  return buf
}

function parseJsonLines(buf) {
  const out = []
  let pos = 0
  while (pos < buf.length) {
    const nl = buf.indexOf(0x0a, pos)
    const end = nl < 0 ? buf.length : nl
    if (end > pos) {
      let line = buf.toString('utf8', pos, end)
      if (line.endsWith('\r')) line = line.slice(0, -1)
      if (line.trim()) {
        try {
          const obj = JSON.parse(line)
          if (obj && typeof obj === 'object') out.push(obj)
        } catch {
          // Skip malformed lines cleanly.
        }
      }
    }
    pos = end + 1
  }
  return out
}

function touchCache(cache, key, val) {
  cache.delete(key)
  cache.set(key, val)
  if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
  return val
}

function readFull(path) {
  let fd = -1
  try {
    fd = openSync(path, 'r')
    const fs = fstatSync(fd)
    const buf = readExact(fd, fs.size, 0)
    if (!buf) return null
    const lastNl = buf.lastIndexOf(0x0a)
    const readOffset = lastNl >= 0 ? lastNl + 1 : 0
    return {
      size: fs.size,
      mtime: fs.mtimeMs,
      ino: fs.ino,
      readOffset,
      headAnchor: Buffer.from(buf.subarray(0, Math.min(ANCHOR_BYTES, readOffset))),
      tailAnchor: Buffer.from(buf.subarray(Math.max(0, readOffset - ANCHOR_BYTES), readOffset)),
      completeItems: lastNl >= 0 ? parseJsonLines(buf.subarray(0, lastNl + 1)) : [],
      remBuf: Buffer.from(buf.subarray(lastNl + 1)),
    }
  } catch {
    return null
  } finally {
    if (fd >= 0) try { closeSync(fd) } catch {}
  }
}

function readAppended(path, hit) {
  let fd = -1
  try {
    fd = openSync(path, 'r')
    const fs = fstatSync(fd)
    if (fs.ino !== hit.ino || fs.size < hit.size || hit.readOffset > fs.size) return null
    if (hit.headAnchor.length > 0) {
      const h = readExact(fd, hit.headAnchor.length, 0)
      if (!h || !h.equals(hit.headAnchor)) return null
    }
    if (hit.tailAnchor.length > 0) {
      const t = readExact(fd, hit.tailAnchor.length, hit.readOffset - hit.tailAnchor.length)
      if (!t || !t.equals(hit.tailAnchor)) return null
    }
    const slice = readExact(fd, fs.size - hit.readOffset, hit.readOffset)
    if (!slice) return null
    if (hit.remBuf.length > 0 && (slice.length < hit.remBuf.length || !slice.subarray(0, hit.remBuf.length).equals(hit.remBuf))) {
      return null
    }
    const lastNl = slice.lastIndexOf(0x0a)
    let readOffset = hit.readOffset
    let headAnchor = hit.headAnchor
    let tailAnchor = hit.tailAnchor
    let added = []
    if (lastNl >= 0) {
      const completeLen = lastNl + 1
      const completeBuf = slice.subarray(0, completeLen)
      added = parseJsonLines(completeBuf)
      readOffset = hit.readOffset + completeLen
      if (completeLen >= ANCHOR_BYTES) {
        tailAnchor = Buffer.from(slice.subarray(completeLen - ANCHOR_BYTES, completeLen))
      } else {
        const keep = Buffer.concat([hit.tailAnchor, completeBuf])
        tailAnchor = Buffer.from(keep.subarray(Math.max(0, keep.length - ANCHOR_BYTES)))
      }
      if (headAnchor.length < ANCHOR_BYTES && completeLen > 0) {
        const keep = Buffer.concat([headAnchor, completeBuf])
        headAnchor = Buffer.from(keep.subarray(0, Math.min(ANCHOR_BYTES, keep.length)))
      }
    }
    const remBuf = Buffer.from(slice.subarray(lastNl + 1))
    return {
      size: fs.size,
      mtime: fs.mtimeMs,
      ino: fs.ino,
      readOffset,
      headAnchor,
      tailAnchor,
      completeItems: added.length ? hit.completeItems.concat(added) : hit.completeItems,
      remBuf,
    }
  } catch {
    return null
  } finally {
    if (fd >= 0) try { closeSync(fd) } catch {}
  }
}

/**
 * Incrementally reads a JSONL file (transcript.jsonl or hook events.jsonl).
 * Safe on Windows CRLF, torn trailing lines, truncation, and replacement.
 */
export function readJsonlIncremental(path, cache = new Map()) {
  const s = statOf(path)
  if (s.size < 0) {
    cache.delete(path)
    return { items: [], mtime: 0, size: -1 }
  }
  const hit = cache.get(path)
  if (hit && hit.size === s.size && hit.mtime === s.mtime && hit.ino === s.ino) {
    touchCache(cache, path, hit)
    return { items: hit.items, mtime: s.mtime, size: s.size }
  }
  const next = hit && hit.readOffset > 0 && s.size >= hit.size && s.ino === hit.ino
    ? readAppended(path, hit) ?? readFull(path)
    : readFull(path)
  if (!next) {
    cache.delete(path)
    return { items: [], mtime: s.mtime, size: s.size }
  }
  const remItems = next.remBuf.length ? parseJsonLines(next.remBuf) : []
  const items = remItems.length ? next.completeItems.concat(remItems) : next.completeItems
  touchCache(cache, path, { ...next, items })
  return { items, mtime: s.mtime, size: s.size }
}

/**
 * Antigravity encodes `tool_calls[].args` values as JSON strings (e.g. `"\"e:\\\\foo\""`,
 * `"{\"a\":1}"`, `"true"`). Safely decodes one JSON layer without double-decoding user text.
 */
export function unwrapArg(value) {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed) return value
  const first = trimmed[0]
  const looksJson =
    first === '"' ||
    first === '{' ||
    first === '[' ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    /^-?\d+(?:\.\d+)?$/.test(trimmed)
  if (looksJson) {
    try {
      return JSON.parse(trimmed)
    } catch {
      if (first === '"') {
        const body = trimmed.endsWith('"') && trimmed.length >= 2 ? trimmed.slice(1, -1) : trimmed.slice(1)
        return body.replace(/\\(["\\/bfnrt])/g, (_, ch) => ({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' })[ch] ?? ch)
      }
    }
  }
  return value
}

export function unwrapArgs(rawArgs) {
  if (!rawArgs || typeof rawArgs !== 'object') return {}
  const out = {}
  for (const [k, v] of Object.entries(rawArgs)) {
    out[k] = unwrapArg(v)
  }
  return out
}

export function parseTs(ts, fallback = 0) {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts
  if (typeof ts === 'string' && ts) {
    const ms = Date.parse(ts)
    if (Number.isFinite(ms)) return ms
  }
  return fallback
}

/** Extracts Created At / Completed At timestamps from GENERIC.content (returns ms numbers only). */
export function extractTimestamps(content) {
  if (typeof content !== 'string' || !content) return {}
  const createdMatch = /^Created At:\s*(.+)$/m.exec(content)
  const completedMatch = /^Completed At:\s*(.+)$/m.exec(content)
  const createdAt = createdMatch ? Date.parse(createdMatch[1].trim()) : NaN
  const completedAt = completedMatch ? Date.parse(completedMatch[1].trim()) : NaN
  return {
    ...(Number.isFinite(createdAt) ? { createdAt } : {}),
    ...(Number.isFinite(completedAt) ? { completedAt } : {}),
  }
}

/** Extracts spawned subagent conversationId from invoke_subagent GENERIC.content (ID only). */
export function extractSubagentRef(content) {
  if (typeof content !== 'string' || !content) return undefined
  const m = /"conversationId"\s*:\s*"([^"]+)"/.exec(content)
  if (!m) return undefined
  return isValidConvId(m[1]) ? m[1] : undefined
}

const COMPACT_RE = /\bcompact(?:ed|ing|ion)\b/i
const PLAN_REVIEW_RE = /\[plan review due\]|plan mode is (?:on|off)/i

/**
 * Converts a conversation's transcript steps + optional hook events into a normalized
 * single-agent Board state and list of discovered child subagent references.
 */
export function parseTranscriptToEvents(steps, { convId, role, isCore = true, setup, hookEvents = [], now = Date.now() }) {
  const { t } = setup
  const entries = []
  const counts = {}
  const faults = {}
  let spent = {}
  let pushed = 0
  let model
  let lastModel
  let switchedAt
  let context
  let stepNum = 0
  let plannerSeq = 0
  let lastActivityAt = 0
  let hasError = false
  const discoveredChildren = []
  const childSeen = new Set()
  const costs = stepCosts(setup.contextCost && isCore)
  let lastCostTokens

  let idSeq = 0
  const makeId = ts => `${convId.slice(0, 8)}-${ts.toString(36)}-${(idSeq++).toString(36)}`
  const bump = (station, countIt = true) => {
    if (countIt) counts[station] = (counts[station] ?? 0) + 1
  }
  const addFault = station => {
    if (station !== 'you') faults[station] = (faults[station] ?? 0) + 1
  }
  const pushEntry = entry => {
    entries.push(entry)
    if (entry.endedAt !== undefined && entry.endedAt > lastActivityAt) lastActivityAt = entry.endedAt
    if (entry.startedAt > lastActivityAt) lastActivityAt = entry.startedAt
  }

  // Apply SessionStart cross-session model switch if present.
  const firstSessionStart = hookEvents.find(h => h && h.event === 'SessionStart')
  if (firstSessionStart && typeof firstSessionStart.previousModel === 'string' && typeof firstSessionStart.model === 'string') {
    const prev = clean(firstSessionStart.previousModel, 60)
    const cur = clean(firstSessionStart.model, 60)
    if (prev && cur && cur !== 'auto' && prev !== cur) {
      lastModel = prev
      model = cur
      switchedAt = Number(firstSessionStart.ts) || now
      pushEntry({
        id: makeId(switchedAt),
        station: 'model',
        label: `${shortModel(prev)} → ${shortModel(cur)}`,
        from: isCore ? 'core' : 'agents',
        startedAt: switchedAt,
        endedAt: switchedAt,
        status: 'ok',
        mark: 'switch',
        ...(isCore ? {} : { agentId: convId, agentLabel: role }),
      })
      lastModel = cur
    }
  }

  let pendingTools = []
  let activeModelEntry = null
  let inTurn = false

  const closePendingTools = (ts, status = 'ok') => {
    for (const item of pendingTools) {
      if (item.entry.status === 'run' && item.entry.task === undefined) {
        item.entry.status = status
        item.entry.endedAt = Math.max(item.entry.startedAt, ts)
        if (status === 'err' || status === 'block') addFault(item.entry.station)
      }
    }
    pendingTools = []
  }

  const closeModelEntry = (ts, status = 'ok') => {
    if (activeModelEntry && activeModelEntry.status === 'run') {
      activeModelEntry.status = status
      activeModelEntry.endedAt = Math.max(activeModelEntry.startedAt, ts)
    }
    activeModelEntry = null
  }

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    if (!s || typeof s !== 'object') continue
    const ts = parseTs(s.created_at, lastActivityAt || now)
    if (ts > lastActivityAt) lastActivityAt = ts
    stepNum = typeof s.step_index === 'number' ? s.step_index + 1 : stepNum + 1

    if (s.type === 'USER_INPUT') {
      closePendingTools(ts, 'ok')
      closeModelEntry(ts, 'ok')
      if (s.source === 'USER_EXPLICIT') {
        inTurn = true
        if (isCore) {
          for (const k of Object.keys(faults)) delete faults[k]
        }
        const e = {
          id: makeId(ts),
          station: 'you',
          label: t.newMessage,
          from: isCore ? 'inbound' : 'agents',
          startedAt: ts,
          endedAt: ts,
          status: 'ok',
          target: { id: 'you:chat', label: clean(t.newMessage, 18), kind: 'plan' },
          ...(isCore ? {} : { agentId: convId, agentLabel: role }),
        }
        bump('you')
        pushEntry(e)
      }
      continue
    }

    if (s.type === 'SYSTEM_MESSAGE') {
      const content = typeof s.content === 'string' ? s.content : ''
      if (COMPACT_RE.test(content)) {
        costs.compacted()
        lastCostTokens = undefined
        bump('model')
        pushEntry({
          id: makeId(ts),
          station: 'model',
          label: t.compacting,
          from: isCore ? 'core' : 'agents',
          startedAt: ts,
          endedAt: ts,
          status: 'ok',
          ...(isCore ? {} : { agentId: convId, agentLabel: role }),
        })
      } else if (PLAN_REVIEW_RE.test(content)) {
        bump('you')
        pushEntry({
          id: makeId(ts),
          station: 'you',
          label: t.planMode,
          from: isCore ? 'inbound' : 'agents',
          startedAt: ts,
          endedAt: ts,
          status: 'ok',
          ...(isCore ? {} : { agentId: convId, agentLabel: role }),
        })
      } else if (setup.hookRecords && content) {
        const ids = memoryIds(content)
        if (ids.length > 0) {
          bump('hooks')
          pushEntry({
            id: makeId(ts),
            station: 'hooks',
            label: t.addedMemory(t.toMessage),
            from: isCore ? 'core' : 'agents',
            startedAt: ts,
            endedAt: ts,
            status: 'ok',
            ...(isCore ? {} : { agentId: convId, agentLabel: role }),
          })
          const shown = ids.slice(0, 6).map(id => `#${id}`).join(' ')
          bump('memory')
          pushed++
          pushEntry({
            id: makeId(ts),
            station: 'memory',
            label: t.records(ids.length, `${shown}${ids.length > 6 ? ' …' : ''}`),
            from: isCore ? 'inbound' : 'agents',
            startedAt: ts,
            endedAt: ts,
            status: 'ok',
            ...(isCore ? {} : { agentId: convId, agentLabel: role }),
          })
        }
      }
      continue
    }

    if (s.type === 'PLANNER_RESPONSE') {
      closePendingTools(ts, 'ok')
      closeModelEntry(ts, s.status === 'ERROR' ? 'err' : 'ok')
      plannerSeq++

      const stepModel = typeof s.model === 'string' && s.model ? clean(s.model, 60) : model
      if (stepModel && stepModel !== lastModel) {
        if (lastModel !== undefined) {
          switchedAt = ts
          bump('model', false)
          pushEntry({
            id: makeId(ts),
            station: 'model',
            label: `${shortModel(lastModel)} → ${shortModel(stepModel)}`,
            from: isCore ? 'core' : 'agents',
            startedAt: ts,
            endedAt: ts,
            status: 'ok',
            mark: 'switch',
            ...(isCore ? {} : { agentId: convId, agentLabel: role }),
          })
        }
        lastModel = stepModel
      }
      if (stepModel) model = stepModel

      const rawIn = typeof s.input_tokens === 'number' ? s.input_tokens : 0
      const rawCache = typeof s.cache_read_tokens === 'number' ? s.cache_read_tokens : 0
      const ctxTokens = rawIn + rawCache
      if (ctxTokens > 0) {
        const win = contextWindowFor(model, ctxTokens)
        context = Math.min(100, Math.round((ctxTokens / win) * 100))
      }

      const answeredIds = isCore ? costs.stepStarted() : []
      if (isCore && ctxTokens > 0) {
        const stepCost = costs.stepEnded(answeredIds, ctxTokens)
        if (stepCost) {
          const updated = charged({ entries, spent }, stepCost.calls, stepCost.before, stepCost.after)
          for (let j = 0; j < entries.length; j++) entries[j] = updated.entries[j]
          spent = updated.spent ?? spent
        }
        lastCostTokens = ctxTokens
      } else if (isCore && answeredIds.length > 0 && lastCostTokens !== undefined) {
        costs.stepEnded(answeredIds, lastCostTokens)
      }

      const isStepRunning = s.status === 'RUNNING'
      const isStepErr = s.status === 'ERROR'
      if (isStepErr) hasError = true

      const shortMod = shortModel(model || 'model')
      const stepLabel = `${shortMod} · ${t.step(plannerSeq)}${!isCore && setup.subagentNames && role ? ` · ${clean(role, 40)}` : ''}`
      const modelEntry = {
        id: makeId(ts),
        station: 'model',
        label: stepLabel,
        from: isCore ? 'core' : 'agents',
        startedAt: ts,
        ...(isStepRunning ? {} : { endedAt: ts }),
        status: isStepRunning ? 'run' : isStepErr ? 'err' : 'ok',
        target: { id: `model:${shortMod.toLowerCase()}`, label: clean(shortMod, 18), kind: 'model' },
        ...(isCore ? {} : { agentId: convId, agentLabel: role }),
      }
      bump('model')
      pushEntry(modelEntry)
      if (isStepRunning) activeModelEntry = modelEntry
      if (isStepErr) addFault('model')

      const calls = Array.isArray(s.tool_calls) ? s.tool_calls : []
      if (calls.length > 0) {
        inTurn = true
        for (const tc of calls) {
          if (!tc || typeof tc !== 'object' || !tc.name) continue
          const args = unwrapArgs(tc.args)
          const classified = classify(String(tc.name), args, setup)
          const entry = {
            id: makeId(ts),
            station: classified.station,
            label: classified.label,
            from: isCore ? 'core' : 'agents',
            startedAt: ts,
            status: 'run',
            ...(classified.target ? { target: classified.target } : {}),
            ...(isCore ? {} : { agentId: convId, agentLabel: role }),
          }
          bump(classified.station)
          pushEntry(entry)
          if (isCore) costs.called(entry.id)
          pendingTools.push({ entry, toolName: String(tc.name), args })
        }
      } else if (s.status === 'DONE' && inTurn) {
        inTurn = false
        if (isCore) costs.turnEnded()
        if (isCore) {
          bump('you')
          pushEntry({
            id: makeId(ts),
            station: 'you',
            label: t.answerReady,
            from: 'core',
            startedAt: ts,
            endedAt: ts,
            status: 'ok',
            mark: 'done',
          })
        }
      }
      continue
    }

    if (s.type === 'GENERIC') {
      const content = typeof s.content === 'string' ? s.content : ''
      const times = extractTimestamps(content)
      const startAt = times.createdAt ?? ts
      const endAt = times.completedAt ?? ts
      if (endAt > lastActivityAt) lastActivityAt = endAt

      if (pendingTools.length > 0) {
        const pending = pendingTools.shift()
        const entry = pending.entry
        entry.startedAt = startAt
        if (s.status === 'RUNNING') {
          entry.status = 'run'
          entry.endedAt = undefined
        } else if (s.status === 'ERROR' || s.status === 'INVALID') {
          entry.status = 'err'
          entry.endedAt = endAt
          addFault(entry.station)
          hasError = true
        } else {
          if (pending.toolName === 'invoke_subagent') {
            const childId = extractSubagentRef(content)
            if (childId) {
              if (!childSeen.has(childId)) {
                childSeen.add(childId)
                discoveredChildren.push({
                  conversationId: childId,
                  role: clean(String(pending.args.Role || pending.args.TypeName || ''), 40) || t.subagent,
                  typeName: clean(String(pending.args.TypeName || ''), 32),
                })
              }
              entry.task = childId
              entry.status = 'run'
              entry.endedAt = undefined
              continue
            }
          }
          entry.status = 'ok'
          entry.endedAt = endAt
        }
      } else if (s.status === 'ERROR') {
        hasError = true
        bump('hooks')
        addFault('hooks')
        pushEntry({
          id: makeId(startAt),
          station: 'hooks',
          label: 'error',
          from: isCore ? 'core' : 'agents',
          startedAt: startAt,
          endedAt: endAt,
          status: 'err',
          ...(isCore ? {} : { agentId: convId, agentLabel: role }),
        })
      }
    }
  }

  // Incorporate Stop hook event if newer than the last step (e.g. turn aborted or forced stop).
  const latestStop = hookEvents.filter(h => h && h.event === 'Stop').pop()
  if (latestStop && Number(latestStop.ts) >= lastActivityAt) {
    const stopTs = Number(latestStop.ts)
    if (latestStop.terminationReason === 'USER_CANCELED') {
      closePendingTools(stopTs, 'ok')
      closeModelEntry(stopTs, 'ok')
      if (isCore) {
        costs.turnEnded()
        bump('you')
        pushEntry({
          id: makeId(stopTs),
          station: 'you',
          label: t.turnAborted,
          from: 'core',
          startedAt: stopTs,
          endedAt: stopTs,
          status: 'err',
        })
      }
    } else if (latestStop.terminationReason === 'TERMINAL_CUSTOM_HOOK') {
      closePendingTools(stopTs, 'block')
      bump('hooks')
      addFault('hooks')
      pushEntry({
        id: makeId(stopTs),
        station: 'hooks',
        label: t.stopped('hook'),
        from: isCore ? 'core' : 'agents',
        startedAt: stopTs,
        endedAt: stopTs,
        status: 'block',
        ...(isCore ? {} : { agentId: convId, agentLabel: role }),
      })
    } else if (latestStop.fullyIdle) {
      closePendingTools(stopTs, 'ok')
      closeModelEntry(stopTs, 'ok')
    }
  }

  const lastStep = steps.length > 0 ? steps[steps.length - 1] : undefined
  const isRunning =
    entries.some(e => e.status === 'run' && e.task === undefined) ||
    lastStep?.status === 'RUNNING'

  return {
    board: {
      entries,
      counts,
      model,
      step: plannerSeq || undefined,
      pushed: pushed || undefined,
      faults: Object.keys(faults).length ? faults : undefined,
      context,
      switchedAt,
      spent: setup.contextCost && Object.keys(spent).length ? spent : undefined,
    },
    discoveredChildren,
    isRunning,
    hasError,
    lastActivityAt,
  }
}
