// Small pure tools every label and identifier is made with. Nothing here leaks content.

/** A path with Windows separators written as `/`, so that one rule reads paths from every system. */
export const slashes = path => path.replace(/\\/g, '/')

export const lastTwo = path => slashes(path).split('/').filter(Boolean).slice(-2).join('/')

const HOST = /^(?:[\p{L}\p{N}.-]+|\[[0-9a-f:.]+\])(?::\d+)?$/iu

/** Schemes whose address names no host at all: the scheme is all there is to show. */
const HOSTLESS = new Set(['mailto', 'data', 'javascript', 'tel', 'sms', 'blob', 'about', 'urn', 'magnet', 'view-source'])

/**
 * Only the host: a login, a password, a path or a query never reach a label.
 */
export function hostOf(url) {
  const hostless = /^([a-z][a-z0-9+.-]*):(?![/\\]{2})(?!\d*(?:[/?#\\]|$))/i.exec(url)?.[1]
  if (hostless !== undefined && !/^(?:https?|wss?|ftp)$/i.test(hostless)) return HOSTLESS.has(hostless.toLowerCase()) ? hostless : ''
  const [, special = '', other = '', rest = ''] = /^(?:(https?|wss?|ftp):[/\\]*|([a-z][a-z0-9+.-]*):\/\/)?(.*)$/is.exec(url) ?? []
  const scheme = special || other
  const end = rest.search(/[/?#\\]/)
  const first = end < 0 ? rest : rest.slice(0, end)
  const beyond = end < 0 ? '' : rest.slice(end)
  let host = first.split('@').pop() ?? ''
  if (!first.startsWith('[') && !first.includes('@') && first.includes(':') && beyond.includes('@')) {
    host = ''
  }
  return HOST.test(host) ? host.slice(0, 40) : scheme
}

/** A text cut to `max` characters, the last of them `…`. Counted in whole characters: an emoji is never cut in two. */
export function cut(text, max) {
  if (text.length <= max) return text
  const all = [...text]
  return all.length > max ? `${all.slice(0, max - 1).join('')}…` : text
}

/**
 * A label as it may be shown: no control characters, direction marks, zero-width space, soft hyphen, or line separators.
 * The zero-width joiner and non-joiner stay for multi-part emojis and scripts.
 */
export function clean(label, max = 120) {
  const text = String(label ?? '').replace(/(?:(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}])+/gu, ' ').replace(/ {2,}/g, ' ').trim()
  return cut(text, max)
}

/** Antigravity and Claude Code memory folders; anything else is user-configured via `memoryPaths`. */
export const isMemoryPath = (path, setup) => {
  const p = slashes(path)
  return (
    /\/\.claude\/projects\/[^/]+\/memory\//.test(p) ||
    /\/\.gemini\/(?:[^/]+\/)?memory\//.test(p) ||
    /\/MEMORY\.md$/i.test(p) ||
    setup.memoryPaths.some(part => p.includes(slashes(part)))
  )
}

export const str = v => (typeof v === 'string' ? v : '')

/**
 * Short human-readable model label for the core circle and rows.
 * - `claude-opus-5-5-medium` -> `opus 5.5`
 * - `gemini-4-neon-high` -> `gemini 4 neon`
 * - `gemini-2.5-pro-preview-06-05` -> `gemini 2.5 pro`
 */
export function shortModel(model) {
  const raw = clean(String(model ?? ''), 60)
  if (!raw) return ''
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-(?:high|medium|low|lite))?$/i.exec(raw)
  if (claude) return `${claude[1].toLowerCase()} ${claude[2]}${claude[3] !== undefined ? `.${claude[3]}` : ''}`
  const gemini = /^gemini-([\d.]+)-([a-z0-9]+)(?:-(?:preview|exp|high|medium|low|lite|thinking|latest|\d{2}-\d{2}|\d{8}))*$/i.exec(raw)
  if (gemini) return cut(`gemini ${gemini[1]} ${gemini[2].toLowerCase()}`, 18)
  const stripped = raw.replace(/-(?:high|medium|low|lite|\d{8})$/i, '').replace(/-/g, ' ')
  return cut(stripped, 18)
}

export function formatMs(ms, t) {
  if (!Number.isFinite(ms)) return t.ms(1)
  const tenths = Math.round(ms / 100)
  const seconds = Math.round(ms / 1000)
  if (Math.round(ms) < 1000) return t.ms(Math.max(1, Math.round(ms)))
  if (tenths < 600) return t.seconds((tenths / 10).toFixed(1))
  if (seconds < 3600) return t.minutes(Math.floor(seconds / 60), seconds % 60)
  const minutes = Math.round(seconds / 60)
  return t.hours(Math.floor(minutes / 60), minutes % 60)
}

/** Short token count: `420`, `42k`, `2M`. */
export function formatTokens(tokens) {
  const n = Number.isFinite(tokens) ? Math.max(0, Math.round(tokens)) : 0
  if (n < 1000) return String(n)
  const k = Math.round(n / 1000)
  return k < 1000 ? `${k}k` : `${Math.round(n / 1_000_000)}M`
}

export function firstLine(text, max = 72) {
  const line = (String(text ?? '').split('\n').find(l => l.trim() !== '') ?? '').trim()
  return cut(line, max)
}

export function memoryIds(text) {
  return [...new Set([...String(text ?? '').matchAll(/\[(?:[a-z]+ )?#(\d+)/g)].map(m => m[1] ?? ''))]
}

/**
 * A folder's mark: sixteen hex digits made from its path via two FNV-1a sums.
 * The path cannot be read back from it; never stores raw paths.
 */
export function folderKey(path) {
  const s = String(path ?? '')
  let a = 0x811c9dc5
  let b = 0xc9dc5118
  for (let i = 0; i < s.length; i++) {
    const unit = s.charCodeAt(i)
    a = Math.imul(a ^ unit, 0x01000193)
    b = Math.imul(b ^ unit, 0x01000193)
    b = (b << 13) | (b >>> 19)
  }
  const hex = n => (n >>> 0).toString(16).padStart(8, '0')
  return hex(a) + hex(b)
}

const ID_RE = /^[0-9a-f-]{8,}$/i
const V1_REALM_RE = /^[A-Za-z0-9_-]{1,64}$/
const V1_ACTOR_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}(?:@[A-Za-z0-9][A-Za-z0-9_.-]{0,63})?$/
const V1_LEAF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export function isQualifiedConvId(id) {
  if (typeof id !== 'string' || !id.startsWith('v1/') || id.includes('..')) return false
  const parts = id.split('/')
  return parts.length === 4 && V1_REALM_RE.test(parts[1]) && V1_ACTOR_RE.test(parts[2]) && V1_LEAF_RE.test(parts[3])
}

export const isValidConvId = id => typeof id === 'string' && (ID_RE.test(id) || isQualifiedConvId(id))
