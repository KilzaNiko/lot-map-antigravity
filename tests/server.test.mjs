import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startServer } from '../sidecars/lot-map/main.mjs'

test('sidecar HTTP server serves UI, board, ETag caching, settings auth, and blocks path traversal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lotmap-srv-'))
  const dataDir = join(root, 'data')
  const appData = join(root, 'antigravity')
  const convId = '55555555-5555-5555-5555-555555555555'
  const logDir = join(appData, 'brain', convId, '.system_generated', 'logs')
  mkdirSync(logDir, { recursive: true })
  writeFileSync(join(logDir, 'transcript.jsonl'), [
    JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-07T15:00:00Z' }),
    JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-07T15:00:01Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'read_file', args: { Path: '"src/index.ts"' } }] }),
    JSON.stringify({ step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T15:00:02Z', content: 'OK' }),
  ].join('\n') + '\n', 'utf8')

  const prevToken = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN
  process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN = 'test-token-123'
  const { app, server } = await startServer({
    dataDir,
    appDataDirs: [appData],
    lsClient: { enabled: false, getConversation: async () => null, listConversations: async () => null },
    port: 0,
    standalone: true,
  })
  const base = `http://127.0.0.1:${server.address().port}`

  try {
    const htmlRes = await fetch(`${base}/`)
    assert.equal(htmlRes.status, 200)
    assert.ok((await htmlRes.text()).includes('<script src="/preload.js"></script>'))

    const preloadRes = await fetch(`${base}/preload.js`)
    assert.equal(preloadRes.status, 200)

    const health = await (await fetch(`${base}/api/health`)).json()
    assert.equal(health.ok, true)

    // Path traversal blocked cleanly
    const trav = await (await fetch(`${base}/api/board?conversationId=../../etc/passwd`)).json()
    assert.equal(trav.empty, true)

    // Valid board + ETag unchanged check
    const board1 = await (await fetch(`${base}/api/board?conversationId=${convId}`)).json()
    assert.equal(board1.mode, 'single')
    assert.ok(board1.svg.includes('<svg '))
    assert.ok(board1.etag)

    const board2 = await (await fetch(`${base}/api/board?conversationId=${convId}&etag=${board1.etag}`)).json()
    assert.equal(board2.unchanged, true)

    // Default zoom is 100
    const initialSettings = await (await fetch(`${base}/api/settings`)).json()
    assert.equal(initialSettings.settings.zoom, 100)
    assert.equal(initialSettings.settings.viewMode, 'radial')

    // Unauthorized POST settings rejected
    const unauth = await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'es' }),
    })
    assert.equal(unauth.status, 401)

    // Authorized POST settings persisted & reflected
    const authRes = await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ language: 'es', coreName: 'ORCH', zoom: 135 }),
    })
    assert.equal(authRes.status, 200)
    const saved = await authRes.json()
    assert.equal(saved.settings.language, 'es')
    assert.equal(saved.settings.coreName, 'ORCH')
    assert.equal(saved.settings.zoom, 135)

    // Zoom clamping & invalid fallback
    const lowZoom = await (await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ zoom: 10 }),
    })).json()
    assert.equal(lowZoom.settings.zoom, 50)

    const highZoom = await (await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ zoom: 999 }),
    })).json()
    assert.equal(highZoom.settings.zoom, 200)

    const badZoom = await (await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ zoom: 'not-a-number' }),
    })).json()
    assert.equal(badZoom.settings.zoom, 100)

    const boardEs = await (await fetch(`${base}/api/board?conversationId=${convId}`)).json()
    assert.ok(boardEs.svg.includes('ORCH'))
    assert.equal(boardEs.strings.stations.files, 'Archivos')
    assert.ok(boardEs.board.satellites?.files?.some(s => s.label === 'src/'))

    // Station drill-down endpoint filters rows and renders sub-map
    const drillRes = await (await fetch(`${base}/api/board?conversationId=${convId}&station=files`)).json()
    assert.equal(drillRes.focusedStation, 'files')
    assert.ok(drillRes.svg.includes('data-drill-back="1"'))
    assert.ok(drillRes.rows.every(r => r.entry.station === 'files'))

    // Toggle detailRing off
    const noDetail = await (await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ detailRing: false }),
    })).json()
    assert.equal(noDetail.settings.detailRing, false)

    // Every layout uses the same sources, station selection, and live cache.
    const boardUrl = `${base}/api/board?conversationId=${convId}&station=files`
    const setView = async viewMode => (await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-token-123' },
      body: JSON.stringify({ viewMode }),
    })).json()
    let previousEtag = drillRes.etag
    for (const mode of ['radial-panel', 'branch', 'grid', 'table']) {
      assert.equal((await setView(mode)).settings.viewMode, mode)
      const response = await (await fetch(`${boardUrl}&etag=${previousEtag}`)).json()
      assert.notEqual(response.etag, previousEtag)
      assert.equal(response.view.mode, mode)
      assert.equal(response.view.stations.length, 10)
      assert.equal(response.focusedStation, 'files')
      assert.deepEqual(response.board, drillRes.board)
      assert.deepEqual(response.rows, drillRes.rows)
      assert.equal(response.strings.views.modes.table, 'Tabla expandible')
      if (mode === 'radial-panel') {
        assert.ok(response.svg.includes('data-station="files"'))
        assert.ok(!response.svg.includes('class="lm-sat"'))
        assert.ok(!response.svg.includes('data-drill-back'))
      } else {
        assert.equal(response.svg, undefined)
      }
      previousEtag = response.etag
      assert.equal((await (await fetch(`${boardUrl}&etag=${previousEtag}`)).json()).unchanged, true)
    }
    assert.equal((await (await fetch(`${base}/api/settings`)).json()).settings.viewMode, 'table')
    assert.equal((await setView('invalid')).settings.viewMode, 'radial')
  } finally {
    await app.close()
    if (prevToken === undefined) delete process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN
    else process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN = prevToken
    rmSync(root, { recursive: true, force: true })
  }
})
