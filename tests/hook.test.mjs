import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const hookScript = join(root, 'scripts', 'hook.mjs')

test('hook.mjs outputs {}, never fails, and hashes cwd without storing raw path', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'lotmap-hook-'))
  try {
    const convId = '44444444-4444-4444-4444-444444444444'
    const secretCwd = 'C:\\Users\\AliceSecretName\\Desktop\\my-project'
    const env = { ...process.env, LOT_MAP_DATA_DIR: dataDir }

    const out1 = execFileSync(process.execPath, [hookScript], {
      input: JSON.stringify({
        hookEventName: 'SessionStart',
        conversationId: convId,
        workspacePaths: [secretCwd],
        modelName: 'gemini-4-flash',
      }),
      encoding: 'utf8',
      env,
    })
    assert.equal(out1.trim(), '{}')

    const out2 = execFileSync(process.execPath, [hookScript], {
      input: JSON.stringify({
        hookEventName: 'SessionStart',
        conversationId: convId,
        workspacePaths: [secretCwd],
        modelName: 'gemini-4-neon-high',
      }),
      encoding: 'utf8',
      env,
    })
    assert.equal(out2.trim(), '{}')

    const out3 = execFileSync(process.execPath, [hookScript], {
      input: JSON.stringify({
        hookEventName: 'Stop',
        conversationId: convId,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
      }),
      encoding: 'utf8',
      env,
    })
    assert.equal(out3.trim(), '{}')

    // Malformed stdin still exits 0 and returns {}
    const outBad = execFileSync(process.execPath, [hookScript], {
      input: '{not valid json',
      encoding: 'utf8',
      env,
    })
    assert.equal(outBad.trim(), '{}')

    const modelsRaw = readFileSync(join(dataDir, 'last-models.json'), 'utf8')
    assert.equal(modelsRaw.includes('AliceSecretName'), false)
    assert.equal(modelsRaw.includes('my-project'), false)

    const eventFile = join(dataDir, 'events', `${convId}.jsonl`)
    assert.equal(existsSync(eventFile), true)
    const events = readFileSync(eventFile, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    assert.equal(events.length, 3)
    assert.equal(events[1].previousModel, 'gemini-4-flash')
    assert.equal(events[1].model, 'gemini-4-neon-high')
    assert.equal(events[2].event, 'Stop')
    assert.equal(JSON.stringify(events).includes('AliceSecretName'), false)
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
})
