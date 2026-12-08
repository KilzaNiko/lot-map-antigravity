// How the board is drawn: one SVG, the agent in the centre, 10 stations, optional 2nd-level orbital satellites,
// and an interactive station drill-down view.
import { formatTokens, shortModel } from './label.mjs'
import { DARK, LIGHT, lightRules } from './palette.mjs'
import { STATIONS } from './setup.mjs'

export const MAP_ASPECT = 430 / 460
const NODE = 22
const SAT_R = 12
const CORE = 40
const HUB = CORE + 8

const FONT = 'font-family="SF Mono, ui-monospace, Menlo, monospace"'

export const PULSE_MS = 800
const RIPPLE_MS = 450
export const GLOW_MS = 3200
export const ALARM_MS = 6000
export const SWITCH_MS = 8000
export const DONE_MS = 1100
const TRAIL_STOPS = 7
export const TRAIL_HOLD_MS = 40_000
export const TRAIL_FADE_MS = 20_000

export const TARGET_ICONS = {
  vm: 'M-5.5 -4.5h11v7h-11zM-3 4.5h6M0 2.5v2',
  container: 'M-5.5 -3.5l5.5 -3l5.5 3v6l-5.5 3l-5.5 -3zM-5.5 -3.5l5.5 3l5.5 -3M0 -.5v6',
  remote: 'M-5 -4l4 4l-4 4M1 4h4M-6 -6h12v12h-12z',
  mcp: 'M-2.5 -5.5v3.5M2.5 -5.5v3.5M-4.5 -2h9v4a4.5 4.5 0 0 1 -9 0zM0 2.5v3.5',
  skill: 'M1 -6L-4 0.5h3l-1 5.5l5 -6.5h-3z',
  agent: 'M0 -3v2.5M0 -.5L-4.5 3M0 -.5L4.5 3M-5 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0M2 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  dir: 'M-6 -4h4.5l1.5 1.5h6v6.5h-12z',
  file: 'M-4 -5.5h5.5l2.5 2.5v8.5h-8zM1.5 -5.5v2.5h2.5',
  domain: 'M0 -5.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0 -11M-5.5 0h11M0 -5.5c-2.5 3 -2.5 8 0 11M0 -5.5c2.5 3 2.5 8 0 11',
  program: 'M-5 -3.5l3.5 3.5l-3.5 3.5M0 4h5',
  plan: 'M-4.5 -5h9v10h-9zM-2.5 -2h5M-2.5 0.5h5M-2.5 3h3',
  model: 'M-3.5 -3.5h7v7h-7zM-1.5 -6v2.5M1.5 -6v2.5M-1.5 3.5v2.5M1.5 3.5v2.5M-6 -1.5h2.5M-6 1.5h2.5M3.5 -1.5h2.5M3.5 1.5h2.5',
  memory: 'M-3.5 3L0 -3.5L3.5 2.5M-3.5 3L3.5 2.5M0 -5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0 -3',
  hook: 'M2 -4v5.5a3 3 0 1 1 -6 0v-1M2 -5.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0 -3',
}

const turn = (i, shift) => ((i + shift) * 2 * Math.PI) / STATIONS.length
const at = (a, g, f = 1) => ({ x: g.CX + g.RX * f * Math.sin(a), y: g.CY - g.RY * f * Math.cos(a) })
const place = (i, shift, g) => at(turn(i, shift), g)
const indexOf = id => STATIONS.findIndex(s => s.id === id)

const n1 = v => (Math.round(v * 10) / 10).toString()
const clock = ms => `${(ms / 1000).toFixed(3)}s`

function edge(from, to, r) {
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return { x: from.x + ((to.x - from.x) * r) / d, y: from.y + ((to.y - from.y) * r) / d }
}

function aside(a, b, off) {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const dx = (-(b.y - a.y) * off) / d
  const dy = ((b.x - a.x) * off) / d
  return [{ x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy }]
}

function pulse(a, b, color, age, radius, isHollow = false) {
  const path = `M${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}`
  let out = ''
  for (let k = isHollow ? 0 : 2; k >= 0; k--) {
    const timing = `begin="${clock(k * 45 - age)}" dur="${clock(PULSE_MS)}" fill="freeze"`
    const peak = n1(1 - 0.36 * k)
    const paint = isHollow ? `fill="none" stroke="${color}" stroke-width="1.4"` : `fill="${color}"`
    out +=
      `<circle r="${n1(radius * (1 - 0.27 * k))}" ${paint} opacity="0">` +
      `<animateMotion path="${path}" ${timing}/>` +
      `<animate attributeName="opacity" values="${peak};${peak};0" keyTimes="0;.82;1" ${timing}/>` +
      `</circle>`
  }
  return out
}

