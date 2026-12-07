#!/usr/bin/env node
// Gates do Balcão: roda TODAS as verificações (não para na primeira falha) e termina com a lista
// de violações, uma por linha: "<ID> <arquivo>" (dependência sem uso: "<ID> <package.json> <nome>").
// Sai com 1 se houver qualquer violação, inclusive ferramenta que não conseguiu rodar.
//
//   node scripts/gates.mjs                 todas as regras
//   node scripts/gates.mjs --only G1,G2    só as regras listadas (o hook de pre-commit usa isto)
//
// Regras e ferramentas: docs/gates.md
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IS_WIN = process.platform === 'win32'
const onlyArg = process.argv.find((a) => a.startsWith('--only'))
const ONLY = onlyArg
  ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : process.argv[process.argv.indexOf(onlyArg) + 1] || '').split(',').map((s) => s.trim().toUpperCase()))
  : null

const violations = [] // { id, target }
const add = (id, target) => violations.push({ id, target })
const rel = (p) => path.relative(ROOT, path.resolve(ROOT, p)).split(path.sep).join('/')
const wanted = (...ids) => !ONLY || ids.some((id) => ONLY.has(id))

// ---------- utilidades ----------

// Caminho do executável de um pacote instalado em <pkgDir>/node_modules (ou na raiz).
function bin(pkgDir, pkg, name) {
  const candidates = [path.join(ROOT, pkgDir, 'node_modules', pkg, 'package.json'), path.join(ROOT, 'node_modules', pkg, 'package.json')]
  const pkgJson = candidates.find((c) => fs.existsSync(c))
  if (!pkgJson) throw new Error(`${pkg} não está instalado em ${pkgDir}/node_modules (rode npm run up)`)
  const meta = JSON.parse(fs.readFileSync(pkgJson, 'utf8'))
  const b = typeof meta.bin === 'string' ? meta.bin : meta.bin[name || pkg]
  return path.join(path.dirname(pkgJson), b)
}

function node(script, args, cwd = ROOT) {
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
  })
  return { code: res.status ?? 1, out: (res.stdout || '') + (res.stderr || ''), stdout: res.stdout || '', stderr: res.stderr || '' }
}

function section(title, res, summary) {
  console.log(`\n=== ${title} ${res.code === 0 ? 'ok' : 'FALHOU'}${summary ? ` (${summary})` : ''}`)
}

function show(text, max = 40) {
  const lines = text.trim().split('\n').filter(Boolean)
  if (lines.length) console.log(lines.slice(0, max).join('\n') + (lines.length > max ? `\n... (+${lines.length - max} linhas)` : ''))
}

// Garante dependências instaladas (gates num clone novo, antes do primeiro `npm run up`).
function ensureDeps() {
  for (const dir of ['.', 'api', 'web']) {
    if (fs.existsSync(path.join(ROOT, dir, 'node_modules'))) continue
    console.log(`[gates] instalando dependências em ${dir} (npm ci)...`)
    const r = spawnSync(IS_WIN ? 'npm ci --no-audit --no-fund --loglevel=error' : 'npm', IS_WIN ? [] : ['ci', '--no-audit', '--no-fund', '--loglevel=error'], {
      cwd: path.join(ROOT, dir),
      stdio: 'inherit',
      shell: IS_WIN,
    })
    if (r.status !== 0) {
      console.error(`[gates] npm ci falhou em ${dir}`)
      process.exit(1)
    }
  }
  // Depois de um `npm ci`, o @prisma/client fica com um client vazio (stub, sem schema.prisma) e o G1
  // acusaria erros de tipo falsos nos repositórios. Regenera se o client não foi gerado do schema atual.
  const generated = path.join(ROOT, 'api/node_modules/.prisma/client/schema.prisma')
  const schema = fs.readFileSync(path.join(ROOT, 'api/prisma/schema.prisma'), 'utf8')
  if (!fs.existsSync(generated) || fs.readFileSync(generated, 'utf8') !== schema) {
    console.log('[gates] gerando o Prisma Client (prisma generate)...')
    const r = node(bin('api', 'prisma'), ['generate'], path.join(ROOT, 'api'))
    if (r.code !== 0) console.log(r.out)
  }
}

