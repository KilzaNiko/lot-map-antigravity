// Antigravity lifecycle hook for Lot Map (SessionStart & Stop).
// Reads JSON from stdin, records only privacy-safe metadata (folderHash, model name,
// termination reason — NEVER prompts, cwd paths, or file contents), and ALWAYS writes `{}`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clean, folderKey, isValidConvId } from '../sidecars/lot-map/engine/label.mjs'

function readStdin(timeoutMs = 1500) {
  return new Promise(resolveInput => {
    let data = ''
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveInput(data)
    }
    const timer = setTimeout(done, timeoutMs)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => {
      data += chunk
      if (data.length > 262_144) done()
    })
    process.stdin.on('end', done)
    process.stdin.on('error', done)
  })
}

/**
 * Resolves the canonical sidecar data directory from `LOT_MAP_DATA_DIR` (tests),
 * or walks up `transcriptPath` to the parent of `brain/` (so Antigravity 2.0,
 * Antigravity IDE, and Antigravity CLI each align with their own sidecar_data dir).
 */
export function resolveDataDir(transcriptPath) {
  if (process.env.LOT_MAP_DATA_DIR) return resolve(process.env.LOT_MAP_DATA_DIR)
  if (typeof transcriptPath === 'string' && transcriptPath) {
    let cur = dirname(resolve(transcriptPath))
    while (cur !== dirname(cur)) {
      if (basename(cur) === 'brain') {
        return join(dirname(cur), 'sidecar_data', 'lot-map', 'lot-map', 'data')
      }
      cur = dirname(cur)
    }
  }
  return join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'lot-map', 'lot-map', 'data')
}

export function processHookPayload(payload) {
  if (!payload || typeof payload !== 'object') return
  const convId = typeof payload.conversationId === 'string' ? payload.conversationId : ''
  if (!isValidConvId(convId)) return

  const dataDir = resolveDataDir(payload.transcriptPath)
  const eventsDir = join(dataDir, 'events')
  mkdirSync(eventsDir, { recursive: true })

  const safeId = convId.replace(/\//g, '__')
  const eventFile = join(eventsDir, `${safeId}.jsonl`)
  const now = Date.now()
  const hookName = String(payload.hookEventName ?? '')

  if (hookName === 'SessionStart') {
    const cwd = Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]
      ? String(payload.workspacePaths[0])
      : String(payload.cwd ?? '')
    const folderHash = cwd ? folderKey(cwd) : ''
    const model = clean(String(payload.modelName ?? ''), 60)
    const modelsFile = join(dataDir, 'last-models.json')
    let models = {}
    if (existsSync(modelsFile)) {
      try {
        const parsed = JSON.parse(readFileSync(modelsFile, 'utf8'))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) models = parsed
      } catch {
        models = {}
      }
    }
    const previousModel = folderHash && typeof models[folderHash] === 'string' ? clean(models[folderHash], 60) : undefined
    if (folderHash && model && model !== 'auto') {
      models[folderHash] = model
      // Bound map to 500 newest folder hashes so it never grows unboundedly.
      const keys = Object.keys(models)
      if (keys.length > 500) {
        for (const k of keys.slice(0, keys.length - 500)) delete models[k]
      }
      writeFileSync(modelsFile, JSON.stringify(models), 'utf8')
    }
    const record = {
      event: 'SessionStart',
      ts: now,
      ...(folderHash ? { folderHash } : {}),
      ...(model ? { model } : {}),
      ...(previousModel && model && model !== 'auto' && previousModel !== model ? { previousModel } : {}),
    }
    appendFileSync(eventFile, `${JSON.stringify(record)}\n`, 'utf8')
    return
  }

  if (hookName === 'Stop') {
    const record = {
      event: 'Stop',
      ts: now,
      terminationReason: clean(String(payload.terminationReason ?? ''), 48),
      fullyIdle: Boolean(payload.fullyIdle),
      hasError: Boolean(payload.error),
    }
    appendFileSync(eventFile, `${JSON.stringify(record)}\n`, 'utf8')
  }
}

async function main() {
  try {
    const raw = await readStdin()
    if (raw.trim()) {
      const payload = JSON.parse(raw)
      processHookPayload(payload)
    }
  } catch {
    // Principle 4: a fault on the map never reaches the agent or conversation.
  } finally {
    process.stdout.write('{}\n')
  }
}

// Run only when invoked directly as a CLI hook script (case-insensitive Windows drive-letter safe).
const isEntrypoint =
  Boolean(process.argv[1]) &&
  resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()
if (isEntrypoint) {
  main()
}