function ripple(p, r, color, age) {
  const timing = `begin="${clock(PULSE_MS - age)}" dur="${clock(RIPPLE_MS)}" fill="freeze"`
  return (
    `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${r}" fill="none" stroke="${color}" stroke-width="1.2" opacity="0">` +
    `<animate attributeName="r" values="${r};${r + 11}" ${timing}/>` +
    `<animate attributeName="opacity" values=".7;0" ${timing}/></circle>`
  )
}

function beam(a, b, color, age, isDashed) {
  return (
    `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" stroke="${color}" stroke-width="1.4"${isDashed ? ' stroke-dasharray="3 4"' : ''} opacity="0">` +
    `<animate attributeName="opacity" values=".75;0" begin="${clock(-age)}" dur="${clock(GLOW_MS / 2)}" fill="freeze"/></line>`
  )
}

const BEND = [0.5, 0.5, 0.4, 0.45, 0.55, 0.75]

function leg(i, j, shift, g) {
  const n = STATIONS.length
  let steps = (((j - i) % n) + n) % n
  if (steps > n / 2) steps -= n
  const bend = at(turn(i + steps / 2, shift), g, BEND[Math.abs(steps)] ?? 0.5)
  const a = edge(place(i, shift, g), bend, NODE + 4)
  const b = edge(place(j, shift, g), bend, NODE + 4)
  return { path: `M${n1(a.x)} ${n1(a.y)}Q${n1(bend.x)} ${n1(bend.y)} ${n1(b.x)} ${n1(b.y)}`, end: b }
}

export function routeOf(entries, max = TRAIL_STOPS) {
  const stops = []
  for (const e of entries) {
    if (e.from === 'agents' || e.station === 'model') continue
    const last = stops[stops.length - 1]
    if (last !== undefined && last.station === e.station) last.at = e.startedAt
    else stops.push({ station: e.station, at: e.startedAt })
  }
  return stops.slice(-max)
}

function trail(entries, now, c, isStill, shift, g) {
  const stops = routeOf(entries)
  let out = ''
  for (let k = 1; k < stops.length; k++) {
    const from = stops[k - 1]
    const to = stops[k]
    if (from === undefined || to === undefined) continue
    const { path, end } = leg(indexOf(from.station), indexOf(to.station), shift, g)
    const isHead = k === stops.length - 1
    const age = now - to.at
    if (age >= TRAIL_HOLD_MS + TRAIL_FADE_MS) continue
    const opacity = n1(0.12 + (0.5 * k) / (stops.length - 1))
    const fade = `<animate attributeName="opacity" values="${opacity};0" begin="${clock(TRAIL_HOLD_MS - age)}" dur="${clock(TRAIL_FADE_MS)}" fill="freeze"/>`
    const drawing = isHead && !isStill
      ? ` pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" values="1;0" begin="${clock(to.at - now)}" dur=".5s" fill="freeze"/>`
      : '>'
    out += `<path d="${path}" fill="none" stroke="${c.trail}" stroke-width="${isHead ? 1.5 : 1.1}" stroke-linecap="round" opacity="${opacity}"${drawing}${fade}</path>`
    if (isHead) {
      out +=
        `<circle cx="${n1(end.x)}" cy="${n1(end.y)}" r="2.4" fill="${c.trail}" opacity="${isStill ? '.85' : '0'}">` +
        (isStill ? '' : `<animate attributeName="opacity" values="0;.85" begin="${clock(to.at - now + 400)}" dur=".15s" fill="freeze"/>`) +
        `<animate attributeName="opacity" values=".85;0" begin="${clock(TRAIL_HOLD_MS - age)}" dur="${clock(TRAIL_FADE_MS)}" fill="freeze"/></circle>`
    }
  }
  return out
}

export const SHOWN = 40

export const shownOf = entries => {
  const from = entries.length - SHOWN
  return from <= 0 ? entries : entries.filter((e, i) => i >= from || e.status === 'run')
}

