#!/usr/bin/env node
// Ambiente local do Balcão, uma instância por cópia do repositório (clone ou worktree).
//
//   node scripts/balcao.mjs up      sobe Postgres, migrations, seed, API, worker e front (idempotente)
//   node scripts/balcao.mjs down    derruba só o que a subida DESTA cópia iniciou (--limpar apaga o banco)
//   node scripts/balcao.mjs info    mostra endereços, banco e pasta de anexos desta cópia
//
// Só usa Node e Docker. O estado de cada cópia fica em .balcao/ (ignorado pelo Git).
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
const ID = createHash('sha1').update(ROOT).digest('hex').slice(0, 8)
const PROJECT = `balcao-${ID}`
const STATE_DIR = path.join(ROOT, '.balcao')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const LOG_DIR = path.join(STATE_DIR, 'logs')
const UPLOAD_DIR = path.join(STATE_DIR, 'uploads')
const API_DIR = path.join(ROOT, 'api')
const WEB_DIR = path.join(ROOT, 'web')
const IS_WIN = process.platform === 'win32'

const TSX = path.join(API_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs')
const PRISMA = path.join(API_DIR, 'node_modules', 'prisma', 'build', 'index.js')
const VITE = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js')

// ---------- utilidades ----------

function log(msg) {
  console.log(`[balcao] ${msg}`)
}

function fail(msg) {
  console.error(`\n[balcao] ERRO: ${msg}`)
  process.exit(1)
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n')
}

// Roda um comando e falha com a saída dele se der erro.
function run(cmd, args, opts = {}) {
  // npm é um .cmd no Windows e só roda via shell; os argumentos usados aqui são fixos.
  const viaShell = IS_WIN && cmd === 'npm'
  const res = spawnSync(viaShell ? [cmd, ...args].join(' ') : cmd, viaShell ? [] : args, {
    cwd: opts.cwd || ROOT,
    env: { ...process.env, ...opts.env },
    encoding: 'utf8',
    shell: viaShell,
    stdio: opts.inherit ? 'inherit' : 'pipe',
  })
  if (res.error) fail(`${cmd} ${args.join(' ')}: ${res.error.message}`)
  if (res.status !== 0 && !opts.allowFail) {
    fail(`${cmd} ${args.join(' ')} saiu com código ${res.status}\n${res.stdout || ''}${res.stderr || ''}`)
  }
  return res
}

function compose(args, opts = {}) {
  return run('docker', ['compose', '-p', PROJECT, '-f', path.join(ROOT, 'docker-compose.yml'), ...args], opts)
}

function isAlive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

// Mata a árvore inteira de um processo que ESTA cópia iniciou (nunca por nome).
function killTree(pid) {
  if (!isAlive(pid)) return
  if (IS_WIN) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-pid, 'SIGTERM') // grupo de processos (spawn com detached)
  } catch {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* já saiu */
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitDead(pids, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end && pids.some(isAlive)) await sleep(200)
  for (const pid of pids.filter(isAlive)) {
    try {
      process.kill(IS_WIN ? pid : -pid, 'SIGKILL')
    } catch {
      /* já saiu */
    }
  }
}

function canListen(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', (err) => resolve(err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT'))
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)))
  })
}

function somethingAnswers(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' })
    sock.setTimeout(300)
    sock.once('connect', () => {
      sock.destroy()
      resolve(true)
    })
    sock.once('timeout', () => {
      sock.destroy()
      resolve(false)
    })
    sock.once('error', () => resolve(false))
  })
}

async function isPortFree(port) {
  if (await somethingAnswers(port)) return false
  return (await canListen(port, '0.0.0.0')) && (await canListen(port, '::'))
}

// Porta derivada do id da cópia (estável entre subidas), pulando as ocupadas e as já escolhidas.
async function pickPort(base, preferred, taken) {
  if (preferred && !taken.includes(preferred) && (await isPortFree(preferred))) return preferred
  const offset = parseInt(ID.slice(0, 4), 16) % 400
  for (let i = 0; i < 400; i++) {
    const port = base + ((offset + i * 7) % 400) * 2
    if (!taken.includes(port) && (await isPortFree(port))) return port
  }
  fail(`nenhuma porta livre perto de ${base}`)
}

