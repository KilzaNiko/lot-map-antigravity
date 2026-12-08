// The rows under the map: what folds into one, and the line of what runs now.
import { shortModel } from './label.mjs'

const rowOf = (e, took) => ({
  entry: e,
  times: 1,
  tookMs: took,
  ...(e.tokens !== undefined ? { tokens: e.tokens, ...(e.shared ? { isShared: true } : {}) } : {}),
})

function fold(row, e, took) {
  row.times++
  row.tookMs += took
  if (e.tokens === undefined && row.tokens === undefined) return
  if (e.tokens === undefined || row.tokens === undefined || e.shared) row.isShared = true
  row.tokens = (row.tokens ?? 0) + (e.tokens ?? 0)
}

const isPlain = e => e.status === 'ok' && e.mark === undefined

export const LIST_ROWS = 16

/**
 * Newest rows first. Consecutive finished calls at one station fold into one row.
 * With `apart`, calls of different agents never share a row.
 * Running calls stay pinned at the end even past `max`.
 */
export function foldRows(entries, max = LIST_ROWS, apart = false) {
  const rows = []
  const running = []
  let isCut = false
  const held = Math.max(1, Math.floor(max / 2))
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    if (e === undefined) continue
    const took = e.endedAt === undefined ? 0 : Math.max(0, e.endedAt - e.startedAt)
    const last = rows[rows.length - 1]
    if (
      !isCut &&
      last !== undefined &&
      isPlain(e) &&
      isPlain(last.entry) &&
      last.entry.station === e.station &&
      last.entry.from === e.from &&
      (!apart || last.entry.agentId === e.agentId)
    ) {
      fold(last, e, took)
      continue
    }
    if (rows.length >= max) {
      isCut = true
      if (e.status !== 'run') continue
      const oldest = running[running.length - 1]
      if (running.length < held || oldest === undefined) running.push({ ...rowOf(e, took), isHeld: true })
      else oldest.times++
      continue
    }
    rows.push(rowOf(e, took))
  }
  return running.length === 0 ? rows : [...rows.slice(0, max - running.length), ...running]
}

export function nowParts(board, t, nameAgents = false) {
  const running = board.entries.filter(e => e.status === 'run')
  const top = running[running.length - 1]
  const agent = nameAgents && top?.agentLabel && top.from === 'agents' ? ` · ${top.agentLabel}` : ''
  const what = top === undefined ? t.idle : `${t.stations[top.station]}: ${top.label}${agent}${running.length > 1 ? t.andMore(running.length - 1) : ''}`
  const figures = [
    board.context === undefined ? '' : `${Math.round(board.context)}%`,
    board.model === undefined || top?.station === 'model' ? '' : shortModel(board.model),
  ]
  return { what, meter: figures.filter(Boolean).join(' · ') }
}

export function describeNow(board, t) {
  const running = board.entries.filter(e => e.status === 'run')
  const context = board.context === undefined ? '' : ` · ${t.context} ${Math.round(board.context)}%`
  const top = running[running.length - 1]
  const model = board.model !== undefined ? ` · ${shortModel(board.model)}` : ''
  if (top === undefined) return `${t.idle}${context}${model}`
  return `${t.stations[top.station]}: ${top.label}${running.length > 1 ? t.andMore(running.length - 1) : ''}${context}`
}

export function keepNewest(kept, max) {
  for (const key of kept.keys()) {
    if (kept.size <= max) break
    kept.delete(key)
  }
}