function station(s, i, { entries, board, now, c, names, isStill, shift, spent, g }) {
  const p = place(i, shift, g)
  const x = n1(p.x)
  const y = n1(p.y)
  const count = board.counts[s.id] ?? 0
  const own = entries.filter(e => e.station === s.id)
  const running = own.filter(e => e.status === 'run')
  const latest = own.length > 0 ? own[own.length - 1] : undefined
  const since = latest === undefined ? Infinity : now - (latest.endedAt ?? latest.startedAt)
  const alarm = own.filter(e => e.status === 'block' || e.status === 'err').pop()
  const alarmAge = alarm === undefined ? Infinity : now - (alarm.endedAt ?? alarm.startedAt)
  const isAlarm = alarmAge < ALARM_MS
  const isLit = running.length > 0 || since < GLOW_MS
  const [main, hot] = s.id === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]
  const color = isAlarm ? c.red : main
  const fade = isAlarm ? alarmAge : since
  const span = isAlarm ? ALARM_MS : GLOW_MS

  let under = ''
  if (isLit || isAlarm) {
    under +=
      running.length > 0 && !isAlarm
        ? `<circle cx="${x}" cy="${y}" r="${NODE + 10}" fill="${color}" opacity=".16"/>`
        : `<circle cx="${x}" cy="${y}" r="${NODE + 10}" fill="${color}" opacity="0">` +
          `<animate attributeName="opacity" values=".3;0" begin="${clock(-fade)}" dur="${clock(span)}" fill="freeze"/></circle>`
  }
  if (running.length > 0) {
    const elapsed = now - Math.min(...running.map(e => e.startedAt))
    const beat = `begin="${clock(-(elapsed % 1400))}" dur="1.4s" repeatCount="indefinite"`
    if (!isStill) {
      under +=
        `<circle cx="${x}" cy="${y}" r="${NODE}" fill="none" stroke="${color}" stroke-width="1.3">` +
        `<animate attributeName="r" values="${NODE};${NODE + 15}" ${beat}/>` +
        `<animate attributeName="opacity" values=".9;0" ${beat}/></circle>`
    }
    const hand = (r, width, lapMs, isOnce) =>
      `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${hot}" stroke-width="${width}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" transform="rotate(-90 ${x} ${y})">` +
      `<animate attributeName="stroke-dashoffset" values="1;0" begin="${clock(-(isOnce ? Math.min(elapsed, lapMs) : elapsed % lapMs))}" dur="${clock(lapMs)}" ${isOnce ? 'fill="freeze"' : 'repeatCount="indefinite"'}/></circle>`
    under += hand(NODE + 4, 2.2, 60_000, false) + hand(NODE + 8, 1.2, 600_000, true)
  }

  const lit = `<circle cx="${x}" cy="${y}" r="${NODE}" fill="none" stroke="${color}" stroke-width="1.2"`
  const cooling =
    running.length > 0
      ? `${lit}/>`
      : isLit || isAlarm
        ? `${lit} opacity="0"><animate attributeName="opacity" values="1;0" begin="${clock(-fade)}" dur="${clock(span)}" fill="freeze"/></circle>`
        : ''
  const glyphColor = isAlarm ? c.red : isLit ? hot : s.id === 'memory' && count > 0 ? main : c.ash
  const rim = `paint-order="stroke" stroke="${c.ground}" stroke-width="3.5" stroke-linejoin="round"`
  let over =
    `<g class="lm-station" data-station="${s.id}" style="cursor:pointer">` +
    `<circle cx="${x}" cy="${y}" r="${NODE + 6}" fill="transparent"/>` +
    `<circle cx="${x}" cy="${y}" r="${NODE}" fill="${c.raised}" stroke="${c.line}" stroke-width="1.2"/>${cooling}` +
    `<path transform="translate(${x} ${y})" d="${s.icon}" fill="none" stroke="${glyphColor}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<text x="${x}" y="${n1(p.y + NODE + 15)}" text-anchor="middle" ${FONT} font-size="11.5" ${rim} fill="${isLit || isAlarm ? c.bone : c.ash}">${escapeXml(names[s.id])}</text>`

  if (count > 0) {
    const pushed = s.id === 'memory' ? Math.min(count, board.pushed ?? 0) : 0
    const asked = count - pushed
    const figures =
      pushed === 0 ? String(count) : `${asked > 0 ? `${asked} ` : ''}<tspan fill="${main}">↓${pushed}</tspan>`
    const tokens = spent?.[s.id] ?? 0
    const cost = tokens > 0 ? ` · ${formatTokens(tokens)}` : ''
    over += `<text x="${x}" y="${n1(p.y + NODE + 28)}" text-anchor="middle" ${FONT} font-size="9.5" ${rim} fill="${c.dim}">${figures}${cost}</text>`
  }

  const corner = NODE * 0.74
  if (running.length > 1) {
    over +=
      `<circle cx="${n1(p.x + corner)}" cy="${n1(p.y - corner)}" r="8" fill="${c.raised}" stroke="${color}" stroke-width="1"/>` +
      `<text x="${n1(p.x + corner)}" y="${n1(p.y - corner + 3)}" text-anchor="middle" ${FONT} font-size="8.5" fill="${hot}">×${running.length}</text>`
  }
  const faults = board.faults?.[s.id] ?? 0
  if (faults > 0) {
    over +=
      `<circle cx="${n1(p.x - corner)}" cy="${n1(p.y - corner)}" r="7.5" fill="${c.red}"/>` +
      `<text x="${n1(p.x - corner)}" y="${n1(p.y - corner + 3.1)}" text-anchor="middle" ${FONT} font-size="9" font-weight="700" fill="${c.ground}">${faults > 99 ? '99+' : faults}</text>`
  }
  over += '</g>'
  return { under, over }
}

