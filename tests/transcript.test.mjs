import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setupFrom } from '../sidecars/lot-map/engine/setup.mjs'
import { parseTranscriptToEvents, readJsonlIncremental, unwrapArg, unwrapArgs } from '../sidecars/lot-map/engine/transcript.mjs'

test('unwrapArg decodes Antigravity JSON-encoded tool arguments safely', () => {
  assert.equal(unwrapArg('"e:\\\\Github\\\\app.ts"'), 'e:\\Github\\app.ts')
  assert.equal(unwrapArg('"hello"'), 'hello')
  assert.deepEqual(unwrapArg('{"UserFacing":true}'), { UserFacing: true })
  assert.equal(unwrapArg('true'), true)
  assert.equal(unwrapArg('5000'), 5000)
  assert.equal(unwrapArg('plain text'), 'plain text')
  assert.deepEqual(unwrapArgs({ Path: '"a/b.ts"', Line: '10' }), { Path: 'a/b.ts', Line: 10 })
})

test('readJsonlIncremental handles appends, CRLF, torn lines, and file replacement', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lotmap-inc-'))
  try {
    const file = join(dir, 'transcript.jsonl')
    const cache = new Map()
    writeFileSync(file, '{"step_index":0,"type":"USER_INPUT"}\r\n{"step_index":1', 'utf8')
    let r1 = readJsonlIncremental(file, cache)
    assert.equal(r1.items.length, 1)
    assert.equal(r1.items[0].step_index, 0)

    appendFileSync(file, ',"type":"PLANNER_RESPONSE"}\r\n', 'utf8')
    let r2 = readJsonlIncremental(file, cache)
    assert.equal(r2.items.length, 2)
    assert.equal(r2.items[1].type, 'PLANNER_RESPONSE')

    // Truncate and rewrite smaller file -> resets cleanly.
    writeFileSync(file, '{"step_index":99}\n', 'utf8')
    let r3 = readJsonlIncremental(file, cache)
    assert.equal(r3.items.length, 1)
    assert.equal(r3.items[0].step_index, 99)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('parseTranscriptToEvents pairs tool calls, computes context %, costs, model switches, and subagents', () => {
  const setup = setupFrom({ contextCost: true, subagentNames: true })
  const steps = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-07T22:00:00Z', content: 'SECRET_USER_PROMPT' },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-07T22:00:01Z',
      model: 'gemini-4-neon-high',
      input_tokens: 10000,
      cache_read_tokens: 40000,
      tool_calls: [
        { name: 'read_file', args: { Path: '"e:\\\\repo\\\\src\\\\main.ts"' } },
        { name: 'invoke_subagent', args: { TypeName: '"research"', Role: '"Code Researcher"', Prompt: '"SECRET"' } },
      ],
    },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T22:00:02Z', content: 'Created At: 2026-12-07T22:00:01Z\nCompleted At: 2026-12-07T22:00:02Z\nOK' },
    { step_index: 3, source: 'MODEL', type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: '2026-12-07T22:00:02Z', content: 'Info' },
    {
      step_index: 4,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-07T22:00:03Z',
      content: 'Created At: 2026-12-07T22:00:02Z\nCompleted At: 2026-12-07T22:00:03Z\n{"conversationId":"11111111-2222-3333-4444-555555555555"}',
    },
    {
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-07T22:00:05Z',
      model: 'claude-opus-5-5-medium',
      input_tokens: 15000,
      cache_read_tokens: 65000,
      tool_calls: [],
    },
  ]

  const hookEvents = [
    { event: 'SessionStart', ts: Date.parse('2026-12-07T21:59:59Z'), previousModel: 'gemini-4-flash', model: 'gemini-4-neon-high' },
  ]

  const res = parseTranscriptToEvents(steps, {
    convId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    role: 'core',
    isCore: true,
    setup,
    hookEvents,
  })

  assert.equal(res.board.model, 'claude-opus-5-5-medium')
  assert.equal(res.board.context, 40) // 80,000 / 200,000 for Claude
  assert.equal(res.discoveredChildren.length, 1)
  assert.equal(res.discoveredChildren[0].conversationId, '11111111-2222-3333-4444-555555555555')
  assert.equal(res.discoveredChildren[0].role, 'Code Researcher')
  assert.ok(res.board.entries.some(e => e.mark === 'switch'))
  assert.ok(res.board.entries.some(e => e.mark === 'done'))
  assert.ok(res.board.entries.some(e => e.station === 'files' && e.label === 'src/main.ts'))
  assert.ok(res.board.spent && (res.board.spent.files > 0 || res.board.spent.agents > 0))
  assert.equal(JSON.stringify(res.board).includes('SECRET_USER_PROMPT'), false)
})
