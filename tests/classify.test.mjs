import assert from 'node:assert/strict'
import test from 'node:test'
import { classify } from '../sidecars/lot-map/engine/classify.mjs'
import { setupFrom } from '../sidecars/lot-map/engine/setup.mjs'

const setup = setupFrom({
  memoryServers: ['memory', 'my-mem'],
  memoryPaths: ['docs/notes'],
  serverStations: ['github=web', 'postgres=files'],
  commandStations: ['pytest=files', 'docker=shell'],
})

function expectClassified(tool, input, station, label, target) {
  const got = classify(tool, input, setup)
  assert.equal(got.station, station, `${tool} station`)
  assert.equal(got.label, label, `${tool} label`)
  if (target) {
    assert.ok(got.target, `${tool} should have target`)
    if (target.label !== undefined) assert.equal(got.target.label, target.label, `${tool} target.label`)
    if (target.kind !== undefined) assert.equal(got.target.kind, target.kind, `${tool} target.kind`)
  }
}

test('classifies Antigravity file, shell, web, browser, agent, skill, and you tools with 2nd-level targets', () => {
  expectClassified('read_file', { Path: 'e:\\repo\\src\\app.ts' }, 'files', 'src/app.ts', { label: 'src/', kind: 'dir' })
  expectClassified('view_file', { AbsolutePath: '/home/u/.gemini/skills/ponytail/SKILL.md' }, 'skills', 'ponytail', { label: 'ponytail', kind: 'skill' })
  expectClassified('write_file', { TargetFile: '/tmp/report.md', ArtifactMetadata: { UserFacing: true } }, 'you', 'tmp/report.md', { label: 'artifact', kind: 'plan' })
  expectClassified('edit_file', { Path: '/repo/.gemini/memory/facts.md' }, 'memory', 'memory/facts.md', { label: 'facts.md', kind: 'memory' })
  expectClassified('grep_search', { SearchPath: '/repo/src' }, 'files', 'grep_search · repo/src', { label: 'src/', kind: 'dir' })
  expectClassified('run_command', { CommandLine: 'git status', toolSummary: 'Check git status' }, 'shell', 'Check git status', { label: 'git', kind: 'program' })
  expectClassified('run_command', { CommandLine: 'VBoxManage startvm Ubuntu-Dev --type headless', toolSummary: 'Boot VM' }, 'shell', 'Boot VM', { label: 'VBox: Ubuntu-Dev', kind: 'vm' })
  expectClassified('run_command', { CommandLine: 'VirtualBox.exe' }, 'shell', 'virtualbox', { label: 'VirtualBox', kind: 'vm' })
  expectClassified('run_command', { CommandLine: 'wsl -d Ubuntu-24.04 ls -la' }, 'shell', 'wsl', { label: 'WSL: Ubuntu-24.04', kind: 'vm' })
  expectClassified('run_command', { CommandLine: 'docker exec -it api-web sh' }, 'shell', 'docker', { label: 'Docker: api-web', kind: 'container' })
  expectClassified('run_command', { CommandLine: 'ssh alice@prod.example.com' }, 'web', 'ssh', { label: 'SSH: prod.example…', kind: 'remote' })
  expectClassified('run_command', { CommandLine: 'cat a.txt | grep foo' }, 'files', 'cat', { label: 'cat', kind: 'program' })
  expectClassified('run_command', { CommandLine: 'npm install lodash' }, 'web', 'npm', { label: 'npm', kind: 'program' })
  expectClassified('run_command', { CommandLine: 'agy plugin install .' }, 'web', 'agy', { label: 'agy', kind: 'program' })
  expectClassified('run_command', { CommandLine: 'Get-Content ./a.txt | Select-String foo' }, 'files', 'Get-Content', { label: 'PowerShell', kind: 'program' })
  expectClassified('run_command', { CommandLine: 'Invoke-WebRequest https://example.com' }, 'web', 'Invoke-WebRequest', { label: 'Invoke-WebRequest', kind: 'program' })
  expectClassified('run_command', { CommandLine: './my-secret-script.sh --token=abc' }, 'shell', 'shell', { label: 'shell', kind: 'program' })
  expectClassified('search_web', { query: 'secret internal query' }, 'web', 'web search', { label: 'web search', kind: 'domain' })
  expectClassified('read_url_content', { Url: 'https://user:pass@docs.example.com/private/path?secret=1' }, 'web', 'docs.example.com', { label: 'docs.example.com', kind: 'domain' })
  expectClassified('call_mcp_tool', { ServerName: 'postgres', ToolName: 'query_rows' }, 'files', 'postgres: query rows', { label: 'postgres', kind: 'mcp' })
  expectClassified('call_mcp_tool', { ServerName: 'chrome-devtools', ToolName: 'navigate_page', Arguments: { url: 'https://app.local:3000/secret' } }, 'browser', 'app.local:3000', { label: 'app.local:3000', kind: 'domain' })
  expectClassified('call_mcp_tool', { ServerName: 'my-mem', ToolName: 'save_fact', Arguments: { id: 42, text: 'secret' } }, 'memory', 'save fact #42', { label: 'my-mem', kind: 'memory' })
  expectClassified('browser_subagent', { Url: 'https://example.org/login?tok=1' }, 'browser', 'example.org', { label: 'example.org', kind: 'domain' })
  expectClassified('invoke_subagent', { TypeName: 'research', Role: 'Codebase Researcher', Prompt: 'CANARY_SECRET' }, 'agents', 'Codebase Researcher', { label: 'Codebase Research…', kind: 'agent' })
  expectClassified('run_workflow', { Description: 'Parallel file audit', Script: 'CANARY_SECRET' }, 'agents', 'Parallel file audit', { kind: 'agent' })
  expectClassified('swarm', { action: 'add', name: 'parser', brief: 'CANARY_SECRET' }, 'agents', 'swarm add: parser', { label: 'parser', kind: 'agent' })
  expectClassified('post_message', { text: 'CANARY_SECRET' }, 'agents', 'post_message', { label: 'Swarm', kind: 'agent' })
  expectClassified('search_marketplace', { queries: ['CANARY_SECRET'] }, 'skills', 'search_marketplace', { label: 'Marketplace', kind: 'skill' })
  expectClassified('ask_question', { questions: [{ question: 'CANARY_SECRET' }] }, 'you', 'question for you', { kind: 'plan' })
  expectClassified('update_focus', { focus: 'Inspecting plugin hooks' }, 'you', 'Inspecting plugin hooks', { kind: 'plan' })
  expectClassified('enter_plan_mode', { reason: 'CANARY_SECRET' }, 'you', 'enter_plan_mode', { kind: 'plan' })
})

