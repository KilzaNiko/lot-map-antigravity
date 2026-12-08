// A shell line read for its name and its station: Bash/sh and PowerShell, wrappers, here-documents and pipes.
// A name, never content.
import { clean, isMemoryPath, slashes } from './label.mjs'

const FILE_WORDS = new Set(['cat', 'head', 'tail', 'sed', 'grep', 'rg', 'find', 'ls', 'wc', 'cp', 'mv', 'mkdir', 'touch', 'diff', 'cmp', 'sort', 'uniq', 'cut', 'tr', 'awk', 'tee', 'stat', 'file', 'du', 'tree', 'ln', 'basename', 'dirname', 'realpath', 'jq', 'rm', 'rmdir'])
const NEUTRAL_WORDS = new Set(['echo', 'printf', 'cd', 'export', 'true', 'false', ':', 'set', 'pwd', 'sleep', 'which', 'test', '[', '[[', 'read', 'local', 'declare', 'typeset', 'readonly', 'unset', 'shopt', 'umask', 'pushd', 'popd', 'wait'])
const NET_WORDS = new Set(['curl', 'wget', 'gh', 'ssh', 'scp', 'sftp', 'ftp', 'rsync', 'nc', 'ncat', 'telnet', 'ping', 'dig', 'nslookup', 'nmap', 'http', 'https', 'kubectl', 'aws', 'gcloud', 'az', 'uvx'])

const NET_SUBCOMMANDS = Object.assign(Object.create(null), {
  git: new Set(['push', 'pull', 'fetch', 'clone', 'ls-remote', 'submodule update', 'remote update']),
  svn: new Set(['checkout', 'co', 'update', 'up', 'commit', 'ci', 'export']),
  hg: new Set(['clone', 'pull', 'push', 'incoming', 'outgoing']),
  npm: new Set(['install', 'i', 'ci', 'add', 'update', 'publish', 'view', 'audit', 'exec', 'x']),
  pnpm: new Set(['install', 'i', 'add', 'update', 'publish', 'dlx']),
  yarn: new Set(['install', 'add', 'upgrade', 'publish', 'dlx']),
  bun: new Set(['install', 'i', 'add', 'update', 'publish', 'x']),
  pip: new Set(['install', 'download']),
  pipx: new Set(['install', 'upgrade', 'upgrade-all', 'run']),
  uv: new Set(['add', 'sync', 'lock', 'publish', 'tool install', 'tool run']),
  poetry: new Set(['install', 'add', 'update', 'lock', 'publish']),
  docker: new Set(['pull', 'push', 'login']),
  'docker compose': new Set(['pull', 'push']),
  brew: new Set(['install', 'update', 'upgrade', 'fetch']),
  cargo: new Set(['install', 'fetch', 'publish', 'update']),
  go: new Set(['get', 'install', 'mod download']),
  apt: new Set(['install', 'update', 'upgrade', 'full-upgrade', 'dist-upgrade']),
  'apt-get': new Set(['install', 'update', 'upgrade', 'dist-upgrade']),
  deno: new Set(['install', 'add', 'cache']),
  terraform: new Set(['init', 'plan', 'apply', 'destroy', 'import', 'refresh']),
  helm: new Set(['install', 'upgrade', 'pull', 'push', 'repo', 'search', 'dependency']),
  openssl: new Set(['s_client']),
  claude: new Set(['update', 'install', 'plugin install', 'plugin update', 'plugin marketplace add', 'plugin marketplace update']),
  agy: new Set(['update', 'plugin install', 'plugin update', 'plugin import']),
})

const PY_MODULES = new Set(['pip', 'uv', 'pipx', 'poetry'])

const WRAPPERS = Object.assign(Object.create(null), {
  sudo: { takes: ['-u', '-g', '-p', '-h', '-C', '-D', '-R', '-T', '-U', '-r', '-t', '--user', '--group', '--prompt', '--host', '--close-from', '--chdir', '--chroot', '--command-timeout', '--other-user', '--role', '--type'] },
  doas: { takes: ['-u', '-C'] },
  env: { takes: ['-u', '-C', '--unset', '--chdir'] },
  time: {},
  timeout: { takes: ['-s', '-k', '--signal', '--kill-after'], skip: 1 },
  nohup: {},
  nice: { takes: ['-n', '--adjustment'] },
  ionice: { takes: ['-c', '-n'] },
  stdbuf: { takes: ['-i', '-o', '-e'] },
  caffeinate: { takes: ['-t', '-w'] },
  command: { asks: ['-v', '-V'] },
  exec: { takes: ['-a'] },
  xargs: { takes: ['-n', '-I', '-P', '-L', '-d', '-E', '-s', '-a', '-J', '-R', '--max-args', '--max-procs', '--max-lines', '--max-chars', '--delimiter', '--eof', '--arg-file', '--process-slot-var'] },
  watch: { takes: ['-n', '--interval'] },
})

const ASSIGNMENT = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/
const REDIRECTION = /^(?:\d+|&)?(?:>>|>\||<<<|<<-|<<|<>|>&|<&|>|<)/

function start(words, from = 0) {
  let i = from
  for (;;) {
    const word = words[i] ?? ''
    const sent = REDIRECTION.exec(word)
    if (ASSIGNMENT.test(word)) i++
    else if (sent !== null) i += word.length === sent[0].length ? 2 : 1
    else return Math.min(i, words.length)
  }
}

const GIT_TAKES = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'])
const DOCKER_TAKES = new Set(['-c', '--context', '-H', '--host', '--config', '-l', '--log-level', '-f', '--file', '-p', '--project-name', '--profile', '--env-file', '--project-directory'])

