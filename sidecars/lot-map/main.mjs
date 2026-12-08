// Lot Map sidecar backend for Antigravity.
// Serves the live radial activity map UI and read-only board/orchestrator API over loopback HTTP.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isValidConvId } from './engine/label.mjs'
import { buildUnifiedBoard, createLsClient, findAppDataDirs, resolveSessionTopology } from './engine/orchestrator.mjs'
import { DEFAULT_OPTIONS, setupFrom, viewModeFrom } from './engine/setup.mjs'
import { viewStringsFor } from './engine/text.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const WEB_DIR = join(__dirname, 'web')

const ALLOWED_SETTING_KEYS = new Set(Object.keys(DEFAULT_OPTIONS))

async function loadSidecarSdk() {
  try {
    return await import('sidecar_sdk')
  } catch {}
  const installedSdk = join(homedir(), '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'index.mjs')
  if (existsSync(installedSdk)) {
    try {
      return await import(pathToFileURL(installedSdk).href)
    } catch {}
  }
  return null
}

class FallbackResponse {
  constructor(body, { contentType = 'text/plain', status = 200, headers } = {}) {
    this.body = body
    this.contentType = contentType
    this.status = status
    this.headers = headers
  }
}

class FallbackSidecarApp {
  #port
  #token
  #server
  #pages = new Map()
  #apis = new Map()

  constructor({ port = 0, token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN } = {}) {
    this.#port = Number(port) || 0
    this.#token = token || ''
  }

  get config() {
    return {
      projectId: process.env.ANTIGRAVITY_PROJECT_ID,
      conversationId: process.env.ANTIGRAVITY_CONVERSATION_ID,
    }
  }

  page(path, handler) {
    this.#pages.set(path, handler)
  }

  api(path, handler, method = 'POST') {
    if (!this.#apis.has(path)) this.#apis.set(path, new Map())
    this.#apis.get(path).set(method.toUpperCase(), handler)
  }

  #validateToken(req, url) {
    if (!this.#token) return true
    const provided = req.headers['x-sidecar-token'] || url.searchParams.get('token')
    return provided === this.#token
  }

  run() {
    const preloadPath = join(homedir(), '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'preload.js')
    const preloadBody = existsSync(preloadPath)
      ? readFileSync(preloadPath, 'utf8')
      : 'window.sidecar = window.sidecar || { conversationId: new URLSearchParams(location.search).get("conversationId") || "", fetch: (u, o) => fetch(u, o), ui: {} };'
    this.#pages.set('/preload.js', () => preloadBody)

    const server = createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (req.method !== 'GET' && !this.#validateToken(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'unauthorized' }))
        return
      }
      if (req.method === 'GET' && this.#pages.has(url.pathname)) {
        Promise.resolve(this.#pages.get(url.pathname)()).then(content => {
          const isJs = url.pathname.endsWith('.js')
          res.writeHead(200, { 'Content-Type': isJs ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8' })
          res.end(content)
        }).catch(err => {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: err.message }))
        })
        return
      }
      if (this.#apis.has(url.pathname)) {
        const methodMap = this.#apis.get(url.pathname)
        if (!methodMap.has(req.method)) {
          res.writeHead(405, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Method Not Allowed' }))
          return
        }
        const handler = methodMap.get(req.method)
        let body = ''
        req.on('data', chunk => {
          body += chunk
          if (body.length > 1_048_576) req.destroy()
        })
        req.on('end', async () => {
          try {
            const data = {}
            for (const [k, v] of url.searchParams.entries()) {
              if (k.toLowerCase() !== 'token') data[k] = v
            }
            if (body) Object.assign(data, JSON.parse(body))
            const result = await handler(data)
            if (result && typeof result === 'object' && result.contentType && result.body !== undefined) {
              res.writeHead(result.status || 200, { 'Content-Type': result.contentType, ...result.headers })
              res.end(result.body)
              return
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify(result))
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: err.message }))
          }
        })
        return
      }
      res.writeHead(404)
      res.end('Not found')
    })

    return new Promise(resolveListen => {
      this.#server = server.listen(this.#port, '127.0.0.1', () => {
        console.log(`[sidecar] listening on 127.0.0.1:${server.address().port}`)
        resolveListen(server)
      })
    })
  }

  close() {
    return new Promise(resolveClose => (this.#server ? this.#server.close(() => resolveClose()) : resolveClose()))
  }
}

function resolveSettingsDir(explicitDir) {
  if (explicitDir) return resolve(explicitDir)
  if (process.env.LOT_MAP_DATA_DIR) return resolve(process.env.LOT_MAP_DATA_DIR)
  if (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) return resolve(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR)
  return join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'lot-map', 'lot-map', 'data')
}