function satelliteLabelPos(sp, angle) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  if (cos > 0.42) {
    return { x: sp.x, y: sp.y - SAT_R - 6, anchor: sin > 0.25 ? 'start' : sin < -0.25 ? 'end' : 'middle' }
  }
  if (cos < -0.42) {
    return { x: sp.x, y: sp.y + SAT_R + 12, anchor: sin > 0.25 ? 'start' : sin < -0.25 ? 'end' : 'middle' }
  }
  if (sin >= 0) return { x: sp.x + SAT_R + 5, y: sp.y + 3, anchor: 'start' }
  return { x: sp.x - SAT_R - 5, y: sp.y + 3, anchor: 'end' }
}

const FAN_OFFSETS = [[0], [-0.13, 0.13], [-0.21, 0, 0.21]]

function drawSatellitesRing(board, recent, now, c, isStill, shift, g) {
  const satsMap = board.satellites ?? {}
  const rim = `paint-order="stroke" stroke="${c.ground}" stroke-width="3" stroke-linejoin="round"`
  let under = ''
  let pulses = ''
  let over = ''

  // Subtle 2nd orbital ring guide.
  under += `<ellipse cx="${g.CX}" cy="${g.CY}" rx="${g.RX2}" ry="${g.RY2}" fill="none" stroke="${c.line}" stroke-width=".6" opacity=".32" stroke-dasharray="2 6"/>`

  STATIONS.forEach((s, i) => {
    const list = satsMap[s.id] ?? []
    if (list.length === 0) return
    const shown = list.slice(0, 3)
    const offsets = FAN_OFFSETS[shown.length - 1] ?? [0]
    const parentPos = place(i, shift, g)
    const baseAngle = turn(i, shift)
    const [main, hot] = s.id === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]

    shown.forEach((sat, idx) => {
      const angle = baseAngle + (offsets[idx] ?? 0)
      const sp = { x: g.CX + g.RX2 * Math.sin(angle), y: g.CY - g.RY2 * Math.cos(angle) }
      const a = edge(parentPos, sp, NODE + 1)
      const b = edge(sp, parentPos, SAT_R + 1)
      const isRun = sat.runningCount > 0
      const isErr = sat.errorCount > 0 && now - sat.lastAt < ALARM_MS
      const isHot = isRun || now - sat.lastAt < GLOW_MS
      const strokeColor = isErr ? c.red : isHot ? main : c.spoke

      under += `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" stroke="${strokeColor}" stroke-width="${isHot ? 1.2 : 0.8}" opacity="${isHot ? '.7' : '.45'}" stroke-dasharray="2 3"/>`

      if (isRun && !isStill) {
        const beat = `begin="${clock(-((now - sat.firstAt) % 1400))}" dur="1.4s" repeatCount="indefinite"`
        under +=
          `<circle cx="${n1(sp.x)}" cy="${n1(sp.y)}" r="${SAT_R}" fill="none" stroke="${main}" stroke-width="1">` +
          `<animate attributeName="r" values="${SAT_R};${SAT_R + 8}" ${beat}/>` +
          `<animate attributeName="opacity" values=".8;0" ${beat}/></circle>`
      }

      if (!isStill) {
        const recentEntry = recent.filter(e => e.station === s.id && e.target?.id === sat.id && now - e.startedAt < PULSE_MS + RIPPLE_MS).slice(-2)
        for (const e of recentEntry) {
          pulses += pulse(a, b, e.status === 'err' ? c.red : hot, now - e.startedAt, 2.4)
        }
      }

      const iconPath = TARGET_ICONS[sat.kind] ?? TARGET_ICONS.program
      const borderColor = isErr ? c.red : isRun ? main : isHot ? hot : c.line
      const labelPos = satelliteLabelPos(sp, angle)
      const countText = sat.count > 1 ? ` · ${sat.count}` : ''

      over +=
        `<g class="lm-sat" data-station="${s.id}" style="cursor:pointer">` +
        `<circle cx="${n1(sp.x)}" cy="${n1(sp.y)}" r="${SAT_R}" fill="${c.raised}" stroke="${borderColor}" stroke-width="${isRun || isErr ? 1.3 : 1}"/>` +
        `<path transform="translate(${n1(sp.x)} ${n1(sp.y)}) scale(.85)" d="${iconPath}" fill="none" stroke="${isErr ? c.red : isHot ? hot : c.ash}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<text x="${n1(labelPos.x)}" y="${n1(labelPos.y)}" text-anchor="${labelPos.anchor}" ${FONT} font-size="9" ${rim} fill="${isHot ? c.bone : c.ash}">${escapeXml(sat.label)}${countText ? `<tspan fill="${c.dim}">${countText}</tspan>` : ''}</text>` +
        `</g>`
    })

    if (list.length > 3) {
      const morePos = { x: g.CX + (g.RX2 + 16) * Math.sin(baseAngle), y: g.CY - (g.RY2 + 16) * Math.cos(baseAngle) }
      over += `<text x="${n1(morePos.x)}" y="${n1(morePos.y)}" text-anchor="middle" ${FONT} font-size="8.5" ${rim} fill="${c.dim}" data-station="${s.id}" style="cursor:pointer">+${list.length - 3}</text>`
    }
  })

  return under + pulses + over
}