async function waitHttp(url, timeoutMs, logFiles) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (res.ok) return
    } catch {
      /* ainda subindo */
    }
    await sleep(500)
  }
  const tails = logFiles
    .map((f) => `--- ${path.relative(ROOT, f)}\n${fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').slice(-20).join('\n') : '(vazio)'}`)
    .join('\n')
  fail(`${url} não respondeu em ${timeoutMs / 1000}s.\n${tails}`)
}

// Lê/escreve arquivos KEY=VALUE preservando as chaves que o harness não controla.
function parseEnvFile(file) {
  const out = {}
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

function writeEnvFile(file, values, header) {
  const body = Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
  fs.writeFileSync(file, `# ${header}\n${body}\n`)
}

// npm ci (respeita o lockfile) só quando o lockfile mudou desde a última instalação.
function installDeps(dir) {
  const lock = path.join(dir, 'package-lock.json')
  if (!fs.existsSync(lock)) return
  const hash = createHash('sha1').update(fs.readFileSync(lock)).digest('hex')
  const stamp = path.join(dir, 'node_modules', '.balcao-lock-hash')
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === hash) return
  log(`instalando dependências em ${path.relative(ROOT, dir) || '.'} (npm ci)...`)
  run('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir })
  fs.writeFileSync(stamp, hash + '\n')
}

function startDetached(name, args, cwd, env) {
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const logFile = path.join(LOG_DIR, `${name}.log`)
  // Acumula (não sobrescreve): se um processo morrer, a próxima subida não apaga o motivo.
  const fd = fs.openSync(logFile, 'a')
  fs.writeSync(fd, `\n===== ${new Date().toISOString()} subida: ${name} =====\n`)
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  })
  child.unref()
  fs.closeSync(fd)
  return { pid: child.pid, logFile }
}

async function stopProcesses(state) {
  const pids = Object.values(state.pids || {}).filter(Boolean)
  if (pids.length === 0) return
  for (const pid of pids) killTree(pid)
  await waitDead(pids)
  state.pids = {}
  writeState(state)
}

function dbRunning() {
  const res = compose(['ps', '--status', 'running', '-q', 'db'], { allowFail: true })
  return res.status === 0 && res.stdout.trim() !== ''
}

function printInfo(state) {
  const p = state.ports || {}
  console.log(`
Balcão no ar (cópia ${ID}, ${ROOT})
  API ............ http://localhost:${p.api}   (saúde: http://localhost:${p.api}/api/health)
  Front .......... http://localhost:${p.web}
  Banco .......... postgresql://balcao:balcao@localhost:${p.db}/balcao   (container do projeto compose ${PROJECT})
  Anexos ......... ${UPLOAD_DIR}
  Logs ........... ${LOG_DIR}
  IA ............. ${state.aiMode || 'fake'}
Derrubar esta cópia: npm run down`)
}

// ---------- comandos ----------