const BEFORE_SUBCOMMAND = Object.assign(Object.create(null), {
  npm: new Set(['--prefix', '-C', '--workspace', '-w', '--registry', '--userconfig', '--cache', '--loglevel']),
  pnpm: new Set(['-C', '--dir', '--filter', '-F', '--prefix', '--registry', '--store-dir', '--loglevel', '--reporter']),
  yarn: new Set(['--cwd', '--registry', '--cache-folder', '--modules-folder', '--use-yarnrc']),
  bun: new Set(['--cwd', '--config', '-c']),
  pip: new Set(['--cache-dir', '--python', '--log', '--proxy', '--cert', '--client-cert', '--trusted-host', '--index-url', '-i', '--extra-index-url', '--retries', '--timeout', '--exists-action']),
  uv: new Set(['--directory', '--project', '--config-file', '--cache-dir', '--python', '-p', '--color', '--allow-insecure-host']),
  poetry: new Set(['-C', '--directory', '-P', '--project']),
  cargo: new Set(['--config', '-C', '-Z', '--color']),
  go: new Set(['-C']),
  apt: new Set(['-o', '--option', '-c', '--config-file', '-t', '--target-release']),
  'apt-get': new Set(['-o', '--option', '-c', '--config-file', '-t', '--target-release']),
  helm: new Set(['--kubeconfig', '--kube-context', '-n', '--namespace', '--registry-config', '--repository-config', '--repository-cache', '--kube-apiserver', '--kube-token', '--kube-as-user', '--kube-ca-file', '--burst-limit', '--qps']),
  svn: new Set(['--username', '--password', '--config-dir', '--config-option']),
  hg: new Set(['-R', '--repository', '--cwd', '--config', '--encoding']),
})
const NO_FLAGS = new Set()

function pythonModule(words) {
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? ''
    if (!word.startsWith('-') || word.startsWith('--')) return undefined
    const m = /^-([A-Za-z]*?)m(.*)$/.exec(word)
    if (m !== null && !(m[1] ?? '').includes('c')) return m[2] !== '' ? [m[2] ?? '', words.slice(i + 1)] : [words[i + 1] ?? '', words.slice(i + 2)]
    if (word.includes('c')) return undefined
    if (/^-[A-Za-z]*[WX]$/.test(word)) i++
  }
  return undefined
}

function handedLine(words) {
  let isLine = false
  for (let i = 1; i < words.length; i++) {
    const word = words[i] ?? ''
    if (word === '--') {
      if (!isLine) return undefined
    } else if (/^[-+][A-Za-z]+$/.test(word)) {
      if (word.startsWith('-') && word.includes('c')) isLine = true
      if (/[oO]/.test(word)) i++
    } else if (word === '--rcfile' || word === '--init-file') i++
    else if (!word.startsWith('-') && !word.startsWith('+')) return isLine ? unquoted(word) : undefined
  }
  return undefined
}

const pastFlags = (words, takes) => {
  let i = 0
  while (i < words.length && (words[i] ?? '').startsWith('-')) i += takes.has(words[i] ?? '') ? 2 : 1
  return words.slice(i)
}

function splitString(words, takes) {
  for (let i = 1; i < words.length && (words[i] ?? '').startsWith('-'); i++) {
    const word = words[i] ?? ''
    if (takes.includes(word)) {
      i++
      continue
    }
    const m = /^--split-string(?:=([^]*))?$/.exec(word) ?? /^-[A-Za-z0-9]*?S([^]*)$/.exec(word.startsWith('--') ? '' : word)
    if (m === null) continue
    const value = m[1] !== undefined && m[1] !== '' ? m[1] : (words[++i] ?? '')
    return [...(unquoted(value).match(WORDS) ?? []), ...words.slice(i + 1)]
  }
  return undefined
}

function unwrapped(words, name) {
  let rest = words
  for (let depth = 0; depth < 6; depth++) {
    const wrapper = WRAPPERS[name(rest[0])]
    if (wrapper === undefined) break
    const handed = name(rest[0]) === 'env' ? splitString(rest, wrapper.takes ?? []) : undefined
    if (handed !== undefined) {
      rest = handed.slice(start(handed))
      continue
    }
    if (wrapper.asks?.some(flag => rest[1] === flag) === true) break
    rest = pastFlags(rest.slice(1), new Set(wrapper.takes ?? []))
    rest = rest.slice(start(rest) + (wrapper.skip ?? 0))
  }
  return rest
}

const DOCKER_ALONE = new Set(['-i', '-t', '-d', '-P', '-q', '-T', '--interactive', '--tty', '--detach', '--rm', '--init', '--privileged', '--publish-all', '--read-only', '--no-healthcheck', '--oom-kill-disable', '--quiet', '--no-deps', '--build', '--service-ports', '--use-aliases', '--no-TTY', '--remove-orphans', '--quiet-pull'])

function insideContainer(words) {
  let i = 0
  while (i < words.length && (words[i] ?? '').startsWith('-')) {
    const flag = words[i] ?? ''
    i += DOCKER_ALONE.has(flag) || flag.includes('=') || /^-[itdqPT]{2,}$/.test(flag) ? 1 : 2
  }
  return words.slice(i + 1)
}