function drawDrillDown(board, now, setup, focusStation, c) {
  const s = STATIONS.find(x => x.id === focusStation) ?? STATIONS[0]
  const W = 540
  const H = 500
  const CX = 270
  const CY = 250
  const RX = 172
  const RY = 160
  const CENTER_R = 44
  const SAT_NODE = 20
  const core = { x: CX, y: CY }
  const sats = (board.satellites?.[s.id] ?? []).slice(0, 10)
  const recent = shownOf(board.entries).filter(e => e.station === s.id)
  const isStill = setup.motion === 'reduced'
  const [main, hot] = s.id === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]
  const rim = `paint-order="stroke" stroke="${c.ground}" stroke-width="3.5" stroke-linejoin="round"`

  let body = setup.background === 'transparent' ? '' : `<rect width="${W}" height="${H}" rx="12" fill="${c.ground}"/>`
  for (const [rx, ry] of [[86, 80], [132, 122], [RX, RY]]) {
    body += `<ellipse cx="${CX}" cy="${CY}" rx="${rx}" ry="${ry}" fill="none" stroke="${c.line}" stroke-width=".7" opacity=".4" stroke-dasharray="2 5"/>`
  }

  let under = ''
  let pulses = ''
  let over = ''

  if (sats.length === 0) {
    over += `<text x="${CX}" y="${CY + 84}" text-anchor="middle" ${FONT} font-size="11" fill="${c.dim}">${escapeXml(setup.t.noSubtargets)}</text>`
  } else {
    sats.forEach((sat, k) => {
      const a = (k * 2 * Math.PI) / sats.length
      const p = { x: CX + RX * Math.sin(a), y: CY - RY * Math.cos(a) }
      const p1 = edge(core, p, CENTER_R + 4)
      const p2 = edge(p, core, SAT_NODE)
      const worn = Math.min(1, Math.log2(1 + sat.count) / 6)
      const isRun = sat.runningCount > 0
      const isErr = sat.errorCount > 0 && now - sat.lastAt < ALARM_MS
      const isHot = isRun || now - sat.lastAt < GLOW_MS
      const color = isErr ? c.red : main

      under += `<line x1="${n1(p1.x)}" y1="${n1(p1.y)}" x2="${n1(p2.x)}" y2="${n1(p2.y)}" stroke="${c.spoke}" stroke-width="${n1(1 + 2.2 * worn)}" stroke-linecap="round"/>`
      if (worn > 0 || isHot) {
        under += `<line x1="${n1(p1.x)}" y1="${n1(p1.y)}" x2="${n1(p2.x)}" y2="${n1(p2.y)}" stroke="${color}" stroke-width="${n1(1 + 2.2 * worn)}" stroke-linecap="round" opacity="${isHot ? '.75' : n1(worn * 0.55)}"/>`
      }

      if (isRun && !isStill) {
        const beat = `begin="${clock(-((now - sat.firstAt) % 1400))}" dur="1.4s" repeatCount="indefinite"`
        under +=
          `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${SAT_NODE}" fill="none" stroke="${color}" stroke-width="1.3">` +
          `<animate attributeName="r" values="${SAT_NODE};${SAT_NODE + 14}" ${beat}/>` +
          `<animate attributeName="opacity" values=".9;0" ${beat}/></circle>`
      }

      if (!isStill) {
        const recentHits = recent.filter(e => e.target?.id === sat.id && now - e.startedAt < PULSE_MS + RIPPLE_MS).slice(-3)
        for (const e of recentHits) {
          pulses += pulse(p1, p2, e.status === 'err' ? c.red : hot, now - e.startedAt, 3.6) + ripple(p, SAT_NODE, hot, now - e.startedAt)
        }
      }

      const iconPath = TARGET_ICONS[sat.kind] ?? TARGET_ICONS.program
      over +=
        `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${SAT_NODE}" fill="${c.raised}" stroke="${isErr ? c.red : isRun ? main : isHot ? hot : c.line}" stroke-width="${isRun || isErr ? 1.4 : 1.1}"/>` +
        `<path transform="translate(${n1(p.x)} ${n1(p.y)}) scale(1.2)" d="${iconPath}" fill="none" stroke="${isErr ? c.red : isHot ? hot : c.ash}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<text x="${n1(p.x)}" y="${n1(p.y + SAT_NODE + 14)}" text-anchor="middle" ${FONT} font-size="11" ${rim} fill="${isHot ? c.bone : c.ash}">${escapeXml(sat.label)}</text>` +
        `<text x="${n1(p.x)}" y="${n1(p.y + SAT_NODE + 26)}" text-anchor="middle" ${FONT} font-size="9.5" ${rim} fill="${c.dim}">${sat.count}</text>`

      if (sat.errorCount > 0) {
        const corner = SAT_NODE * 0.74
        over +=
          `<circle cx="${n1(p.x - corner)}" cy="${n1(p.y - corner)}" r="7" fill="${c.red}"/>` +
          `<text x="${n1(p.x - corner)}" y="${n1(p.y - corner + 3)}" text-anchor="middle" ${FONT} font-size="8.5" font-weight="700" fill="${c.ground}">${sat.errorCount > 99 ? '99+' : sat.errorCount}</text>`
      }
    })
  }

  const anyRunning = sats.some(sat => sat.runningCount > 0)
  const count = board.counts[s.id] ?? 0
  over +=
    `<g data-drill-back="1" style="cursor:pointer">` +
    `<circle cx="${CX}" cy="${CY}" r="${CENTER_R}" fill="${c.raised}" stroke="${anyRunning ? main : c.line}" stroke-width="1.4"/>` +
    `<path transform="translate(${CX} ${CY - 12})" d="${s.icon}" fill="none" stroke="${anyRunning ? hot : main}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<text x="${CX}" y="${CY + 10}" text-anchor="middle" ${FONT} font-size="12" font-weight="600" fill="${c.bone}">${escapeXml(setup.t.stations[s.id])}</text>` +
    `<text x="${CX}" y="${CY + 24}" text-anchor="middle" ${FONT} font-size="9.5" fill="${c.dim}">${count} · ←</text>` +
    `</g>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}">${setup.theme === 'auto' ? lightRules(setup.colors) : ''}${body}${under}${pulses}${over}</svg>`
}

