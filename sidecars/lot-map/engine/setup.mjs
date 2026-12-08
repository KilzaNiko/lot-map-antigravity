// The stations and the plugin's options made ready to use.
import { clean } from './label.mjs'
import { COLOR_NAMES } from './palette.mjs'
import { stringsFor } from './text.mjs'

function ring(x, y, r) {
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

export const STATIONS = [
  { id: 'you', icon: `${ring(0, -3.6, 3.4)}M-6.5 8c0-4 3-6.2 6.5-6.2s6.5 2.2 6.5 6.2` },
  { id: 'model', icon: 'M-5 -5h10v10h-10zM-2 -8.5v3.5M2 -8.5v3.5M-2 5v3.5M2 5v3.5M-8.5 -2h3.5M-8.5 2h3.5M5 -2h3.5M5 2h3.5' },
  { id: 'memory', icon: `M-5 4.5L0 -5L6 3.5M-5 4.5L6 3.5${ring(-5, 4.5, 2.1)}${ring(0, -5, 2.1)}${ring(6, 3.5, 2.1)}` },
  { id: 'files', icon: 'M-5.5 -8h7.5l3.5 3.5v12.5h-11zM2 -8v3.5h3.5' },
  { id: 'shell', icon: 'M-7.5 -5l5 5l-5 5M0 6h7.5' },
  { id: 'web', icon: `${ring(0, 0, 7.8)}M-7.8 0h15.6M0 -7.8c-4.2 4.2 -4.2 11.4 0 15.6M0 -7.8c4.2 4.2 4.2 11.4 0 15.6` },
  { id: 'browser', icon: 'M-8.5 -6.5h17v13h-17zM-8.5 -2.8h17M-6.3 -4.7h.1M-3.8 -4.7h.1' },
  { id: 'agents', icon: `M0 -4v3.5M0 -.5L-6 4M0 -.5L6 4${ring(0, -6, 2.1)}${ring(-6.5, 5.5, 2.1)}${ring(6.5, 5.5, 2.1)}` },
  { id: 'skills', icon: 'M1.5 -8.5L-5.5 1h4.5l-1.5 7.5l7.5 -9.8h-4.5z' },
  { id: 'hooks', icon: `M2.5 -5.5v8a4.2 4.2 0 1 1 -8.4 0v-1.5${ring(2.5, -7.3, 1.8)}` },
]

const VIEW_MODES = ['radial', 'radial-panel', 'branch', 'grid', 'table']

export const viewModeFrom = value => VIEW_MODES.includes(value) ? value : 'radial'

export const DEFAULT_OPTIONS = {
  language: 'en',
  coreName: 'AGY',
  scope: 'auto',
  memoryServers: ['memory'],
  memoryCommands: [],
  memorySubcommands: [],
  memoryPaths: [],
  memoryLabels: [],
  serverStations: [],
  commandStations: [],
  hookRecords: false,
  subagentNames: true,
  detailRing: true,
  viewMode: 'radial',
  contextCost: false,
  theme: 'auto',
  background: 'solid',
  colors: [],
  layout: 'you-top',
  motion: 'full',
  textSize: 'footnote',
  logRows: '16',
  zoom: 100,
}

export function zoomFrom(v) {
  const raw = typeof v === 'string' ? Number(v.trim().replace(/%$/, '')) : typeof v === 'number' ? v : Number.NaN
  if (!Number.isFinite(raw)) return 100
  return Math.max(50, Math.min(200, Math.round(raw)))
}

const SERVER_STATIONS = ['files', 'shell', 'web', 'browser', 'agents', 'skills', 'you']
const flag = (v, byDefault) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : byDefault)
const list = v =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(x => x !== '')

export function setupFrom(options = {}) {
  const memoryLabels = new Map()
  for (const pair of list(options.memoryLabels)) {
    const at = pair.indexOf('=')
    if (at > 0 && at < pair.length - 1) memoryLabels.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
  }
  const stationsFrom = value => {
    const chosen = new Map()
    for (const pair of list(value)) {
      const at = pair.indexOf('=')
      const station = SERVER_STATIONS.find(id => id === pair.slice(at + 1).trim())
      if (at > 0 && station !== undefined) chosen.set(pair.slice(0, at).trim(), station)
    }
    return chosen
  }
  const core = typeof options.coreName === 'string' ? [...clean(options.coreName)].slice(0, 10).join('').trim() : ''
  const logRows = options.logRows === 'fill' ? 'fill' : options.logRows === '32' || options.logRows === 32 ? 32 : 16
  const scope = options.scope === 'single' || options.scope === 'orchestrator' ? options.scope : 'auto'
  return {
    t: stringsFor(options.language),
    language: typeof options.language === 'string' ? options.language : 'en',
    core: core === '' ? 'AGY' : core,
    scope,
    memoryServers: new Set(list(options.memoryServers ?? DEFAULT_OPTIONS.memoryServers)),
    memoryCommands: list(options.memoryCommands),
    memorySubcommands: new Set(list(options.memorySubcommands)),
    memoryPaths: list(options.memoryPaths),
    memoryLabels,
    serverStations: stationsFrom(options.serverStations),
    commandStations: stationsFrom(options.commandStations),
    hookRecords: flag(options.hookRecords, false),
    subagentNames: flag(options.subagentNames, true),
    detailRing: flag(options.detailRing, true),
    viewMode: viewModeFrom(options.viewMode),
    contextCost: flag(options.contextCost, false),
    theme: options.theme === 'dark' || options.theme === 'light' ? options.theme : 'auto',
    background: options.background === 'transparent' ? 'transparent' : 'solid',
    colors: colorsFrom(options.colors),
    layout: options.layout === 'you-bottom' ? 'you-bottom' : 'you-top',
    motion: options.motion === 'reduced' ? 'reduced' : 'full',
    textSize: options.textSize === 'caption' || options.textSize === 'body' ? options.textSize : 'footnote',
    logRows,
    zoom: zoomFrom(options.zoom),
  }
}

export function colorsFrom(v) {
  const out = {}
  for (const pair of list(v)) {
    const at = pair.indexOf('=')
    const key = COLOR_NAMES[pair.slice(0, at).trim()]
    const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.exec(pair.slice(at + 1).trim())?.[0].toLowerCase()
    if (at < 1 || key === undefined || hex === undefined) continue
    out[key] = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  }
  return out
}