const RUNNERS = new Set(['python', 'python3', 'bash', 'sh', 'zsh', 'node'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])
const BEFORE_A_COMMAND = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{'])
const NO_COMMAND = new Set(['for', 'select', 'case', 'function', 'done', 'fi', 'esac', '}'])

const COMMON_WORDS = new Set(['bunx', 'pwsh', 'powershell', 'make', 'cmake', 'ninja', 'gradle', 'gradlew', 'mvn', 'ant', 'bazel', 'npx', 'tsc', 'vite', 'jest', 'vitest', 'eslint', 'prettier', 'pytest', 'tox', 'ruff', 'mypy', 'black', 'rustc', 'gcc', 'clang', 'java', 'javac', 'kotlinc', 'swift', 'swiftc', 'xcodebuild', 'dotnet', 'ruby', 'perl', 'php', 'lua', 'Rscript', 'claude', 'agy', 'code', 'open', 'ps', 'kill', 'pkill', 'date', 'chmod', 'chown', 'tar', 'zip', 'unzip', 'gzip', 'gunzip', 'xz', 'sqlite3', 'psql', 'mysql', 'redis-cli', 'ffmpeg', 'ffprobe', 'magick', 'pandoc', 'man', 'less', 'more', 'history', 'uname', 'whoami', 'id', 'hostname', 'df', 'free', 'top', 'lsof', 'launchctl', 'systemctl', 'journalctl', 'crontab', 'adb', 'emulator', 'xcrun', 'pod', 'flutter', 'dart', 'bundle', 'rake', 'gem', 'composer', 'tmux', 'screen', 'source', 'eval', 'trap', 'alias', 'type', 'hash', 'jobs', 'fg', 'bg', 'exit', 'return', 'shift', 'getopts', 'ulimit', 'seq', 'yes', 'xxd', 'od', 'base64', 'shasum', 'sha256sum', 'md5', 'md5sum', 'openssl', 'gpg', 'patch', 'column', 'paste', 'join', 'comm', 'fold', 'nl', 'rev', 'tac', 'split', 'expr', 'bc', 'envsubst', 'mktemp', 'pbcopy', 'pbpaste', 'osascript', 'defaults', 'say', 'node', 'deno', 'bun', 'vboxmanage', 'virtualbox', 'virtualboxvm', 'vboxheadless', 'vboxsdl', 'vagrant', 'qemu', 'qemu-system-x86_64', 'virsh', 'multipass', 'vmrun', 'utmctl', 'wsl', 'podman', 'minikube'])
const KNOWN_WORDS = new Set([...FILE_WORDS, ...NEUTRAL_WORDS, ...NET_WORDS, ...Object.keys(NET_SUBCOMMANDS), ...Object.keys(WRAPPERS), ...RUNNERS, ...SHELLS, ...COMMON_WORDS])

const READ = 8000
const FOLLOWED = 256

const unquoted = word => {
  const q = word[0]
  if (q !== '"' && q !== "'") return word
  const inner = word.length > 1 && word.endsWith(q) ? word.slice(1, -1) : word.slice(1)
  return q === '"' ? inner.replace(/\\(["\\$`])/g, '$1') : inner
}

const HERE_MARK = /<<(-?)[ \t]*((?:"[^"\n]*"|'[^'\n]*'|\\[^\n]|[^\s;&|<>()"'\\`])+)/y
const markOf = written => written.replace(/'([^']*)'|"([^"]*)"|\\(.)/g, '$1$2$3')

function closing(text, from, depth = 0) {
  let open = 1
  let cases = 0
  for (let i = from; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (c === "'" || c === '`') {
      let end = i + 1
      while (end < text.length && text[end] !== c) end += c === '`' && text[end] === '\\' ? 2 : 1
      i = end
    } else if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\') i++
        else if (text[i] === '$' && text[i + 1] === '(' && depth < 16) i = closing(text, i + 2, depth + 1)
      }
    } else if (c === '#' && /[\s;|&(]/.test(text[i - 1] ?? ' ')) {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
    } else if (c === '(') open++
    else if (c === ')') {
      if (open === 1 && cases > 0) continue
      if (--open === 0) return i
    } else if ((c === 'c' || c === 'e') && /[\s;|&(]/.test(text[i - 1] ?? ' ')) {
      const word = /^(?:case|esac)(?![\w-])/.exec(text.slice(i, i + 5))?.[0]
      if (word === 'case') cases++
      else if (word === 'esac' && cases > 0) cases--
      if (word !== undefined) i += 3
    }
  }
  return text.length
}

function expanded(text) {
  const found = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (c === '`') {
      let end = i + 1
      while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1
      found.push(text.slice(i + 1, end))
      i = end
    } else if (c === '$' && text[i + 1] === '(' && text[i + 2] !== '(') {
      const end = closing(text, i + 2)
      found.push(text.slice(i + 2, end))
      i = end
    }
  }
  return found
}

function withoutHereDocuments(command, cut) {
  if (!command.includes('<<')) return command
  const kept = []
  const waiting = []
  const expand = text => {
    if (text.length === 0) return
    for (const inner of expanded(text.join('\n'))) {
      if (size >= READ) {
        if (cut !== undefined) cut.short = true
        break
      }
      kept.push(inner)
      size += inner.length + 1
    }
  }
  const marksAt = []
  const opened = []
  const nested = []
  const sums = []
  let arithmetic = 0
  let size = 0
  let joined = false
  for (const line of command.split('\n')) {
    const open = waiting[0]
    if (open !== undefined && !joined) {
      const text = (open.tabs ? line.replace(/^\t+/, '') : line).replace(/\r$/, '')
      if (text === open.word) expand(waiting.shift()?.text ?? [])
      else if (open.isRun) {
        kept.push(line)
        size += line.length + 1
      } else if (open.isBare && (open.text.length > 0 || line.includes('$(') || line.includes('`'))) {
        if (size < READ && open.held < READ) {
          open.text.push(line)
          open.held += line.length + 1
        } else if (cut !== undefined) cut.short = true
      }
      continue
    }
    if (size >= READ) {
      if (cut !== undefined) cut.short = true
      break
    }
    kept.push(line)
    joined = opened[opened.length - 1] !== "'" && /(?:^|[^\\])(?:\\\\)*\\$/.test(line)
    let from = 0
    let isRun
    const room = Math.min(line.length, READ - size)
    for (let i = 0; i < room; i++) {
      const c = line[i]
      const quote = opened[opened.length - 1]
      if (quote === "'") {
        if (c === "'") opened.pop()
      } else if (c === '\\') i++
      else if (quote === '$') {
        if (c === "'") opened.pop()
      } else if (quote === '"') {
        if (c === '"') opened.pop()
        else if (c === '`' || (c === '$' && line[i + 1] === '(')) {
          opened.push(c === '`' ? '`' : ')')
          if (c === '`') marksAt.push(waiting.length)
          if (c === '$') {
            nested.push(0)
            sums.push(line[i + 2] === '(')
            i++
          }
          from = i + 1
          isRun = undefined
        }
      } else if (c === '"' || c === "'") opened.push(c)
      else if (c === '$' && line[i + 1] === "'") {
        opened.push('$')
        i++
      } else if (c === '#' && (i === 0 || /[\s;|&(]/.test(line[i - 1] ?? ''))) break
      else if (c === '`') {
        if (quote === '`') {
          opened.pop()
          waiting.length = Math.min(waiting.length, marksAt.pop() ?? 0)
        } else {
          opened.push('`')
          marksAt.push(waiting.length)
          from = i + 1
          isRun = undefined
        }
      } else if (quote === undefined && c === '(' && line[i + 1] === '(') {
        arithmetic++
        i++
      } else if (quote === undefined && arithmetic > 0 && c === ')' && line[i + 1] === ')') {
        arithmetic--
        i++
      } else if (quote === ')' && c === '(') nested[nested.length - 1] = (nested[nested.length - 1] ?? 0) + 1
      else if (quote === ')' && c === ')') {
        if ((nested[nested.length - 1] ?? 0) > 0) nested[nested.length - 1] = (nested[nested.length - 1] ?? 0) - 1
        else {
          opened.pop()
          nested.pop()
          sums.pop()
        }
      } else if (c === ';' || (c === '|' && line[i - 1] !== '>') || (c === '&' && line[i + 1] !== '>' && !/[<>]/.test(line[i - 1] ?? ''))) {
        from = i + 1
        isRun = undefined
      } else if (c === '<' && line[i + 1] === '<') {
        if (line[i + 2] === '<') {
          i += 2
          continue
        }
        HERE_MARK.lastIndex = i
        const m = HERE_MARK.exec(line)
        const before = line.slice(from, i)
        if (m === null || arithmetic > 0 || (quote === ')' && sums[sums.length - 1] === true) || before.lastIndexOf('((') > before.lastIndexOf('))') || before.lastIndexOf('$[') > before.lastIndexOf(']')) {
          i++
          continue
        }
        if (isRun === undefined) {
          const feeds = unwrapped(segments(before).pop() ?? [], base)
          const given = feeds.slice(1).filter((w, n, all) => {
            const sent = REDIRECTION.exec(w)
            const target = REDIRECTION.exec(all[n - 1] ?? '')
            return sent === null && !(target !== null && target[0].length === (all[n - 1] ?? '').length)
          })
          isRun = SHELLS.has(base(feeds[0])) && given.every(w => w.startsWith('-') && !/^-[a-z]*c$/.test(w))
        }
        waiting.push({ word: markOf(m[2] ?? ''), tabs: m[1] === '-', isRun, isBare: !/["'\\]/.test(m[2] ?? ''), text: [], held: 0 })
        i = HERE_MARK.lastIndex - 1
      }
    }
    size += line.length + 1
  }
  for (const open of waiting) expand(open.text)
  return kept.join('\n')
}

const PS_FILE_WORDS = new Set(['get-content', 'gc', 'type', 'set-content', 'add-content', 'out-file', 'get-childitem', 'gci', 'dir', 'get-item', 'gi', 'select-string', 'sls', 'copy-item', 'cpi', 'copy', 'move-item', 'mi', 'move', 'rename-item', 'rni', 'ren', 'new-item', 'ni', 'md', 'test-path', 'resolve-path', 'get-filehash'])
const PS_NEUTRAL_WORDS = new Set(['write-host', 'write-output', 'set-location', 'sl', 'get-location', 'gl', 'start-sleep', 'select-object', 'select', 'where-object', 'where', '?', 'foreach-object', 'foreach', '%', 'sort-object', 'measure-object', 'measure', 'format-table', 'ft', 'format-list', 'fl', 'out-string', 'out-null'])
const PS_NET_WORDS = new Set(['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'test-connection', 'test-netconnection', 'resolve-dnsname', 'start-bitstransfer'])
const PS_COMMON_WORDS = new Set(['get-process', 'stop-process', 'start-process', 'get-date', 'get-command', 'get-help', 'get-member', 'get-service', 'get-variable', 'set-variable', 'remove-item', 'ri', 'del', 'rd', 'rmdir', 'clear-host', 'cls', 'convertto-json', 'convertfrom-json', 'convertto-csv', 'convertfrom-csv', 'import-csv', 'export-csv', 'import-module', 'join-path', 'split-path', 'compare-object', 'group-object', 'tee-object', 'new-object', 'write-error', 'write-warning', 'write-verbose', 'out-host', 'invoke-expression', 'iex', 'invoke-command', 'start-job', 'get-job', 'receive-job', 'wait-job', 'expand-archive', 'compress-archive', 'pwsh', 'powershell', 'cmd'])
const PS_KNOWN_WORDS = new Set([...PS_FILE_WORDS, ...PS_NEUTRAL_WORDS, ...PS_NET_WORDS, ...PS_COMMON_WORDS])

const BEFORE_AN_ARRAY = /(?:^|[\s;&|({])[A-Za-z_]\w*\+?=$/
const ARRAY_NAME_ROOM = 120

function pieces(line, deep, powershell, ends) {
  const out = []
  const open = [{ text: '', quote: '', close: '' }]
  const escape = powershell ? '`' : '\\'
  const cut = (reading, mark = '') => {
    out.push(reading.text)
    ends?.push(mark)
    reading.text = ''
  }
  let glued = false
  for (let i = 0; i < line.length; i++) {
    const top = open[open.length - 1]
    const c = line[i] ?? ''
    const next = line[i + 1] ?? ''
    const wasGlued = glued
    glued = false
    if (top.quote === "'") {
      top.text += c
      if (c === "'") top.quote = ''
      continue
    }
    if (deep && !powershell && c === '\\' && next === '`' && open.some(reading => reading.close === '`')) {
      cut(top)
      glued = true
      i++
      continue
    }
    if (c === '\\' && next === '\n' && !powershell) {
      top.text += ' '
      i++
      continue
    }
    if (c === escape || (c === '\\' && top.quote === '$')) {
      top.text += c + next
      glued = true
      i++
      continue
    }
    const inside = deep && c === '$' && next === '(' ? ')' : deep && c === '`' && !powershell && top.close !== '`' ? '`' : ''
    if (top.quote !== '') {
      if ((top.quote === '$' && c === "'") || (top.quote === '"' && c === '"')) top.quote = ''
      if (top.quote === '"' && inside !== '') {
        open.push({ text: '', quote: '', close: inside })
        if (inside === ')') i++
        top.text += ' '
      } else top.text += c
      continue
    }
    if (c === '"' || c === "'") {
      top.quote = c
      top.text += c
    } else if (c === '$' && next === "'" && !powershell) {
      top.quote = '$'
      top.text += "$'"
      i++
    } else if (c === '#' && !wasGlued && /^$|\s$/.test(top.text.slice(-1))) {
      while (i + 1 < line.length && line[i + 1] !== '\n') i++
    } else if (top.array !== undefined && c === '\n') top.text += ' '
    else if (top.array !== undefined && inside === '' && c === '(' && !deep) top.array++
    else if (top.array !== undefined && c === ')' && top.array > 0) top.array--
    else if (top.array !== undefined && c === ')') {
      if (deep) cut(top)
      open.pop()
      open[open.length - 1].text += ' '
    } else if (top.array !== undefined && (c === ';' || c === '|' || c === '&')) {
      open.pop()
      open[open.length - 1].text += `(${top.text}`
      i--
    } else if (c === '(' && inside === '' && !powershell && top.text.endsWith('=') && BEFORE_AN_ARRAY.test(top.text.slice(-ARRAY_NAME_ROOM))) {
      open.push({ text: '', quote: '', close: ')', array: 0 })
    } else if (c === '\n' || c === ';' || (c === '|' && line[i - 1] !== '>')) cut(top, c)
    else if (c === '&' && (next === '&' || !powershell)) {
      if (next !== '&' && (next === '>' || /[<>]/.test(line[i - 1] ?? ''))) top.text += c
      else cut(top, c)
    } else if (inside !== '' || (deep && (c === '(' || (powershell && c === '{')))) {
      open.push({ text: '', quote: '', close: inside === '`' ? '`' : c === '{' ? '}' : ')' })
      if (inside === ')') i++
      top.text += ' '
    } else if (deep && (c === ')' || (c === '`' && !powershell) || (c === '}' && powershell))) {
      cut(top)
      glued = true
      if (top.close === c && open.length > 1) open.pop()
    } else top.text += c
  }
  for (let n = open.length - 1; n > 0; n--) {
    const reading = open[n]
    if (reading.array === undefined) continue
    open[n - 1].text += `(${reading.text}`
    open.splice(n, 1)
  }
  for (const reading of open) out.push(reading.text)
  return out
}

const WORDS = /(?:\\[\s\S]|[^\s"'\\]|"(?:[^"\\]|\\[\s\S])*"?|'[^']*'?)+/g
const PS_WORDS = /(?:[^\s"']|"[^"]*"?|'[^']*'?)+/g

const closesMore = word => closedBy(word) > 0
const closedBy = word => {
  if (!word.endsWith(')')) return 0
  const bare = word.replace(/\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"?|'[^']*'?/g, '_')
  let last = 0
  while (last < bare.length && bare[bare.length - 1 - last] === ')') last++
  return Math.max(0, Math.min(last, bare.split(')').length - bare.split('(').length))
}

function segments(command, deep = false, constructs = false, powershell = false) {
  let subshells = 0
  let cases = 0
  let pattern = false
  const ends = []
  const follow = constructs && !deep
  const parts = pieces(command, deep, powershell, follow ? ends : undefined)
  const commandOf = (words, end) => {
    let at = 0
    let first
    for (;;) {
      const head = first ?? words[at] ?? ''
      if (BEFORE_A_COMMAND.has(head)) [at, first] = [start(words, at + 1), undefined]
      else if (head === 'function' && words.length - at > 2) [at, first] = [at + (words[at + 2] === '()' ? 3 : 2), undefined]
      else if (/^[A-Za-z_][\w.-]*\(\)$/.test(head) && words[at + 1] === '{') [at, first] = [at + 1, undefined]
      else if (/^[A-Za-z_][\w.-]*$/.test(head) && words[at + 1] === '()' && words[at + 2] === '{') [at, first] = [at + 2, undefined]
      else if (head.startsWith('(') && !head.startsWith('((')) {
        subshells++
        if (head.length > 1) first = head.slice(1)
        else [at, first] = [at + 1, undefined]
      } else break
    }
    let rest = first === undefined ? words.slice(at) : [first, ...words.slice(at + 1)]
    const head = rest[0] ?? ''
    if (follow && head === 'case') {
      cases++
      pattern = true
      const idx = rest.indexOf('in')
      return idx < 0 ? [] : patternThen(rest.slice(idx + 1), end)
    }
    if (follow && cases > 0 && head === 'esac') cases--
    rest = rest.flatMap(word => {
      const off = subshells > 0 ? Math.min(subshells, closedBy(word)) : 0
      subshells -= off
      const w = off > 0 ? word.slice(0, -off) : word
      return w === '' ? [] : [w]
    })
    return NO_COMMAND.has(rest[0] ?? '') ? [] : rest
  }
  const patternThen = (words, end) => {
    const rest = words[0] === 'in' ? words.slice(1) : words
    if (rest.length === 0) return []
    if (rest[0] === 'esac') {
      pattern = false
      return commandOf(rest, end)
    }
    const first = rest[0] ?? ''
    const own = first.startsWith('(') ? [first.slice(1), ...rest.slice(1)] : rest
    const close = own.findIndex(closesMore)
    if (close < 0 && end === '|') return []
    pattern = false
    return commandOf(close < 0 ? rest : own.slice(close + 1), end)
  }
  return parts
    .map((part, n) => {
      const words = part.match(powershell ? PS_WORDS : WORDS) ?? []
      const i = start(words)
      if (!constructs) return words.slice(i)
      if (follow && cases > 0) {
        if (words.length === 0 && n > 0 && ends[n - 1] === ';' && (ends[n] === ';' || ends[n] === '&')) pattern = true
        if (pattern) return patternThen(words.slice(i), ends[n] ?? '')
      }
      return commandOf(words.slice(i), ends[n] ?? '')
    })
    .filter(words => words.length > 0)
}

const base = (word = '') => {
  const name = slashes(word.replace(/["']/g, '')).split('/').pop() ?? word
  return /\.(?:exe|cmd|bat)$/i.test(name) ? name.replace(/\.(?:exe|cmd|bat)$/i, '').toLowerCase() : name
}

const stem = name => name.replace(/\.[a-z0-9]+$/i, '')
const named = (name, command) => {
  const s = stem(name)
  return s === command || (s.startsWith(command) && /^[-_.]/.test(s.slice(command.length)))
}

function memoryLabel(words, setup, anyCase = false) {
  const head = base(words[0])
  const isListed = anyCase ? setup.memoryCommands.some(c => c.toLowerCase() === head.toLowerCase()) : setup.memoryCommands.includes(head)
  if (!isListed) return stem(base(RUNNERS.has(head) && words[1] ? words[1] : words[0]))
  const sub = words[1] ?? ''
  if (setup.memorySubcommands.has(sub)) return sub
  return anyCase && setup.memorySubcommands.has(sub.toLowerCase()) ? sub.toLowerCase() : head
}

/** Auto-detect PowerShell commands when running through a generic shell tool on Windows. */
export function looksLikePowerShell(command) {
  return /(?:^|[;\n|&]\s*)(?:Get|Set|New|Remove|Invoke|Select|Where|ForEach|Format|Out|Write|Start|Stop|Test|Resolve|Expand|Compress|ConvertTo|ConvertFrom|Import|Export)-[A-Z]/i.test(command) ||
    /(?:^|[;\n|&]\s*)(?:gci|iwr|irm|sls|iex)\b/i.test(command) ||
    /\$env:/i.test(command)
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,18}$/
const VBOX_CMDS = new Set(['vboxmanage', 'virtualbox', 'virtualboxvm', 'vboxheadless', 'vboxsdl'])
const VBOX_VM_SUBS = new Set(['startvm', 'controlvm', 'showvminfo', 'modifyvm', 'guestcontrol', 'snapshot', 'unregistervm', 'clonevm', 'debugvm'])
const OTHER_VM_CMDS = new Set(['vagrant', 'qemu', 'qemu-system-x86_64', 'virsh', 'multipass', 'vmrun', 'utmctl'])
const CONTAINER_CMDS = new Set(['docker', 'podman', 'kubectl', 'helm', 'minikube'])
const SSH_TAKES = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w'])

function targetOfCommand(words, psMode, setup, nameOnly) {
  const rawHead = base(words[0] ?? '')
  const lower = rawHead.toLowerCase()
  const rest = words.slice(1).map(unquoted)

  if (VBOX_CMDS.has(lower)) {
    const sub = (rest[0] ?? '').toLowerCase()
    if (lower === 'vboxmanage' && VBOX_VM_SUBS.has(sub)) {
      const vm = rest.slice(1).find(w => !w.startsWith('-') && SAFE_NAME.test(w))
      if (vm) return { id: `vm:virtualbox:${vm.toLowerCase()}`, label: clean(`VBox: ${vm}`, 18), kind: 'vm' }
    }
    return { id: 'vm:virtualbox', label: 'VirtualBox', kind: 'vm' }
  }

  if (lower === 'wsl') {
    for (let i = 0; i < rest.length - 1; i++) {
      if (rest[i] === '-d' || rest[i] === '--distribution') {
        const distro = rest[i + 1] ?? ''
        if (SAFE_NAME.test(distro)) return { id: `vm:wsl:${distro.toLowerCase()}`, label: clean(`WSL: ${distro}`, 18), kind: 'vm' }
      }
    }
    return { id: 'vm:wsl', label: 'WSL', kind: 'vm' }
  }

  if (OTHER_VM_CMDS.has(lower) || lower.startsWith('qemu-')) {
    return { id: `vm:${lower}`, label: clean(rawHead, 18), kind: 'vm' }
  }

  if (CONTAINER_CMDS.has(lower)) {
    if (lower === 'docker' || lower === 'podman') {
      const args = pastFlags(rest, DOCKER_TAKES)
      const sub = (args[0] ?? '').toLowerCase()
      if (sub === 'exec' || sub === 'logs' || sub === 'inspect' || sub === 'restart' || sub === 'stop') {
        const ctr = args.slice(1).find(w => !w.startsWith('-') && SAFE_NAME.test(w))
        const title = lower === 'docker' ? 'Docker' : 'Podman'
        if (ctr) return { id: `ctr:${lower}:${ctr.toLowerCase()}`, label: clean(`${title}: ${ctr}`, 18), kind: 'container' }
      }
      return { id: `ctr:${lower}`, label: lower === 'docker' ? 'Docker' : 'Podman', kind: 'container' }
    }
    return { id: `ctr:${lower}`, label: clean(rawHead, 18), kind: 'container' }
  }

  if (lower === 'ssh' || lower === 'scp' || lower === 'sftp') {
    const args = pastFlags(rest, SSH_TAKES)
    const rawHost = args.find(w => !w.startsWith('-') && !w.includes('/'))
    const host = rawHost ? (rawHost.split('@').pop() ?? '').split(':')[0] : ''
    if (host && /^[A-Za-z0-9][A-Za-z0-9.-]{0,20}$/.test(host)) {
      return { id: `remote:${lower}:${host.toLowerCase()}`, label: clean(`${lower.toUpperCase()}: ${host}`, 18), kind: 'remote' }
    }
    return { id: `remote:${lower}`, label: lower.toUpperCase(), kind: 'remote' }
  }

  if (psMode && (PS_KNOWN_WORDS.has(lower) || lower === 'pwsh' || lower === 'powershell')) {
    if (PS_NET_WORDS.has(lower)) return { id: `prog:${lower}`, label: clean(rawHead, 18), kind: 'program' }
    return { id: 'prog:powershell', label: 'PowerShell', kind: 'program' }
  }

  const prog = nameOnly(words[0])
  return { id: `prog:${prog.toLowerCase()}`, label: clean(prog, 18), kind: 'program' }
}

function targetFromRun(run, psMode, setup, nameOnly) {
  const isNeutral = head => NEUTRAL_WORDS.has(head) || (psMode && PS_NEUTRAL_WORDS.has(head))
  const candidates = run
    .filter(w => w.length > 0 && !isNeutral(nameOnly(w[0]).toLowerCase()))
    .map(w => targetOfCommand(w, psMode, setup, nameOnly))
  const list = candidates.length > 0 ? candidates : run.filter(w => w.length > 0).map(w => targetOfCommand(w, psMode, setup, nameOnly))
  return (
    list.find(t => t.kind === 'vm') ??
    list.find(t => t.kind === 'container') ??
    list.find(t => t.kind === 'remote') ??
    list[0] ??
    { id: 'prog:shell', label: 'shell', kind: 'program' }
  )
}

export function classifyShell(command, description, setup, powershell = false) {
  const psMode = powershell || looksLikePowerShell(command)
  const name = word => (psMode ? base(word).toLowerCase() : base(word))
  const texts = new Set()
  const own = (words, ps = psMode) => {
    if (!ps) return words
    let rest = words
    const first = rest[0] ?? ''
    const ungrouped = () => {
      const bare = (rest[0] ?? '').replace(/^\(+/, '')
      if (bare !== (rest[0] ?? '')) rest = bare === '' ? rest.slice(1) : [bare, ...rest.slice(1)]
    }
    if (first.startsWith('$')) {
      const at = first.search(/[-+*/]?=/)
      if (at >= 0) {
        const value = first.slice(at).replace(/^[-+*/]?=/, '')
        rest = value === '' ? rest.slice(1) : [value, ...rest.slice(1)]
      } else if (/^[-+*/]?=$/.test(rest[1] ?? '')) rest = rest.slice(2)
      else if (/^[-+*/]?=/.test(rest[1] ?? '')) rest = [(rest[1] ?? '').replace(/^[-+*/]?=/, ''), ...rest.slice(2)]
      else return []
      ungrouped()
      if (rest[0] !== '&' && rest[0] !== '.' && !/^[A-Za-z][\w.:\\/-]*$/.test(rest[0] ?? '')) return []
    }
    ungrouped()
    if (rest[0] === '&' || rest[0] === '.') return rest.slice(1)
    if (/^[@{\[]/.test(rest[0] ?? '')) return []
    if (/^["']/.test(rest[0] ?? '')) texts.add(rest)
    return rest
  }

  const nameOnly = word => {
    const found = base(word ?? '')
    if (!/^[\p{L}\p{N}_][\p{L}\p{N}_.+-]*$/u.test(found)) return 'shell'
    const isKnown =
      KNOWN_WORDS.has(found) ||
      (psMode && (PS_KNOWN_WORDS.has(found.toLowerCase()) || KNOWN_WORDS.has(found.toLowerCase()))) ||
      setup.memoryCommands.some(c => named(name(found), c)) ||
      [...setup.commandStations.keys()].some(c => named(name(found), c))
    return isKnown ? found : 'shell'
  }

  let followed = 0
  let spent = false
  const inPowerShell = new Set()
  const commands = (words, deep = false, depth = 0, ps = psMode) => {
    const outer = unwrapped(words, name)
    const head = name(outer[0])
    if (ps) inPowerShell.add(outer)
    if (depth > 0 && ++followed > FOLLOWED) {
      spent = true
      return [outer]
    }
    if (!ps && depth < 3) {
      let line
      if (head === 'eval') line = outer.slice(1).map(unquoted).join(' ')
      else if (SHELLS.has(head)) line = handedLine(outer)
      if (line !== undefined) return segments(withoutHereDocuments(line).slice(0, READ), deep, true).flatMap(inner => commands(inner, deep, depth + 1))
    }
    if (depth < 3) {
      const shell = head.toLowerCase().replace(/\.exe$/, '')
      const handed = (line, isPs) =>
        segments(line.slice(0, READ), deep, false, isPs)
          .map(inner => own(inner, isPs))
          .filter(inner => inner.length > 0)
          .flatMap(inner => commands(inner, deep, depth + 1, isPs))
      const isText = word => /^["']/.test(word ?? '')
      if (ps && (shell === 'invoke-expression' || shell === 'iex')) {
        const text = outer.slice(1).map(w => w.replace(/^-command:/i, '')).find(w => !w.startsWith('-'))
        if (isText(text)) return [outer, ...handed(unquoted(text ?? ''), true)]
      }
      const onFlag = shell === 'pwsh' || shell === 'powershell' ? /^-(?:c|command|commandwithargs|cwa)(?::(.+))?$/is : shell === 'cmd' ? /^\/[ck](.+)?$/is : undefined
      const flag = onFlag === undefined ? -1 : outer.findIndex((w, i) => i > 0 && onFlag.test(w))
      const written = flag > 0 ? onFlag?.exec(outer[flag] ?? '')?.[1] : undefined
      if (flag > 0 && (written !== undefined || outer[flag + 1] !== undefined)) {
        const rest = written !== undefined ? [written, ...outer.slice(flag + 1)] : outer.slice(flag + 1)
        const isPs = shell !== 'cmd'
        return [outer, ...(isText(rest[0]) ? handed(unquoted(rest[0] ?? ''), isPs) : commands(own(rest, isPs), deep, depth + 1, isPs))]
      }
    }
    const all = [outer]
    if (head === 'find') {
      for (let i = 1; i < outer.length; i++) {
        if (!/^-(?:exec|execdir|ok|okdir)$/.test(outer[i] ?? '')) continue
        const tail = outer.slice(i + 1)
        const end = tail.findIndex(w => w === '\\;' || unquoted(w) === ';' || w === '+')
        all.push(...commands(end < 0 ? tail : tail.slice(0, end), deep, depth + 1))
        if (end < 0) break
        i += end + 1
      }
    }
    if (head === 'docker' && depth < 3) {
      let rest = pastFlags(outer.slice(1), DOCKER_TAKES)
      if (rest[0] === 'compose') rest = pastFlags(rest.slice(1), DOCKER_TAKES)
      if (rest[0] === 'container') rest = rest.slice(1)
      if (rest[0] === 'exec' || rest[0] === 'run') all.push(...commands(insideContainer(rest.slice(1)), deep, depth + 1))
    }
    return all.filter(c => c.length > 0)
  }

  const isNet = words => {
    let head = name(words[0])
    let rest = words.slice(1)
    if (NET_WORDS.has(head) || ((psMode || inPowerShell.has(words)) && PS_NET_WORDS.has(head.toLowerCase()))) return true
    if (/^(?:python[\d.]*|py)$/.test(head)) {
      const module = pythonModule(rest)
      if (module !== undefined && PY_MODULES.has(module[0])) [head, rest] = module
    }
    if (/^pip[\d.]+$/.test(head)) head = 'pip'
    const past = () => {
      if (head !== 'git' && head !== 'docker' && NET_SUBCOMMANDS[head] !== undefined) rest = pastFlags(rest, BEFORE_SUBCOMMAND[head] ?? NO_FLAGS)
    }
    past()
    if (head === 'uv' && rest[0] === 'pip') {
      head = 'pip'
      rest = rest.slice(1)
      past()
    }
    if (head === 'yarn' && rest.length === 0) return true
    if (head === 'git') rest = pastFlags(rest, GIT_TAKES)
    if (head === 'docker') {
      rest = pastFlags(rest, DOCKER_TAKES)
      if (rest[0] === 'compose') [head, rest] = ['docker compose', pastFlags(rest.slice(1), DOCKER_TAKES)]
    }
    if (head === 'npx' || head === 'bunx') return !rest.some(w => w === '--no-install' || w === '--no' || w === '--offline')
    if (head === 'go' && rest[0] === 'run') return rest.slice(1).some(w => !/^[-./]/.test(w) && /.@[\w.-]+$/.test(w))
    if (head === 'deno' && rest[0] === 'run') return rest.slice(1).some(w => /^["']?(?:https?:|npm:|jsr:)/.test(w))
    const subs = NET_SUBCOMMANDS[head]
    return subs !== undefined && (subs.has(rest[0] ?? '') || subs.has(`${rest[0] ?? ''} ${rest[1] ?? ''}`) || subs.has(`${rest[0] ?? ''} ${rest[1] ?? ''} ${rest[2] ?? ''}`))
  }

  const cut = { short: false }
  const whole = psMode ? command : withoutHereDocuments(command, cut)
  const read = whole.slice(0, READ)
  const isCutShort = cut.short || whole.length > READ
  const lines = segments(read, false, !psMode, psMode).map(words => own(words)).filter(words => words.length > 0)
  const label = description.trim() || (lines[0] !== undefined && texts.has(lines[0]) ? 'shell' : nameOnly(lines[0]?.[0]))
  const run = lines.flatMap(words => commands(words))

  const reaches = (left = () => false) => {
    followed = 0
    return segments(read, true, !psMode, psMode).map(words => own(words)).flatMap(words => commands(words, true)).some(words => !left(words) && isNet(words))
  }

  const written = cmd => (psMode ? cmd.toLowerCase() : cmd)
  const isMemory = words => {
    const head = name(words[0])
    const script = RUNNERS.has(head) && words[1] ? name(words[1]) : ''
    return setup.memoryCommands.some(c => named(head, written(c)) || named(script, written(c)))
  }
  const remembered = run.find(isMemory)
  const target = targetFromRun(run, psMode, setup, nameOnly)
  if (remembered !== undefined) {
    if (run.some(words => !isMemory(words) && isNet(words)) || reaches(isMemory)) return { station: 'web', label, target }
    return { station: 'memory', label: memoryLabel(remembered, setup, psMode), target: { id: `mem:${memoryLabel(remembered, setup, psMode)}`, label: clean(memoryLabel(remembered, setup, psMode), 18), kind: 'memory' } }
  }

  const placed = words => {
    const head = name(words[0])
    const script = RUNNERS.has(head) && words[1] ? name(words[1]) : ''
    for (const [cmd, station] of setup.commandStations) {
      if (named(head, written(cmd)) || named(script, written(cmd))) return station
    }
    return undefined
  }
  const chosen = run.map(placed).find(station => station !== undefined)
  if (chosen !== undefined) {
    const isPlaced = words => placed(words) !== undefined
    const elsewhere = run.some(words => !isPlaced(words) && isNet(words)) || reaches(isPlaced)
    return { station: elsewhere ? 'web' : chosen, label, target }
  }
  if (run.some(isNet) || reaches()) return { station: 'web', label, target }
  const isNeutral = head => NEUTRAL_WORDS.has(head) || (psMode && PS_NEUTRAL_WORDS.has(head))
  const isFile = head => FILE_WORDS.has(head) || (psMode && PS_FILE_WORDS.has(head))
  const real = run.filter(words => !isNeutral(name(words[0])))
  if (!spent && !isCutShort && real.length > 0 && real.every(words => isFile(name(words[0])))) {
    return { station: isMemoryPath(read, setup) ? 'memory' : 'files', label, target }
  }
  return { station: 'shell', label, target }
}