test('Principle 2: canary content never leaks into any classified label or target', () => {
  const CANARY = 'CANARY_SECRET_999'
  const cases = [
    ['read_file', { Path: `/home/${CANARY}/project/src/index.ts` }],
    ['write_file', { TargetFile: `/home/${CANARY}/project/out.txt`, CodeContent: CANARY }],
    ['edit_file', { Path: `/home/${CANARY}/project/src/app.js`, Target: CANARY, Replacement: CANARY }],
    ['grep_search', { Query: CANARY, SearchPath: `/home/${CANARY}/project/src` }],
    ['run_command', { CommandLine: `N=$(grep ${CANARY} notes.txt | wc -l); ./${CANARY}.sh` }],
    ['run_command', { CommandLine: `$tok = "${CANARY}"; Invoke-RestMethod https://api.example.com/${CANARY}` }],
    ['run_command', { CommandLine: `ssh ${CANARY}:pw@prod.example.com/${CANARY}` }],
    ['search_web', { query: CANARY }],
    ['read_url_content', { Url: `https://${CANARY}:pw@host.example/${CANARY}?q=${CANARY}` }],
    ['read_url_content', { Url: `https://user:${CANARY}/pass@host.example/${CANARY}` }],
    ['call_mcp_tool', { ServerName: 'github', ToolName: 'get_issue', Arguments: { body: CANARY, title: CANARY } }],
    ['invoke_subagent', { TypeName: 'research', Role: 'Researcher', Prompt: CANARY }],
    ['run_workflow', { Script: `print("${CANARY}")` }],
    ['swarm', { action: 'add', name: 'worker', brief: CANARY }],
    ['post_message', { text: CANARY }],
    ['send_message', { Recipient: 'abc', Message: CANARY }],
    ['ask_question', { questions: [{ question: CANARY }] }],
    ['enter_plan_mode', { reason: CANARY }],
    ['update_steps', { steps: [{ title: CANARY, status: 'in_progress' }] }],
    ['notify_user', { Message: CANARY }],
  ]
  for (const [tool, input] of cases) {
    const out = classify(tool, input, setup)
    assert.equal(out.label.includes(CANARY), false, `${tool} leaked canary in label: ${out.label}`)
    if (out.target) {
      assert.equal(out.target.label.includes(CANARY), false, `${tool} leaked canary in target.label: ${out.target.label}`)
      assert.equal(out.target.id.includes(CANARY), false, `${tool} leaked canary in target.id: ${out.target.id}`)
    }
  }
})