// ---------- verificações ----------

function g1() {
  for (const pkg of ['api', 'web']) {
    const res = node(bin(pkg, 'typescript', 'tsc'), ['--noEmit', '--pretty', 'false', '-p', `${pkg}/tsconfig.json`])
    const files = new Set()
    for (const line of res.out.split('\n')) {
      const m = line.match(/^(.+?)\(\d+,\d+\): error TS\d+/)
      if (m) files.add(rel(m[1]))
    }
    section(`G1 tipos (${pkg})`, res, files.size ? `${files.size} arquivo(s)` : '')
    if (res.code !== 0) show(res.out)
    files.forEach((f) => add('G1', f))
    if (res.code !== 0 && files.size === 0) add('G1', `${pkg} (tsc falhou sem apontar arquivo)`)
  }
}

function g2() {
  const res = node(bin('.', 'eslint'), ['api', 'web', '--max-warnings', '0', '-f', 'json'])
  let results = []
  try {
    results = JSON.parse(res.stdout)
  } catch {
    /* tratado abaixo */
  }
  const bad = results.filter((r) => r.errorCount + r.warningCount > 0)
  section('G2 lint (api, web)', res, bad.length ? `${bad.length} arquivo(s)` : '')
  for (const r of bad) {
    const f = rel(r.filePath)
    for (const m of r.messages.slice(0, 5)) console.log(`${f}:${m.line} ${m.ruleId || ''} ${m.message}`)
    add('G2', f)
  }
  if (res.code !== 0 && bad.length === 0) {
    show(res.stderr || res.out)
    add('G2', 'api+web (eslint falhou sem apontar arquivo)')
  }
}

function g3() {
  const out = path.join(os.tmpdir(), `balcao-vitest-${process.pid}.json`)
  const res = node(bin('api', 'vitest'), ['run', '--reporter=json', `--outputFile=${out}`], path.join(ROOT, 'api'))
  let report = null
  try {
    report = JSON.parse(fs.readFileSync(out, 'utf8'))
    fs.rmSync(out, { force: true })
  } catch {
    /* tratado abaixo */
  }
  const failed = (report?.testResults || []).filter((t) => t.status !== 'passed')
  section('G3 testes unitários (api)', res, report ? `${report.numPassedTests}/${report.numTotalTests} passaram` : '')
  for (const t of failed) {
    const f = rel(t.name)
    console.log(`${f}: ${(t.message || t.assertionResults?.filter((a) => a.status === 'failed').map((a) => a.fullName).join('; ') || 'falhou').split('\n')[0]}`)
    add('G3', f)
  }
  if (res.code !== 0 && failed.length === 0) {
    show(res.out)
    add('G3', 'api (vitest falhou sem apontar arquivo)')
  }
}

function g5() {
  const res = node(path.join(ROOT, 'scripts/gates/env-check.mjs'), [ROOT])
  const hits = res.stdout.split('\n').filter((l) => l.startsWith('G5 '))
  section('G5 variáveis de ambiente só em config/', res, hits.length ? `${hits.length} ocorrência(s)` : '')
  show(res.out)
  for (const h of hits) add('G5', h.slice(3).split(':')[0])
  if (res.code !== 0 && hits.length === 0) add('G5', 'api+web (verificador falhou)')
}

