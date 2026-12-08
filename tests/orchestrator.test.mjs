import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildUnifiedBoard, clearCaches, resolveSessionTopology } from '../sidecars/lot-map/engine/orchestrator.mjs'
import { setupFrom } from '../sidecars/lot-map/engine/setup.mjs'

function writeTranscript(appData, convId, lines) {
  const dir = join(appData, 'brain', convId, '.system_generated', 'logs')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'transcript.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n', 'utf8')
}

test('resolves Single, Subagents, Swarm, and Orchestrator modes accurately', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lotmap-orch-'))
  try {
    const appData = join(root, 'antigravity')
    const setup = setupFrom({ subagentNames: true })

    const singleId = '10000000-0000-0000-0000-000000000001'
    writeTranscript(appData, singleId, [
      { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-07T10:00:00Z' },
      { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-07T10:00:01Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'read_file', args: { Path: '"a/b.ts"' } }] },
      { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T10:00:02Z', content: 'OK' },
    ])
    const singleTopo = await resolveSessionTopology(singleId, { scope: 'auto', appDataDirs: [appData], lsClient: { enabled: false, getConversation: async () => null, listConversations: async () => null } })
    assert.equal(singleTopo.mode, 'single')
    assert.equal(singleTopo.members.length, 1)

    // Subagent -> Orchestrator multi-level tree with cycle safety
    const rootId = '20000000-0000-0000-0000-000000000001'
    const childA = '20000000-0000-0000-0000-000000000002'
    const childB = '20000000-0000-0000-0000-000000000003'
    writeTranscript(appData, rootId, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-07T10:00:00Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'invoke_subagent', args: { Role: '"Lead Reviewer"' } }] },
      { step_index: 1, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T10:00:01Z', content: `{"conversationId":"${childA}"}` },
    ])
    writeTranscript(appData, childA, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-07T10:00:02Z', model: 'gemini-4-flash', tool_calls: [{ name: 'invoke_subagent', args: { Role: '"Security Auditor"' } }] },
      { step_index: 1, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T10:00:03Z', content: `{"conversationId":"${childB}"}` },
    ])
    writeTranscript(appData, childB, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'RUNNING', created_at: '2026-12-07T10:00:04Z', model: 'gemini-4-flash', tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm test"', toolSummary: '"Run tests"' } }] },
    ])

    const orchTopo = await resolveSessionTopology(rootId, { scope: 'auto', appDataDirs: [appData], lsClient: { enabled: false, getConversation: async () => null, listConversations: async () => null } })
    assert.equal(orchTopo.mode, 'orchestrator')
    assert.equal(orchTopo.members.length, 3)

    const unified = buildUnifiedBoard(orchTopo, setup, { appDataDirs: [appData], now: Date.parse('2026-12-07T10:00:05Z') })
    assert.ok(unified.board.agents?.includes(childB)) // childB is actively running
    assert.ok(unified.board.entries.some(e => e.from === 'agents' && e.agentId === childB && e.label === 'Run tests'))

    // Focus filter on single child
    const focused = buildUnifiedBoard(orchTopo, setup, { focusAgentId: childB, appDataDirs: [appData], now: Date.parse('2026-12-07T10:00:05Z') })
    assert.equal(focused.focusedAgentId, childB)
    assert.equal(focused.agents.length, 3)
    assert.ok(focused.board.entries.every(e => e.agentId === undefined))

    // Swarm mode + privacy check (board.jsonl text never reaches output)
    const coordId = '30000000-0000-0000-0000-000000000001'
    const workerId = '30000000-0000-0000-0000-000000000002'
    writeTranscript(appData, coordId, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-07T11:00:00Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'swarm', args: { action: '"add"', name: '"parser"', brief: '"SECRET_BRIEF"' } }] },
      { step_index: 1, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-07T11:00:01Z', content: 'OK' },
    ])
    writeTranscript(appData, workerId, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'RUNNING', created_at: '2026-12-07T11:00:02Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'edit_file', args: { Path: '"src/parser.rs"' } }] },
    ])
    const swarmDir = join(appData, 'brain', coordId, '.system_generated', 'swarm')
    mkdirSync(swarmDir, { recursive: true })
    writeFileSync(join(swarmDir, 'members.json'), JSON.stringify({
      title: 'Parser Swarm',
      members: {
        parser: { conversation_id: workerId, role: 'worker', model: 'gemini-4-neon-high', killed: false },
      },
    }), 'utf8')
    writeFileSync(join(swarmDir, 'board.jsonl'), JSON.stringify({ seq: 1, agent: 'coordinator', text: '@parser SECRET_SWARM_POST', time: 1765105200000 }) + '\n', 'utf8')

    // Opening from workerId still discovers the swarm!
    clearCaches()
    const swarmTopo = await resolveSessionTopology(workerId, { scope: 'auto', appDataDirs: [appData], lsClient: { enabled: false, getConversation: async () => null, listConversations: async () => null } })
    assert.equal(swarmTopo.mode, 'swarm')
    assert.equal(swarmTopo.swarmTitle, 'Parser Swarm')
    const swarmBoard = buildUnifiedBoard(swarmTopo, setup, { appDataDirs: [appData], now: Date.parse('2026-12-07T11:00:03Z') })
    assert.equal(JSON.stringify(swarmBoard).includes('SECRET_SWARM_POST'), false)
    assert.equal(JSON.stringify(swarmBoard).includes('SECRET_BRIEF'), false)
    assert.ok(swarmBoard.board.agents?.includes(workerId))

    // Project-wide Orchestrator scope via ConversationService (ListConversations + rootConversationId)
    const sibId = '40000000-0000-0000-0000-000000000001'
    writeTranscript(appData, sibId, [
      { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'RUNNING', created_at: '2026-12-07T12:00:00Z', model: 'gemini-4-neon-high', tool_calls: [{ name: 'run_workflow', args: { Description: '"Audit project"' } }] },
    ])
    const mockLs = {
      enabled: true,
      getConversation: async id => ({
        id,
        annotations: { title: id === rootId ? 'Main Orchestrator' : 'Subagent' },
        metadata: { projectId: 'proj-1', rootConversationId: rootId },
      }),
      listConversations: async params => {
        if (params.projectId === 'proj-1') {
          return {
            conversations: [
              { id: rootId, annotations: { title: 'Main Orchestrator' }, state: { runState: 'RUN_STATE_IDLE' } },
              { id: sibId, annotations: { title: 'Workflow Runner' }, state: { runState: 'RUN_STATE_RUNNING' } },
            ],
          }
        }
        return { conversations: [] }
      },
    }
    const projOrchTopo = await resolveSessionTopology(childA, { scope: 'orchestrator', appDataDirs: [appData], lsClient: mockLs })
    assert.equal(projOrchTopo.mode, 'orchestrator')
    assert.equal(projOrchTopo.rootId, rootId)
    assert.ok(projOrchTopo.members.some(m => m.id === sibId))
    const projBoard = buildUnifiedBoard(projOrchTopo, setup, { appDataDirs: [appData], now: Date.parse('2026-12-07T12:00:01Z') })
    assert.ok(projBoard.board.agents?.includes(sibId))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
