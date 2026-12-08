import assert from 'node:assert/strict'
import test from 'node:test'
import { performance } from 'node:perf_hooks'
import { classify } from '../sidecars/lot-map/engine/classify.mjs'
import { drawMap } from '../sidecars/lot-map/engine/draw.mjs'
import { setupFrom } from '../sidecars/lot-map/engine/setup.mjs'
import { LANGUAGES } from '../sidecars/lot-map/engine/text.mjs'

test('drawMap renders valid SVG across all languages, themes, layouts, and motion modes', () => {
  const now = 1_765_105_200_000
  const board = {
    entries: [
      { id: '1', station: 'you', label: 'new message', from: 'inbound', startedAt: now - 500, endedAt: now - 500, status: 'ok', target: { id: 'you:chat', label: 'message', kind: 'plan' } },
      { id: '2', station: 'files', label: 'src/main.ts', from: 'core', startedAt: now - 300, status: 'run', target: { id: 'dir:src', label: 'src/', kind: 'dir' } },
      { id: '3', station: 'web', label: 'api.example.com', from: 'agents', agentId: 'a1', startedAt: now - 200, endedAt: now - 50, status: 'err', target: { id: 'domain:api.example.com', label: 'api.example.com', kind: 'domain' } },
      { id: '4', station: 'shell', label: 'Boot VM', from: 'core', startedAt: now - 150, status: 'run', target: { id: 'vm:virtualbox:ubuntu', label: 'VBox: Ubuntu', kind: 'vm' } },
    ],
    counts: { you: 1, files: 1, web: 1, shell: 1 },
    satellites: {
      files: [{ id: 'dir:src', label: 'src/', kind: 'dir', station: 'files', count: 1, runningCount: 1, errorCount: 0, firstAt: now - 300, lastAt: now - 300 }],
      shell: [{ id: 'vm:virtualbox:ubuntu', label: 'VBox: Ubuntu', kind: 'vm', station: 'shell', count: 1, runningCount: 1, errorCount: 0, firstAt: now - 150, lastAt: now - 150 }],
    },
    faults: { web: 1 },
    agents: ['a1', 'a2'],
    model: 'gemini-4-neon-high',
    context: 92,
    switchedAt: now - 1000,
  }

  for (const language of LANGUAGES) {
    for (const theme of ['auto', 'dark', 'light']) {
      for (const layout of ['you-top', 'you-bottom']) {
        for (const motion of ['full', 'reduced']) {
          const setup = setupFrom({ language, theme, layout, motion, coreName: 'AGY <test>' })
          const svg = drawMap(board, now, setup)
          assert.ok(svg.startsWith('<svg '), `Invalid SVG for ${language}/${theme}`)
          assert.ok(svg.endsWith('</svg>'))
          assert.ok(svg.includes('92%'))
          assert.ok(svg.includes('AGY &lt;test&gt;'))
          assert.ok(svg.includes('VBox: Ubuntu'))
          assert.ok(svg.includes('data-station="shell"'))
        }
      }
    }
  }

  // Classic mode (detailRing: false) keeps 460x430 viewBox and omits satellites
  const classicSvg = drawMap(board, now, setupFrom({ detailRing: false }))
  assert.ok(classicSvg.includes('viewBox="0 0 460 430"'))
  assert.equal(classicSvg.includes('VBox: Ubuntu'), false)

  // Station drill-down renders focused sub-map with back trigger
  const drillSvg = drawMap(board, now, setupFrom({}), 'shell')
  assert.ok(drillSvg.includes('viewBox="0 0 540 500"'))
  assert.ok(drillSvg.includes('data-drill-back="1"'))
  assert.ok(drillSvg.includes('VBox: Ubuntu'))
})

test('Principle 3: classify and drawMap stay well within performance budgets', () => {
  const setup = setupFrom({})
  const now = 1_765_105_200_000
  const entries = Array.from({ length: 80 }, (_, i) => ({
    id: String(i),
    station: ['files', 'shell', 'web', 'agents', 'model'][i % 5],
    label: `item-${i}`,
    from: i % 3 === 0 ? 'agents' : 'core',
    startedAt: now - (80 - i) * 100,
    ...(i < 75 ? { endedAt: now - (80 - i) * 100 + 20, status: 'ok' } : { status: 'run' }),
  }))
  const board = { entries, counts: { files: 20, shell: 20, web: 20, agents: 10, model: 10 }, agents: ['a1', 'a2', 'a3'], model: 'gemini-4-neon-high', context: 42 }

  // Warmup
  classify('run_command', { CommandLine: 'git status' }, setup)
  drawMap(board, now, setup)

  const t0 = performance.now()
  for (let i = 0; i < 100; i++) classify('run_command', { CommandLine: 'git push origin main' }, setup)
  const classifyMs = (performance.now() - t0) / 100
  assert.ok(classifyMs < 2, `classify took ${classifyMs.toFixed(3)}ms`)

  const t1 = performance.now()
  for (let i = 0; i < 20; i++) drawMap(board, now, setup)
  const drawMs = (performance.now() - t1) / 20
  assert.ok(drawMs < 10, `drawMap took ${drawMs.toFixed(3)}ms`)
})