function depcruise() {
  const ids = ['G4', 'G6', 'G7', 'G8', 'G9', 'G12'].filter((id) => wanted(id))
  const targets = ['api/src', 'web/src', 'web/vite.config.ts'].filter((t) => fs.existsSync(path.join(ROOT, t)))
  const res = node(bin('.', 'dependency-cruiser', 'depcruise'), [...targets, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'])
  let report = null
  try {
    report = JSON.parse(res.stdout)
  } catch {
    /* tratado abaixo */
  }
  const found = (report?.summary?.violations || []).filter((v) => ids.includes(v.rule.name))
  section(`${ids.join('/')} dependências e camadas`, { code: found.length || !report ? 1 : 0 }, found.length ? `${found.length} violação(ões)` : '')
  for (const v of found) {
    const chain = v.cycle?.length ? v.cycle.map((c) => c.name || c).join(' -> ') : v.to
    console.log(`${v.rule.name} ${v.from} -> ${chain}`)
    add(v.rule.name, v.from)
    // num ciclo, todos os arquivos participam
    for (const c of v.cycle || []) add(v.rule.name, c.name || c)
  }
  if (!report) {
    show(res.out)
    ids.forEach((id) => add(id, 'api+web (dependency-cruiser falhou)'))
  }
}

function ownRules() {
  const ids = ['G11', 'G13'].filter((id) => wanted(id))
  const res = node(path.join(ROOT, 'scripts/gates/own-rules.mjs'), [ROOT])
  const hits = res.stdout.split('\n').filter((l) => ids.some((id) => l.startsWith(`${id} `)))
  section(`${ids.join('/')} regras próprias (endereço fixo, supressão)`, res, hits.length ? `${hits.length} ocorrência(s)` : '')
  show(hits.join('\n'))
  for (const h of hits) {
    const [id, where] = h.split(' ')
    add(id, where.split(':')[0])
  }
  if (res.code !== 0 && hits.length === 0) {
    show(res.out)
    ids.forEach((id) => add(id, 'api+web (verificador falhou)'))
  }
}

const DEP_KEYS = new Set(['dependencies', 'devDependencies', 'optionalPeerDependencies', 'unlisted', 'binaries', 'unresolved', 'catalog'])

function g10() {
  for (const pkg of ['api', 'web']) {
    const res = node(bin('.', 'knip'), ['--directory', pkg, '--reporter', 'json', '--no-progress', '--no-config-hints'])
    let report = null
    try {
      report = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')))
    } catch {
      /* tratado abaixo */
    }
    const lines = []
    for (const issue of report?.issues || []) {
      const file = `${pkg}/${issue.file}`
      for (const [key, items] of Object.entries(issue)) {
        if (!Array.isArray(items) || items.length === 0) continue
        for (const item of items) {
          const name = item.name || ''
          if (DEP_KEYS.has(key)) {
            lines.push(`[${key}] ${file} ${name}`)
            add('G10', `${file} ${name}`)
          } else {
            lines.push(`[${key}] ${file}${name && key !== 'files' ? ` ${name}` : ''}`)
            add('G10', file)
          }
        }
      }
    }
    section(`G10 código e dependências sem uso (${pkg})`, { code: lines.length || !report ? 1 : 0 }, lines.length ? `${lines.length} item(ns)` : '')
    show(lines.join('\n'))
    if (!report) {
      show(res.out)
      add('G10', `${pkg} (knip falhou)`)
    }
  }
}

// ---------- execução ----------

ensureDeps()
const checks = [
  ['G1', g1],
  ['G2', g2],
  ['G3', g3],
  ['G5', g5],
  [['G4', 'G6', 'G7', 'G8', 'G9', 'G12'], depcruise],
  ['G10', g10],
  [['G11', 'G13'], ownRules],
]
for (const [ids, fn] of checks) {
  if (!wanted(...[].concat(ids))) continue
  try {
    fn()
  } catch (err) {
    console.log(`\n=== ${[].concat(ids).join('/')} ERRO ao rodar: ${err.message}`)
    ;[].concat(ids).forEach((id) => add(id, `(erro ao rodar a verificação: ${err.message.split('\n')[0]})`))
  }
}

const order = (id) => Number(id.slice(1))
const unique = [...new Map(violations.map((v) => [`${v.id} ${v.target}`, v])).values()].sort(
  (a, b) => order(a.id) - order(b.id) || a.target.localeCompare(b.target),
)
console.log(`\n=== Violações (${unique.length}) ===`)
for (const v of unique) console.log(`${v.id} ${v.target}`)
if (unique.length === 0) console.log('nenhuma: todos os gates passaram.')
process.exit(unique.length ? 1 : 0)
