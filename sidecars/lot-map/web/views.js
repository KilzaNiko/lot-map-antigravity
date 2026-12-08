(() => {
  const svgNS = 'http://www.w3.org/2000/svg'
  const recentMs = 3200

  function node(tag, className, text) {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    return element
  }

  function icon(path) {
    const svg = document.createElementNS(svgNS, 'svg')
    svg.setAttribute('viewBox', '-10 -10 20 20')
    svg.setAttribute('class', 'view-icon')
    svg.setAttribute('aria-hidden', 'true')
    const line = document.createElementNS(svgNS, 'path')
    line.setAttribute('d', path)
    svg.append(line)
    return svg
  }

  function stationActivity(entries) {
    const last = new Map()
    const running = new Map()
    for (const entry of entries) {
      const previous = last.get(entry.station)
      if (!previous || (entry.endedAt ?? entry.startedAt) >= (previous.endedAt ?? previous.startedAt)) {
        last.set(entry.station, entry)
      }
      if (entry.status === 'run') {
        const group = running.get(entry.station) ?? { count: 0 }
        group.count++
        group.entry = entry
        running.set(entry.station, group)
      }
    }
    return { last, running }
  }

  function markActivity(element, item, now) {
    if (item.runningCount) element.dataset.activity = 'running'
    else if (item.lastAt && now - item.lastAt < recentMs) element.dataset.activity = 'recent'
    return element
  }

  function indicators(item, strings) {
    const list = node('span', 'view-indicators')
    for (const [count, label, tone] of [
      [item.runningCount, strings.running, 'busy'],
      [item.errorCount, strings.views.errors, 'fault'],
    ]) {
      if (!count) continue
      const flag = node('span', `view-flag ${tone}`, `${tone === 'busy' ? '●' : '!'} ${count}`)
      flag.title = `${label} · ${count}`
      flag.setAttribute('aria-label', flag.title)
      list.append(flag)
    }
    return list
  }

  function identity(item, path) {
    const label = node('span', 'view-name', item.label)
    label.title = item.label
    const name = node('span', 'view-identity')
    name.append(icon(path), label)
    return name
  }

  function stationButton(item, selected, disclosure) {
    const button = node('button', 'view-station-button')
    button.type = 'button'
    button.dataset.station = item.id
    button.setAttribute(disclosure ? 'aria-expanded' : 'aria-pressed', String(selected))
    return button
  }

  function svgMap(data) {
    const radial = node('div', 'view-radial')
    radial.innerHTML = data.svg || ''
    for (const station of radial.querySelectorAll('.lm-station')) {
      const selected = station.dataset.station === data.focusedStation
      station.setAttribute('role', 'button')
      station.setAttribute('tabindex', '0')
      station.setAttribute('aria-label', data.strings.stations[station.dataset.station])
      station.setAttribute('aria-pressed', String(selected))
    }
    return radial
  }

  function summary(data) {
    const head = node('div', 'view-summary')
    const figures = [data.view.model, data.board.context === undefined ? '' : `${Math.round(data.board.context)}%`]
    head.append(node('span', 'view-core', data.view.core))
    const meta = figures.filter(Boolean).join(' · ')
    if (meta) head.append(node('span', 'view-meta', meta))
    return head
  }

  function targetList(items, data, className, now) {
    const list = node('ul', `view-targets ${className}`)
    for (const target of items) {
      const row = markActivity(node('li', 'view-target'), target, now)
      row.append(
        identity(target, data.view.targetIcons[target.kind] ?? data.view.targetIcons.program),
        indicators(target, data.strings),
        node('span', 'view-count', target.count),
      )
      list.append(row)
    }
    return list
  }

  function stationDetails(selected, targets, data, now) {
    const panel = node('section', 'view-detail')
    if (!selected) {
      panel.append(node('p', 'view-hint', data.strings.views.selectCategory))
      return panel
    }
    const head = node('div', 'view-detail-head')
    head.append(identity(selected, selected.icon), indicators(selected, data.strings), node('span', 'view-count', selected.count))
    panel.append(head)
    if (targets.length) panel.append(targetList(targets, data, '', now))
    else panel.append(node('p', 'view-hint', data.strings.noSubtargets))
    return panel
  }

  function branchMap(items, selected, targets, data, now) {
    const branch = node('div', 'view-branch')
    if (!selected) {
      const head = summary(data)
      head.classList.add('view-branch-root')
      const grid = stationGrid(items, selected, data, now)
      grid.classList.add('view-branch-stations')
      branch.append(head, grid)
      return branch
    }
    const parent = markActivity(node('div', 'view-branch-root'), selected, now)
    parent.append(identity(selected, selected.icon), indicators(selected, data.strings), node('span', 'view-count', selected.count))
    branch.append(parent)
    if (!targets.length) {
      branch.append(node('p', 'view-hint', data.strings.noSubtargets))
      return branch
    }
    const prominent = targets.slice(0, 3)
    const forks = targetList(prominent, data, 'view-forks', now)
    forks.style.setProperty('--fork-columns', prominent.length)
    forks.style.setProperty('--fork-inset', `${50 / prominent.length}%`)
    branch.append(forks)
    if (targets.length > prominent.length) {
      branch.append(targetList(targets.slice(prominent.length), data, 'view-branch-more', now))
    }
    return branch
  }

  function stationGrid(items, selected, data, now) {
    const grid = node('div', 'view-grid')
    for (const item of items) {
      const button = markActivity(stationButton(item, item === selected), item, now)
      button.append(identity(item, item.icon), indicators(item, data.strings), node('span', 'view-count', item.count))
      if (item.entry) {
        const label = data.showAgentNames && item.entry.from === 'agents' && item.entry.agentLabel
          ? `${item.entry.label} · ${item.entry.agentLabel}`
          : item.entry.label
        const latest = node('span', 'view-last-event', label)
        latest.title = label
        button.append(latest)
      }
      grid.append(button)
    }
    return grid
  }

  function categoryGrid(items, selected, targets, data, now) {
    const content = node('div', 'view-grid-layout')
    const grid = stationGrid(items, selected, data, now)
    content.append(summary(data), grid, stationDetails(selected, targets, data, now))
    return content
  }

  function categoryTable(items, selected, targets, data, now) {
    const content = node('div', 'view-table-layout')
    const table = node('table', 'view-table')
    const headers = table.createTHead().insertRow()
    for (const label of [data.strings.views.category, data.strings.views.events]) {
      const cell = node('th', '', label)
      cell.scope = 'col'
      headers.append(cell)
    }
    const body = table.createTBody()
    for (const item of items) {
      const expanded = item === selected
      const row = markActivity(body.insertRow(), item, now)
      const button = stationButton(item, expanded, true)
      button.append(node('span', 'view-chevron'), identity(item, item.icon), indicators(item, data.strings))
      row.insertCell().append(button)
      row.insertCell().append(node('span', 'view-count', item.count))
      if (!expanded) continue
      if (!targets.length) {
        const cell = body.insertRow().insertCell()
        cell.colSpan = 2
        cell.append(node('p', 'view-hint', data.strings.noSubtargets))
      }
      for (const target of targets) {
        const child = markActivity(body.insertRow(), target, now)
        child.className = 'view-child-row'
        const label = node('div', 'view-child')
        label.append(identity(target, data.view.targetIcons[target.kind] ?? data.view.targetIcons.program), indicators(target, data.strings))
        child.insertCell().append(label)
        child.insertCell().append(node('span', 'view-count', target.count))
      }
    }
    content.append(summary(data), table)
    return content
  }

  function render(wrap, data, showAgentNames) {
    const { view, board } = data
    const { last, running } = stationActivity(board.entries)
    const items = view.stations.map(station => {
      const run = running.get(station.id)
      const latest = last.get(station.id)
      return {
        ...station,
        label: data.strings.stations[station.id],
        count: board.counts[station.id] ?? 0,
        errorCount: board.faults?.[station.id] ?? 0,
        runningCount: run?.count ?? 0,
        entry: run?.entry ?? latest,
        lastAt: latest?.endedAt ?? latest?.startedAt,
      }
    })
    const selected = items.find(item => item.id === data.focusedStation)
    const targets = board.satellites?.[selected?.id] ?? []
    const now = Date.now()
    const surface = node('section', 'view-surface')
    surface.setAttribute('aria-label', data.strings.views.modes[view.mode])
    surface.dataset.view = view.mode
    surface.dataset.background = view.background
    surface.dataset.motion = view.motion
    for (const [name, value] of Object.entries(view.palette)) {
      surface.style.setProperty(`--view-${name}`, value)
    }

    if (view.mode === 'radial-panel') {
      surface.append(svgMap(data), stationDetails(selected, targets, data, now))
    } else if (view.mode === 'branch') {
      surface.append(branchMap(items, selected, targets, { ...data, showAgentNames }, now))
    } else if (view.mode === 'grid') {
      surface.append(categoryGrid(items, selected, targets, { ...data, showAgentNames }, now))
    } else {
      surface.append(categoryTable(items, selected, targets, data, now))
    }

    // The live refresh replaces the markup, but keeps the keyboard on the same category.
    const focused = wrap.contains(document.activeElement) ? document.activeElement.dataset.station : undefined
    wrap.replaceChildren(surface)
    if (focused) {
      const replacement = [...surface.querySelectorAll('[data-station]')].find(el => el.dataset.station === focused)
      if (replacement) replacement.focus({ preventScroll: true })
      else document.getElementById('drill-back')?.focus({ preventScroll: true })
    }
  }

  window.LotMapViews = { render }
})()