async function up() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 22) fail(`Node ${process.versions.node}; o Balcão precisa do Node 22 ou superior.`)
  if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) fail('Docker não responde. Inicie o Docker e rode de novo.')

  const state = readState()
  state.id = ID
  state.root = ROOT

  // 1. Processos de uma subida anterior desta cópia saem antes (subir de novo = reiniciar).
  await stopProcesses(state)

  // 2. Portas: reaproveita as desta cópia; senão escolhe livres a partir do id.
  const ports = state.ports || {}
  const taken = []
  ports.db = dbRunning() && ports.db ? ports.db : await pickPort(15432, ports.db, taken)
  taken.push(ports.db)
  ports.api = await pickPort(14000, ports.api, taken)
  taken.push(ports.api)
  ports.web = await pickPort(15173, ports.web, taken)
  state.ports = ports
  writeState(state)

  const apiUrl = `http://localhost:${ports.api}`
  const webUrl = `http://localhost:${ports.web}`
  const databaseUrl = `postgresql://balcao:balcao@localhost:${ports.db}/balcao`
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })

  // 3. Configuração da cópia (api/.env e web/.env.local), mantendo o que não é do harness.
  const apiEnv = {
    ...parseEnvFile(path.join(API_DIR, '.env.example')),
    ...parseEnvFile(path.join(API_DIR, '.env')),
    DATABASE_URL: databaseUrl,
    DATABASE_URL_TEST: `postgresql://balcao:balcao@localhost:${ports.db}/balcao_test`,
    PORT: String(ports.api),
    UPLOAD_DIR,
    CORS_ORIGIN: webUrl,
  }
  if (!apiEnv.AI_MODE) apiEnv.AI_MODE = 'fake'
  writeEnvFile(path.join(API_DIR, '.env'), apiEnv, 'Gerado por `npm run up` para esta cópia. Portas, banco e anexos são reescritos a cada subida.')
  writeEnvFile(path.join(WEB_DIR, '.env.local'), { VITE_API_URL: apiUrl, VITE_PORT: String(ports.web) }, 'Gerado por `npm run up` para esta cópia.')
  state.aiMode = apiEnv.AI_MODE

  // 4. Dependências.
  installDeps(ROOT)
  installDeps(API_DIR)
  installDeps(WEB_DIR)

  // Hook de pre-commit (tipo, lint e supressão) ativo em todo clone/worktree que subiu.
  if (run('git', ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).status === 0) {
    run('git', ['config', 'core.hooksPath', '.githooks'])
  }

  // 5. Postgres desta cópia.
  log(`subindo o Postgres (projeto ${PROJECT}, porta ${ports.db})...`)
  compose(['up', '-d', '--wait'], { env: { BALCAO_DB_PORT: String(ports.db) } })

  // 6. Prisma: client, migrations e seed idempotente.
  const dbEnv = { DATABASE_URL: databaseUrl }
  log('gerando o Prisma Client e aplicando as migrations...')
  run(process.execPath, [PRISMA, 'generate'], { cwd: API_DIR, env: dbEnv })
  run(process.execPath, [PRISMA, 'migrate', 'deploy'], { cwd: API_DIR, env: dbEnv })
  log('carregando a seed...')
  const seed = run(process.execPath, [TSX, '--env-file=.env', 'prisma/seed.ts'], { cwd: API_DIR })
  log(seed.stdout.trim().split('\n').pop())

  // 7. API, worker e front, cada um no seu processo, com log em .balcao/logs.
  log('subindo API, worker e front...')
  const api = startDetached('api', [TSX, 'watch', '--env-file=.env', 'src/main.ts'], API_DIR)
  const worker = startDetached('worker', [TSX, '--env-file=.env', 'src/jobs/triage-worker.ts'], API_DIR)
  const web = startDetached('web', [VITE], WEB_DIR)
  state.pids = { api: api.pid, worker: worker.pid, web: web.pid }
  writeState(state)

  await waitHttp(`${apiUrl}/api/health`, 60000, [api.logFile])
  await waitHttp(webUrl, 60000, [web.logFile])
  await sleep(500)
  if (!isAlive(worker.pid)) fail(`o worker caiu. Veja ${path.relative(ROOT, worker.logFile)}`)

  printInfo(state)
}

async function down() {
  const limpar = process.argv.includes('--limpar')
  const state = readState()
  log(`derrubando a cópia ${ID}...`)
  await stopProcesses(state)
  compose(limpar ? ['down', '-v'] : ['down'], { inherit: true })
  log(limpar ? 'processos, container e volume do banco removidos.' : 'processos e container parados (os dados do banco ficam no volume; use --limpar para apagar).')
}

function info() {
  const state = readState()
  if (!state.ports) fail('esta cópia ainda não subiu. Rode: npm run up')
  printInfo(state)
  const procs = Object.entries(state.pids || {}).map(([k, pid]) => (isAlive(pid) ? `${k}=no ar` : `${k}=PARADO (veja .balcao/logs/${k}.log)`))
  console.log(`  Processos ...... ${procs.join(', ') || 'parados'}`)
}

const cmd = process.argv[2]
const commands = { up, down, info }
if (!commands[cmd]) {
  console.error('Uso: node scripts/balcao.mjs <up|down|info> [--limpar]')
  process.exit(2)
}
await commands[cmd]()
