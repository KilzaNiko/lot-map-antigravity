(() => {
  const $ = id => document.getElementById(id)
  const LONG_LABEL = 28

  const rawSearch =
    (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__) ||
    location.search
  const params = new URLSearchParams(rawSearch)
  const currentConv = () => window.sidecar?.conversationId || params.get('conversationId') || ''

  const state = {
    etag: '',
    renderedEtag: '',
    scope: 'auto',
    focusAgentId: '',
    focusStation: '',
    mapHidden: false,
    openRowId: '',
    settingsOpen: false,
    settings: null,
    theme: 'dark',
    zoom: 100,
    pollTimer: null,
    polling: false,
    pollRevision: 0,
    lastData: null,
  }

  function applyZoom(val) {
    const num = Number(val)
    const z = Number.isFinite(num) ? Math.max(50, Math.min(200, Math.round(num))) : 100
    state.zoom = z
    const appEl = $('app')
    if (appEl) appEl.style.zoom = `${z}%`
    const slider = $('opt-zoom')
    if (slider) slider.value = String(z)
    const label = $('opt-zoom-val')
    if (label) label.textContent = `${z}%`
    try {
      localStorage.setItem('lot-map:zoom', String(z))
    } catch {}
    return z
  }

  try {
    const cachedZoom = localStorage.getItem('lot-map:zoom')
    if (cachedZoom) applyZoom(cachedZoom)
  } catch {}

  function syncTheme() {
    const probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #0e1116)'
    document.documentElement.appendChild(probe)
    const c = getComputedStyle(probe).color
    probe.remove()
    const nums = (c.match(/[\d.]+/g) || []).map(Number)
    if (nums.length >= 3) {
      const scale = c.startsWith('color(') ? 1 : 255
      const [r, g, b] = nums.slice(0, 3).map(v => v / scale)
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      state.theme = lum < 0.5 ? 'dark' : 'light'
      document.documentElement.dataset.theme = state.theme
    }
  }
  syncTheme()
  new MutationObserver(() => {
    const prev = state.theme
    syncTheme()
    if (state.theme !== prev) {
      refreshBoard()
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })

  async function apiGet(path) {
    const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch
    const res = await f(path, { method: 'GET' })
    if (!res.ok) throw new Error(`${path}: ${res.status}`)
    return res.json()
  }

  async function apiPost(path, body) {
    const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch
    const res = await f(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${path}: ${res.status}`)
    return res.json()
  }

  function formatMs(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '—'
    const tenths = Math.round(ms / 100)
    const secs = Math.round(ms / 1000)
    if (Math.round(ms) < 1000) return `${Math.max(1, Math.round(ms))} ms`
    if (tenths < 600) return `${(tenths / 10).toFixed(1)} s`
    if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`
    const mins = Math.round(secs / 60)
    return `${Math.floor(mins / 60)}h ${mins % 60}m`
  }

  function formatTokens(tokens) {
    const n = Math.max(0, Math.round(tokens))
    if (n < 1000) return String(n)
    const k = Math.round(n / 1000)
    return k < 1000 ? `${k}k` : `${Math.round(n / 1_000_000)}M`
  }

  function modeLabel(data) {
    const s = data.strings || {}
    if (data.mode === 'swarm') return s.swarm || 'Swarm'
    if (data.mode === 'orchestrator') return s.orchestrator || 'Orchestrator'
    if (data.mode === 'subagents') return s.subagentsMode || 'Subagents'
    return s.singleMode || 'Single'
  }

  function renderScopeButtons(strings) {
    const map = {
      auto: strings?.scopeAuto || 'Auto',
      single: strings?.scopeSingle || 'Single',
      orchestrator: strings?.scopeOrchestrator || 'Orchestrator',
    }
    for (const scope of ['auto', 'single', 'orchestrator']) {
      const btn = $(`scope-${scope}`)
      if (!btn) continue
      btn.textContent = map[scope]
      btn.classList.toggle('active', state.scope === scope)
    }
  }

  function renderViewSettings(strings) {
    if (strings?.views) {
      $('view-setting-label').textContent = strings.views.label
      for (const option of $('opt-viewMode').options) {
        option.textContent = strings.views.modes[option.value]
      }
    }
    const classic = !state.settings?.viewMode || state.settings.viewMode === 'radial'
    $('toggle-detail').classList.toggle('hidden', !classic)
    $('opt-detailRing').closest('.check').classList.toggle('hidden', !classic)
    if (strings?.settings) {
      $('toggle-settings').title = strings.settings
      $('toggle-settings').setAttribute('aria-label', strings.settings)
    }
  }

  function hasRunningActivity(data) {
    return data?.board?.entries.some(e => e.status === 'run') ||
      data?.agents?.some(a => a.status === 'working' && (!data.focusedAgentId || a.id === data.focusedAgentId))
  }

  function renderRoster(data) {
    const roster = $('roster')
    const agents = Array.isArray(data.agents) ? data.agents : []
    const showRoster = agents.length > 1 || data.mode === 'orchestrator' || state.scope === 'orchestrator'
    roster.classList.toggle('hidden', !showRoster)
    if (!showRoster) {
      roster.innerHTML = ''
      return
    }
    const focused = roster.contains(document.activeElement) ? document.activeElement.dataset.agent : undefined
    roster.replaceChildren()

    const allBtn = document.createElement('button')
    allBtn.type = 'button'
    allBtn.className = `agent-chip${state.focusAgentId === '' ? ' active' : ''}`
    allBtn.dataset.agent = ''
    allBtn.setAttribute('aria-pressed', String(state.focusAgentId === ''))
    allBtn.textContent = `${data.strings?.allAgents || 'All'} (${agents.length})`
    allBtn.addEventListener('click', () => {
      state.focusAgentId = ''
      refreshBoard()
    })
    roster.appendChild(allBtn)

    for (const a of agents) {
      const item = document.createElement('div')
      item.className = 'agent-item'
      item.setAttribute('role', 'listitem')
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = `agent-chip${state.focusAgentId === a.id ? ' active' : ''}`
      chip.dataset.agent = a.id
      chip.setAttribute('aria-pressed', String(state.focusAgentId === a.id))
      item.appendChild(chip)

      const dot = document.createElement('span')
      dot.className = `agent-dot ${a.status || 'waiting'}`
      chip.appendChild(dot)

      const nameSpan = document.createElement('span')
      nameSpan.className = 'agent-name'
      nameSpan.textContent = a.name || a.role || a.id.slice(0, 8)
      chip.appendChild(nameSpan)

      const meta = document.createElement('span')
      meta.className = 'agent-meta'
      const parts = []
      if (a.model) parts.push(a.model)
      if (a.steps > 0) parts.push(`${a.steps}s`)
      if (a.context !== undefined) parts.push(`${a.context}%`)
      meta.textContent = parts.join('·')
      if (meta.textContent) chip.appendChild(meta)

      if (data.view && a.status === 'working' && a.runningLabel) {
        const current = document.createElement('span')
        current.className = 'agent-current'
        const station = data.strings.stations[a.runningStation]
        current.textContent = station ? `${station} · ${a.runningLabel}` : a.runningLabel
        current.title = current.textContent
        chip.appendChild(current)
      }

      chip.addEventListener('click', () => {
        state.focusAgentId = state.focusAgentId === a.id ? '' : a.id
        refreshBoard()
      })

      if (window.sidecar?.ui?.toggleConversation) {
        const jump = document.createElement('button')
        jump.type = 'button'
        jump.className = 'agent-jump'
        jump.dataset.agent = `chat:${a.id}`
        jump.title = data.strings?.openChat || 'Open chat'
        jump.textContent = '↗'
        jump.addEventListener('click', ev => {
          ev.stopPropagation()
          window.sidecar.ui.toggleConversation(a.id)
        })
        item.appendChild(jump)
      }

      roster.appendChild(item)
    }
    if (focused !== undefined) {
      const replacement = [...roster.querySelectorAll('[data-agent]')].find(el => el.dataset.agent === focused)
      replacement?.focus({ preventScroll: true })
    }
  }

  function renderFeed(data) {
    const feed = $('feed')
    const size = state.settings?.textSize || 'footnote'
    feed.setAttribute('data-size', size)
    feed.innerHTML = ''
    const rows = Array.isArray(data.rows) ? data.rows : []
    if (rows.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'row ok'
      empty.textContent = data.strings?.nothingYet || 'Nothing yet.'
      feed.appendChild(empty)
      return
    }
    const stations = data.strings?.stations || {}
    const colWidth = Math.max(8, ...Object.values(stations).map(s => String(s).length))
    const showAgentPrefix = (data.agents?.length || 0) > 1 && state.settings?.subagentNames !== false

    for (const r of rows) {
      const e = r.entry
      const isSwitch = e.mark === 'switch'
      const mark = isSwitch ? '◆' : e.status === 'run' ? '●' : e.status === 'ok' ? '·' : '✕'
      const stName = (stations[e.station] || e.station).padEnd(colWidth)
      const agent = showAgentPrefix && e.agentLabel && e.from === 'agents' ? e.agentLabel : ''
      const label = !agent ? e.label : data.view ? `${e.label} · ${agent}` : `[${agent}] ${e.label}`
      const text = `${mark} ${stName} ${label}${r.times > 1 ? `  +${r.times - 1}` : ''}`
      const isLong = e.label.length > LONG_LABEL || text.length > 52
      const isOpen = isLong && state.openRowId === e.id

      const rowEl = document.createElement('div')
      rowEl.className = `row ${isSwitch ? 'switch' : e.status}${isOpen ? ' open' : ''}`
      rowEl.setAttribute('role', 'listitem')

      const mainEl = document.createElement('span')
      mainEl.className = 'row-main'
      mainEl.textContent = text
      rowEl.appendChild(mainEl)

      if (isLong) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'row-toggle'
        btn.textContent = isOpen ? '▾' : '▸'
        btn.addEventListener('click', () => {
          state.openRowId = state.openRowId === e.id ? '' : e.id
          if (state.lastData) renderFeed(state.lastData)
        })
        rowEl.appendChild(btn)
      }

      const timeEl = document.createElement('span')
      timeEl.className = 'row-time'
      const took = e.endedAt === undefined ? (data.strings?.running || 'running') : formatMs(r.tookMs)
      const cost = state.settings?.contextCost && r.tokens !== undefined
        ? ` ${r.isShared ? '~' : ''}+${formatTokens(r.tokens)}`
        : ''
      timeEl.textContent = `${took}${cost}`
      rowEl.appendChild(timeEl)

      feed.appendChild(rowEl)
    }
  }

  function renderBoard(data) {
    state.lastData = data
    renderViewSettings(data.strings)
    if (data.empty) {
      $('empty-state').classList.remove('hidden')
      $('map-wrap').classList.add('hidden')
      $('drill-bar').classList.add('hidden')
      $('activity-strip').classList.add('hidden')
      $('feed').classList.add('hidden')
      $('live-dot').classList.remove('active')
      renderScopeButtons(data.strings)
      return
    }

    $('empty-state').classList.add('hidden')
    const activityStrip = $('activity-strip')
    const stripAnchor = data.view ? $('drill-bar') : $('feed')
    if (activityStrip.nextElementSibling !== stripAnchor) stripAnchor.before(activityStrip)
    activityStrip.classList.remove('hidden')
    $('feed').classList.remove('hidden')

    const drillBar = $('drill-bar')
    if (data.focusedStation && !state.mapHidden) {
      drillBar?.classList.remove('hidden')
      const backBtn = $('drill-back')
      if (backBtn) backBtn.textContent = `← ${data.strings?.backToMap || 'Back to map'}`
      const stEl = $('drill-station')
      if (stEl) stEl.textContent = data.strings?.stations?.[data.focusedStation] || data.focusedStation
    } else {
      drillBar?.classList.add('hidden')
    }

    const detailBtn = $('toggle-detail')
    if (detailBtn) {
      const detailOn = state.settings?.detailRing !== false
      detailBtn.classList.toggle('active', detailOn)
      detailBtn.title = data.strings?.detailRing || '2nd level'
    }

    renderScopeButtons(data.strings)
    $('mode-badge').textContent = modeLabel(data)
    const swarmEl = $('swarm-title')
    if (data.swarmTitle) {
      swarmEl.textContent = data.swarmTitle
      swarmEl.classList.remove('hidden')
    } else {
      swarmEl.classList.add('hidden')
    }

    $('live-dot').classList.toggle('active', Boolean(hasRunningActivity(data)))

    const mapWrap = $('map-wrap')
    mapWrap.classList.toggle('hidden', state.mapHidden)
    if (!state.mapHidden && state.renderedEtag !== data.etag) {
      if (data.view) window.LotMapViews.render(mapWrap, data, state.settings?.subagentNames !== false)
      else mapWrap.innerHTML = data.svg
      state.renderedEtag = data.etag
    }

    const nowWhat = $('now-what')
    nowWhat.textContent = data.nowParts?.what || data.strings?.idle || 'Nothing is running.'
    nowWhat.title = nowWhat.textContent
    $('now-meter').textContent = state.mapHidden || (data.view?.mode === 'branch' && data.focusedStation)
      ? (data.nowParts?.meter || '') : ''

    renderRoster(data)
    renderFeed(data)
  }

  function populateSettingsForm(settings) {
    state.settings = settings
    state.scope = settings.scope || 'auto'
    if (settings.zoom !== undefined) applyZoom(settings.zoom)
    for (const key of ['viewMode', 'language', 'coreName', 'theme', 'layout', 'motion', 'logRows', 'textSize', 'background']) {
      const el = $(`opt-${key}`)
      if (el && settings[key] !== undefined) el.value = String(settings[key])
    }
    for (const key of ['detailRing', 'contextCost', 'subagentNames', 'hookRecords']) {
      const el = $(`opt-${key}`)
      if (el) el.checked = Boolean(settings[key])
    }
    const detailBtn = $('toggle-detail')
    if (detailBtn) detailBtn.classList.toggle('active', settings.detailRing !== false)
    renderViewSettings()
    for (const key of ['memoryServers', 'memoryPaths', 'serverStations', 'commandStations', 'colors']) {
      const el = $(`opt-${key}`)
      if (el) el.value = Array.isArray(settings[key]) ? settings[key].join(', ') : String(settings[key] || '')
    }
  }

  let settingsQueue = Promise.resolve()
  function saveSettingsPatch(patch) {
    settingsQueue = settingsQueue.then(async () => {
      try {
        const res = await apiPost('/api/settings', patch)
        if (res?.settings) {
          populateSettingsForm(res.settings)
          refreshBoard()
        }
      } catch {
        if (state.settings) populateSettingsForm(state.settings)
      }
    })
  }

  function focusStation(station) {
    state.focusStation = station
    refreshBoard()
  }

  function wireControls() {
    for (const scope of ['auto', 'single', 'orchestrator']) {
      $(`scope-${scope}`).addEventListener('click', () => {
        state.focusAgentId = ''
        saveSettingsPatch({ scope })
      })
    }

    $('toggle-map').addEventListener('click', () => {
      state.mapHidden = !state.mapHidden
      $('toggle-map').classList.toggle('active', state.mapHidden)
      if (state.lastData) renderBoard(state.lastData)
    })

    $('toggle-settings').addEventListener('click', () => {
      state.settingsOpen = !state.settingsOpen
      $('settings-panel').classList.toggle('hidden', !state.settingsOpen)
      $('toggle-settings').classList.toggle('active', state.settingsOpen)
      $('toggle-settings').setAttribute('aria-expanded', String(state.settingsOpen))
    })

    for (const key of ['viewMode', 'language', 'theme', 'layout', 'motion', 'logRows', 'textSize', 'background']) {
      $(`opt-${key}`).addEventListener('change', ev => saveSettingsPatch({ [key]: ev.target.value }))
    }
    $('opt-coreName').addEventListener('change', ev => saveSettingsPatch({ coreName: ev.target.value }))

    for (const key of ['detailRing', 'contextCost', 'subagentNames', 'hookRecords']) {
      $(`opt-${key}`).addEventListener('change', ev => saveSettingsPatch({ [key]: ev.target.checked }))
    }

    $('toggle-detail')?.addEventListener('click', () => {
      const nextVal = !(state.settings?.detailRing !== false)
      saveSettingsPatch({ detailRing: nextVal })
    })

    $('drill-back')?.addEventListener('click', () => focusStation(''))

    $('map-wrap')?.addEventListener('click', ev => {
      if (ev.target.closest('[data-drill-back]')) return focusStation('')
      const station = ev.target.closest('[data-station]')?.dataset.station
      if (station) focusStation(state.focusStation === station ? '' : station)
    })
    $('map-wrap')?.addEventListener('keydown', ev => {
      if (!ev.target.matches('g[role="button"][data-station]') || !['Enter', ' '].includes(ev.key)) return
      ev.preventDefault()
      const station = ev.target.dataset.station
      focusStation(state.focusStation === station ? '' : station)
    })

    for (const key of ['memoryServers', 'memoryPaths', 'serverStations', 'commandStations', 'colors']) {
      $(`opt-${key}`).addEventListener('change', ev => {
        const list = ev.target.value.split(',').map(s => s.trim()).filter(Boolean)
        saveSettingsPatch({ [key]: list })
      })
    }

    const zoomSlider = $('opt-zoom')
    if (zoomSlider) {
      zoomSlider.addEventListener('input', ev => applyZoom(ev.target.value))
      zoomSlider.addEventListener('change', ev => saveSettingsPatch({ zoom: applyZoom(ev.target.value) }))
    }
    $('zoom-dec')?.addEventListener('click', () => saveSettingsPatch({ zoom: applyZoom(state.zoom - 10) }))
    $('zoom-inc')?.addEventListener('click', () => saveSettingsPatch({ zoom: applyZoom(state.zoom + 10) }))
    $('zoom-reset')?.addEventListener('click', () => saveSettingsPatch({ zoom: applyZoom(100) }))
  }

  async function poll() {
    if (state.polling) return
    state.polling = true
    const revision = state.pollRevision
    const conv = currentConv()
    const qs = new URLSearchParams()
    if (conv) qs.set('conversationId', conv)
    if (state.scope) qs.set('scope', state.scope)
    if (state.focusAgentId) qs.set('agent', state.focusAgentId)
    if (state.focusStation) qs.set('station', state.focusStation)
    if (state.etag) qs.set('etag', state.etag)
    qs.set('theme', state.theme)

    let nextMs = 10
    try {
      const data = await apiGet(`/api/board?${qs.toString()}`)
      if (revision !== state.pollRevision || conv !== currentConv()) return
      if (!data.unchanged) {
        renderBoard(data)
        state.etag = data.etag || ''
      }
      nextMs = document.hidden ? 15000 : hasRunningActivity(state.lastData) ? 1000 : 2500
    } catch {
      nextMs = 3500
    } finally {
      state.polling = false
      schedulePoll(revision === state.pollRevision ? nextMs : 10)
    }
  }

  function refreshBoard() {
    state.pollRevision++
    state.etag = ''
    schedulePoll(10)
  }

  function schedulePoll(ms) {
    if (state.pollTimer) clearTimeout(state.pollTimer)
    state.pollTimer = setTimeout(poll, ms)
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedulePoll(50)
  })

  wireControls()
  apiGet('/api/settings')
    .then(res => {
      if (res?.settings) populateSettingsForm(res.settings)
    })
    .catch(() => {})
    .finally(() => schedulePoll(10))
})()