export function drawMap(board, now, setup, focusStation) {
  const c = { ...(setup.theme === 'light' ? LIGHT : DARK), ...setup.colors }
  if (focusStation && STATIONS.some(s => s.id === focusStation)) {
    return drawDrillDown(board, now, setup, focusStation, c)
  }

  const hasSatellites = setup.detailRing !== false && Object.keys(board.satellites ?? {}).length > 0
  const g = hasSatellites
    ? { W: 660, H: 620, CX: 330, CY: 310, RX: 164, RY: 152, RX2: 254, RY2: 238 }
    : { W: 460, H: 430, CX: 230, CY: 212, RX: 176, RY: 164, RX2: 0, RY2: 0 }

  const shift = setup.layout === 'you-bottom' ? STATIONS.length / 2 : 0
  const core = { x: g.CX, y: g.CY }
  const recent = shownOf(board.entries)
  const isStill = setup.motion === 'reduced'
  const flights = isStill ? [] : recent.filter(e => now - e.startedAt < PULSE_MS + RIPPLE_MS).slice(-14)
  const returns = isStill ? [] : recent.filter(e => e.endedAt !== undefined && e.from !== 'inbound' && now - e.endedAt < PULSE_MS + RIPPLE_MS).slice(-14)
  const beams = recent.filter(e => now - e.startedAt < GLOW_MS / 2).slice(-10)
  const anyRunning = recent.some(e => e.status === 'run')
  const agentsAt = place(indexOf('agents'), shift, g)
  const isBad = e => e.status === 'block' || e.status === 'err'
  const tone = e => (e.station === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot])

  let body = setup.background === 'transparent' ? '' : `<rect width="${g.W}" height="${g.H}" rx="12" fill="${c.ground}"/>`

  for (const [rx, ry] of [[66, 62], [104, 97], [142, 132]]) {
    body += `<ellipse cx="${g.CX}" cy="${g.CY}" rx="${rx}" ry="${ry}" fill="none" stroke="${c.line}" stroke-width=".7" opacity=".45" stroke-dasharray="2 5"/>`
  }

  STATIONS.forEach((s, i) => {
    const p = place(i, shift, g)
    const a = edge(core, p, HUB)
    const b = edge(p, core, NODE)
    const worn = Math.min(1, Math.log2(1 + (board.counts[s.id] ?? 0)) / 7)
    const line = `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" stroke-width="${n1(1 + 2.6 * worn)}" stroke-linecap="round"`
    body += `${line} stroke="${c.spoke}"/>`
    if (worn > 0) body += `${line} stroke="${s.id === 'memory' ? c.mem : c.accent}" opacity="${n1(worn * 0.55)}"/>`
  })

  if (hasSatellites) {
    body += drawSatellitesRing(board, recent, now, c, isStill, shift, g)
  }

  const scene = { entries: recent, board, now, c, names: setup.t.stations, isStill, shift, spent: setup.contextCost ? board.spent : undefined, g }
  const drawn = STATIONS.map((s, i) => station(s, i, scene))
  body += drawn.map(d => d.under).join('')
  body += trail(board.entries.slice(-SHOWN), now, c, isStill, shift, g)

  const ends = e => {
    const p = place(indexOf(e.station), shift, g)
    const start = e.from === 'agents' ? agentsAt : core
    return [edge(start, p, e.from === 'agents' ? NODE : HUB), edge(p, start, NODE)]
  }
  const lane = (list, e) => {
    const peers = list.filter(x => x.station === e.station && x.from === e.from)
    return (peers.indexOf(e) - (peers.length - 1) / 2) * 5
  }

  for (const e of beams) {
    const [a, b] = ends(e)
    body += beam(a, b, isBad(e) ? c.red : tone(e)[0], now - e.startedAt, e.from === 'inbound')
  }
  for (const e of flights) {
    const [a, b] = aside(...ends(e), lane(flights, e))
    const age = now - e.startedAt
    const color = e.status === 'block' ? c.red : tone(e)[1]
    if (e.from === 'inbound') {
      body += pulse(b, a, color, age, 3.8, true) + ripple(core, HUB - 2, color, age)
    } else {
      body += pulse(a, b, color, age, 3.8) + ripple(place(indexOf(e.station), shift, g), NODE, color, age)
    }
  }
  for (const e of returns) {
    const [a, b] = aside(...ends(e), lane(returns, e))
    body += pulse(b, a, e.status === 'ok' ? c.ash : c.red, now - e.endedAt, 2.6)
  }

  body += drawn.map(d => d.over).join('')

  const crew = (board.agents ?? []).slice(0, 6)
  crew.forEach((_, k) => {
    const lap = 7000
    const spin = `${n1(agentsAt.x)} ${n1(agentsAt.y)}`
    if (isStill) {
      body += `<g transform="rotate(${n1((360 * k) / crew.length)} ${spin})"><circle cx="${n1(agentsAt.x)}" cy="${n1(agentsAt.y - NODE - 6)}" r="3" fill="${c.hot}"/></g>`
      return
    }
    body +=
      `<g><animateTransform attributeName="transform" type="rotate" from="0 ${spin}" to="360 ${spin}" begin="${clock(-((now + (k * lap) / crew.length) % lap))}" dur="${clock(lap)}" repeatCount="indefinite"/>` +
      `<circle cx="${n1(agentsAt.x)}" cy="${n1(agentsAt.y - NODE - 6)}" r="3" fill="${c.hot}"/></g>`
  })

  const coreSize = Math.min(17, 62 / (0.75 * setup.core.length))
  const period = anyRunning ? 1600 : 4800
  const breath = `begin="${clock(-(now % period))}" dur="${clock(period)}" repeatCount="indefinite"`
  body +=
    (isStill
      ? `<circle cx="${g.CX}" cy="${g.CY}" r="${CORE + 8}" fill="${c.accent}" opacity="${anyRunning ? '.16' : '.08'}"/>`
      : `<circle cx="${g.CX}" cy="${g.CY}" r="${CORE + 6}" fill="${c.accent}" opacity=".08">` +
        `<animate attributeName="r" values="${CORE + 3};${CORE + 13};${CORE + 3}" ${breath}/>` +
        `<animate attributeName="opacity" values=".05;${anyRunning ? '.24' : '.12'};.05" ${breath}/></circle>`) +
    `<circle cx="${g.CX}" cy="${g.CY}" r="${CORE}" fill="${c.raised}" stroke="${anyRunning ? c.accent : c.line}" stroke-width="1.3"/>`

  if (board.context !== undefined) {
    const full = Math.max(0, Math.min(100, Math.round(board.context)))
    const ring = `cx="${g.CX}" cy="${g.CY}" r="${CORE + 5}" fill="none" stroke-width="2.2"`
    body +=
      `<circle ${ring} stroke="${c.line}" opacity=".7"/>` +
      `<circle ${ring} stroke="${full >= 90 ? c.red : full >= 70 ? c.accent : c.ash}" pathLength="100" stroke-dasharray="${full} 100" transform="rotate(-90 ${g.CX} ${g.CY})"/>` +
      `<text x="${g.CX}" y="${g.CY - 19}" text-anchor="middle" ${FONT} font-size="8" fill="${c.dim}">${full}%</text>`
  }

  const switchAge = board.switchedAt === undefined ? Infinity : now - board.switchedAt
  const isSwitching = switchAge >= 0 && switchAge < SWITCH_MS
  body += `<text x="${g.CX}" y="${g.CY + (board.model === undefined ? 6 : 1)}" text-anchor="middle" ${FONT} font-size="${n1(coreSize)}" letter-spacing="${n1(coreSize * 0.147)}" fill="${c.bone}">${escapeXml(setup.core)}</text>`
  if (board.model !== undefined) {
    body += `<text x="${g.CX}" y="${g.CY + 17}" text-anchor="middle" ${FONT} font-size="9" fill="${isSwitching ? c.hot : c.ash}">${escapeXml(shortModel(board.model))}</text>`
  }

  if (isSwitching && !isStill) {
    const model = place(indexOf('model'), shift, g)
    const laps = Math.ceil((SWITCH_MS - switchAge) / 1600)
    for (const [p, r] of [[core, CORE], [model, NODE]]) {
      const ringing = `begin="${clock(-(switchAge % 1600))}" dur="1.6s" repeatCount="${laps}" fill="freeze"`
      body +=
        `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${r}" fill="none" stroke="${c.bone}" stroke-width="1.4" opacity="0">` +
        `<animate attributeName="r" values="${r};${r + 26}" ${ringing}/>` +
        `<animate attributeName="opacity" values=".7;0" ${ringing}/></circle>`
    }
  }

  const done = recent.filter(e => e.mark === 'done').pop()
  if (done !== undefined && now - done.startedAt < DONE_MS && !isStill) {
    const leaving = `begin="${clock(done.startedAt - now)}" dur="${clock(DONE_MS)}" fill="freeze"`
    body +=
      `<circle cx="${g.CX}" cy="${g.CY}" r="${CORE}" fill="none" stroke="${c.bone}" stroke-width="1.6" opacity="0">` +
      `<animate attributeName="r" values="${CORE};${CORE + 38}" ${leaving}/>` +
      `<animate attributeName="opacity" values=".6;0" ${leaving}/></circle>`
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.W} ${g.H}" width="${g.W * 2}" height="${g.H * 2}">${setup.theme === 'auto' ? lightRules(setup.colors) : ''}${body}</svg>`
}

function escapeXml(text) {
  return String(text).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
}
