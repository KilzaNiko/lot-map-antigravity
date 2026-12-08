// Verifies Antigravity plugin structure, privacy surface, offline-only UI, and i18n completeness.
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LANGUAGES, allTables } from '../sidecars/lot-map/engine/text.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
let failed = false
const fail = msg => {
  console.error(`check-surface: ${msg}`)
  failed = true
}

const readUtf8 = rel => readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n')

// 1. Validate plugin.json top-level fields against Antigravity spec.
const ALLOWED_MANIFEST_KEYS = new Set([
  'name', 'displayName', 'version', 'description', 'logo',
  'suggestedPrompts', 'author', 'homepage', 'repository', 'disabled',
])
const manifest = JSON.parse(readUtf8('plugin.json'))
for (const k of Object.keys(manifest)) {
  if (!ALLOWED_MANIFEST_KEYS.has(k)) fail(`plugin.json has unsupported top-level key: ${k}`)
}
if (!manifest.name) fail('plugin.json missing name')
if (!Array.isArray(manifest.suggestedPrompts) || manifest.suggestedPrompts.length > 3) {
  fail('plugin.json suggestedPrompts should be an array of at most 3 prompts')
}

// 2. Validate sidecar.json.
const sidecar = JSON.parse(readUtf8('sidecars/lot-map/sidecar.json'))
if (sidecar.has_web_ui !== true) fail('sidecar.json must set has_web_ui: true')
if (!sidecar.ui_config?.views?.some(v => v.entrypoint === 'SIDECAR_UI_ENTRYPOINT_AUX_PANE')) {
  fail('sidecar.json must declare a SIDECAR_UI_ENTRYPOINT_AUX_PANE view')
}

// 3. Validate hooks.json (must only observe SessionStart and Stop — never block/mutate tools or invocations).
const hooks = JSON.parse(readUtf8('hooks.json'))
for (const [name, spec] of Object.entries(hooks)) {
  for (const ev of Object.keys(spec)) {
    if (ev !== 'enabled' && ev !== 'SessionStart' && ev !== 'Stop') {
      fail(`hooks.json (${name}) uses disallowed blocking/latency event: ${ev}`)
    }
  }
}

// 4. Privacy & security surface scan across engine/, scripts/, and web/.
const engineDir = join(root, 'sidecars/lot-map/engine')
for (const file of readdirSync(engineDir).filter(f => f.endsWith('.mjs'))) {
  const src = readUtf8(`sidecars/lot-map/engine/${file}`)
  if (/\b(?:eval|Function)\s*\(|\bnew\s+(?:Function|XMLHttpRequest|WebSocket|EventSource)\b|\b(?:XMLHttpRequest|WebSocket|EventSource)\b/.test(src)) {
    fail(`engine/${file} references forbidden dynamic/network primitive`)
  }
  if (file !== 'orchestrator.mjs' && /\bfetch\s*\(/.test(src)) {
    fail(`engine/${file} must not call fetch()`)
  }
  if (file === 'orchestrator.mjs') {
    for (const m of src.matchAll(/\bfetch\s*\(\s*([^)]+)\)/g)) {
      if (!m[1].includes('lsAddress')) fail(`orchestrator.mjs fetch() target not local LS: ${m[1]}`)
    }
  }
}

const hookSrc = readUtf8('scripts/hook.mjs')
if (/\b(fetch|XMLHttpRequest|WebSocket|eval|Function)\b/.test(hookSrc)) {
  fail('scripts/hook.mjs references network or dynamic eval')
}

const html = readUtf8('sidecars/lot-map/web/index.html')
if (/https?:\/\//i.test(html)) {
  fail('sidecars/lot-map/web/index.html must not load external CDN resources')
}

// 5. i18n completeness across all 9 languages.
const tables = allTables()
const enKeys = Object.keys(tables.get('en')).sort()
for (const lang of LANGUAGES) {
  const tbl = tables.get(lang)
  if (!tbl) {
    fail(`Missing language table: ${lang}`)
    continue
  }
  const keys = Object.keys(tbl).sort()
  if (JSON.stringify(keys) !== JSON.stringify(enKeys)) {
    fail(`Language ${lang} keys mismatch en`)
  }
  const stKeys = Object.keys(tbl.stations).sort()
  const enStKeys = Object.keys(tables.get('en').stations).sort()
  if (JSON.stringify(stKeys) !== JSON.stringify(enStKeys)) {
    fail(`Language ${lang} station keys mismatch en`)
  }
}

if (failed) process.exit(1)
console.log(`check-surface: plugin.json, sidecar.json, hooks.json, offline privacy surface, and ${LANGUAGES.length} language tables verified`)