function loadSettings(settingsFile) {
  let raw = {}
  if (existsSync(settingsFile)) {
    try {
      const parsed = JSON.parse(readFileSync(settingsFile, 'utf8'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed
    } catch {
      raw = {}
    }
  }
  return { ...DEFAULT_OPTIONS, ...raw, viewMode: viewModeFrom(raw.viewMode) }
}

const ARRAY_KEYS = new Set(['memoryServers', 'memoryCommands', 'memorySubcommands', 'memoryPaths', 'memoryLabels', 'serverStations', 'commandStations', 'colors'])

function sanitizeSettingsPatch(patch, current) {
  const next = { ...current }
  if (!patch || typeof patch !== 'object') return next
  for (const [k, v] of Object.entries(patch)) {
    if (!ALLOWED_SETTING_KEYS.has(k)) continue
    if (ARRAY_KEYS.has(k)) {
      next[k] = Array.isArray(v)
        ? v.map(x => String(x).trim()).filter(Boolean)
        : typeof v === 'string'
          ? v.split(',').map(x => x.trim()).filter(Boolean)
          : []
    } else {
      next[k] = v
    }
  }
  // Validate using setupFrom so invalid values never persist corrupt state.
  const validated = setupFrom(next)
  return {
    ...next,
    language: validated.language,
    coreName: validated.core,
    scope: validated.scope,
    hookRecords: validated.hookRecords,
    subagentNames: validated.subagentNames,
    detailRing: validated.detailRing,
    viewMode: validated.viewMode,
    contextCost: validated.contextCost,
    theme: validated.theme,
    background: validated.background,
    layout: validated.layout,
    motion: validated.motion,
    textSize: validated.textSize,
    logRows: String(validated.logRows),
    zoom: validated.zoom,
  }
}

export async function startServer({
  dataDir,
  appDataDirs,
  lsClient,
  port,
  standalone = false,
} = {}) {
  const sdk = !standalone && process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN && process.env.ANTIGRAVITY_SIDECAR_WEB_PORT
    ? await loadSidecarSdk()
    : null
  const ResponseClass = sdk?.Response ?? FallbackResponse
  const app = sdk?.SidecarApp ? new sdk.SidecarApp() : new FallbackSidecarApp({ port })

  const resolvedDataDir = resolveSettingsDir(dataDir)
  mkdirSync(resolvedDataDir, { recursive: true })
  const settingsFile = join(resolvedDataDir, 'settings.json')
  let rawSettings = loadSettings(settingsFile)

  const resolvedAppDirs = () => appDataDirs ?? findAppDataDirs()
  const ls = lsClient ?? createLsClient()

  app.page('/', () => readFileSync(join(WEB_DIR, 'index.html'), 'utf8'))

  for (const [route, file, type] of [
    ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
    ['/views.js', 'views.js', 'application/javascript; charset=utf-8'],
    ['/app.js', 'app.js', 'application/javascript; charset=utf-8'],
  ]) {
    app.api(route, () => new ResponseClass(readFileSync(join(WEB_DIR, file), 'utf8'), { contentType: type }), 'GET')
  }

  const jsonResponse = obj => new ResponseClass(JSON.stringify(obj), { contentType: 'application/json; charset=utf-8' })

  app.api('/api/health', () => jsonResponse({
    ok: true,
    appDataDirsCount: resolvedAppDirs().length,
    hasLs: ls.enabled,
  }), 'GET')

  app.api('/api/settings', () => jsonResponse({
    ok: true,
    settings: rawSettings,
  }), 'GET')

  app.api('/api/settings', data => {
    rawSettings = sanitizeSettingsPatch(data, rawSettings)
    writeFileSync(settingsFile, JSON.stringify(rawSettings, null, 2), 'utf8')
    return jsonResponse({ ok: true, settings: rawSettings })
  }, 'POST')

  app.api('/api/board', async data => {
    const convId = typeof data.conversationId === 'string' && data.conversationId
      ? data.conversationId
      : (app.config.conversationId || '')

    if (!convId || !isValidConvId(convId)) {
      const setup = setupFrom(rawSettings)
      return jsonResponse({
        conversationId: convId || null,
        empty: true,
        scope: setup.scope,
        strings: {
          nothingYet: setup.t.nothingYet,
          waiting: setup.t.waiting,
          settings: setup.t.settings,
          scopeAuto: setup.t.scopeAuto,
          scopeSingle: setup.t.scopeSingle,
          scopeOrchestrator: setup.t.scopeOrchestrator,
          views: viewStringsFor(setup.language),
        },
      })
    }

    const scopeOverride = data.scope === 'single' || data.scope === 'orchestrator' || data.scope === 'auto' ? data.scope : undefined
    const effectiveRaw = scopeOverride ? { ...rawSettings, scope: scopeOverride } : rawSettings
    const setup = setupFrom(effectiveRaw)

    const dirs = resolvedAppDirs()
    const topology = await resolveSessionTopology(convId, {
      scope: setup.scope,
      appDataDirs: dirs,
      lsClient: ls,
    })

    const focusAgentId = typeof data.agent === 'string' && isValidConvId(data.agent) ? data.agent : undefined
    const focusStation = typeof data.station === 'string' && /^[a-z]{2,12}$/.test(data.station) ? data.station : undefined
    const themeOverride = data.theme === 'dark' || data.theme === 'light' ? data.theme : undefined
    const result = buildUnifiedBoard(topology, setup, {
      focusAgentId,
      focusStation,
      themeOverride,
      appDataDirs: dirs,
    })

    if (data.etag && data.etag === result.etag) {
      return jsonResponse({ conversationId: convId, unchanged: true, etag: result.etag })
    }
    return jsonResponse(result)
  }, 'GET')

  const server = await app.run()
  return { app, server }
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()
if (isEntrypoint) {
  const { app } = await startServer()
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, async () => {
      await app.close()
      process.exit(0)
    })
  }
}
