// `contextCost` calculations and model context window sizes.

const SHARED_AT_MOST = 3

export function charged(b, calls, before, after) {
  if (before === undefined || after === undefined || calls.length === 0 || after <= before) return b
  const grown = after - before
  const own = b.entries.filter(e => calls.includes(e.id))
  if (own.length === 0) return b
  const share = own.length <= SHARED_AT_MOST ? grown / own.length : undefined
  const spent = { ...b.spent }
  const add = (station, tokens) => {
    spent[station] = Math.round((spent[station] ?? 0) + tokens)
  }
  if (share !== undefined) for (const e of own) add(e.station, share)
  else if (new Set(own.map(e => e.station)).size === 1 && own[0] !== undefined) add(own[0].station, grown)
  return {
    ...b,
    spent,
    entries:
      share === undefined
        ? b.entries
        : b.entries.map(e => (calls.includes(e.id) ? { ...e, tokens: Math.round(share), ...(own.length > 1 ? { shared: true } : {}) } : e)),
  }
}

export function stepCosts(isOn) {
  let waiting = []
  let lastTokens
  return {
    called(id) {
      if (isOn) waiting.push(id)
    },
    stepStarted() {
      const answered = waiting
      waiting = []
      return answered
    },
    stepEnded(answered, tokens) {
      if (!isOn) return undefined
      const cost = { calls: answered, before: lastTokens, after: tokens }
      lastTokens = tokens
      return cost
    },
    turnEnded() {
      waiting = []
    },
    compacted() {
      waiting = []
      lastTokens = undefined
    },
  }
}

/**
 * Context window size estimate for Antigravity-hosted models.
 * Scales upward automatically if observed tokens exceed the nominal base window.
 */
export function contextWindowFor(model, observedTokens = 0) {
  const m = String(model ?? '').toLowerCase()
  let base = 1_000_000
  if (m.includes('claude')) base = 200_000
  else if (m.includes('gpt-4o') || m.includes('o1') || m.includes('o3')) base = 128_000
  else if (m.includes('gemini')) base = 1_000_000
  if (observedTokens > base) {
    if (base === 200_000 && observedTokens <= 1_000_000) return 1_000_000
    if (observedTokens <= 2_000_000) return 2_000_000
    return Math.ceil(observedTokens / 1_000_000) * 1_000_000
  }
  return base
}
