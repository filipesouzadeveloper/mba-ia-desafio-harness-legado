// G5: variável de ambiente só é lida na pasta config/ de cada lado.
//   api/src: process.env só em api/src/config/      web/src: import.meta.env só em web/src/config/
// Analisa a AST (TypeScript), então pega também process['env'], globalThis.process.env,
// const { env } = process, import { env } from 'node:process', apelidos de process e import.meta['env'].
// Uso: node scripts/gates/env-check.mjs <raiz>   → imprime "G5 <arquivo>:<linha> <trecho>" por ocorrência.
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = path.resolve(process.argv[2] || '.')
const TREES = [
  { dir: 'api/src', allowed: 'api/src/config/' },
  { dir: 'web/src', allowed: 'web/src/config/' },
]
const EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const PROCESS_MODULES = new Set(['process', 'node:process'])
const GLOBAL_OBJECTS = new Set(['globalThis', 'global', 'window', 'self'])

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(full, out)
    } else if (EXT.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

function propName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text
  return undefined
}

function check(file) {
  const text = fs.readFileSync(file, 'utf8')
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const processAliases = new Set(['process'])
  const hits = []
  const hit = (node) => hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, code: node.getText(sf).slice(0, 60) })

  const isRequireOfProcess = (n) =>
    n && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'require' && n.arguments.length === 1 &&
    ts.isStringLiteralLike(n.arguments[0]) && PROCESS_MODULES.has(n.arguments[0].text)

  // expressão que representa o objeto process (process, globalThis.process, apelido, require('process'))
  const isProcess = (n) => {
    if (!n) return false
    n = ts.isParenthesizedExpression(n) ? n.expression : n
    if (ts.isIdentifier(n)) return processAliases.has(n.text)
    if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && propName(n) === 'process') {
      return ts.isIdentifier(n.expression) && GLOBAL_OBJECTS.has(n.expression.text)
    }
    return isRequireOfProcess(n)
  }
  const isImportMeta = (n) => n && ts.isMetaProperty(n) && n.keywordToken === ts.SyntaxKind.ImportKeyword && n.name.text === 'meta'

  // 1ª passada: apelidos de process (import process from 'node:process', import * as p, const p = process)
  const collect = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier) && PROCESS_MODULES.has(node.moduleSpecifier.text)) {
      const clause = node.importClause
      if (clause?.name) processAliases.add(clause.name.text)
      const nb = clause?.namedBindings
      if (nb && ts.isNamespaceImport(nb)) processAliases.add(nb.name.text)
      if (nb && ts.isNamedImports(nb)) {
        for (const el of nb.elements) {
          if ((el.propertyName?.text ?? el.name.text) === 'env') hit(el)
          if ((el.propertyName?.text ?? el.name.text) === 'default') processAliases.add(el.name.text)
        }
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && isProcess(node.initializer)) {
      processAliases.add(node.name.text)
    }
    ts.forEachChild(node, collect)
  }
  collect(sf)

  // 2ª passada: leituras de env
  const visit = (node) => {
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && propName(node) === 'env') {
      if (isProcess(node.expression) || isImportMeta(node.expression)) hit(node)
    }
    // const { env } = process  |  const { env: e } = import.meta
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && (isProcess(node.initializer) || isImportMeta(node.initializer))) {
      for (const el of node.name.elements) {
        const key = el.propertyName ? el.propertyName.getText(sf).replace(/['"`]/g, '') : el.name.getText(sf)
        if (key === 'env') hit(el)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return hits
}

let total = 0
for (const tree of TREES) {
  for (const file of walk(path.join(ROOT, tree.dir))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/')
    if (rel.startsWith(tree.allowed)) continue
    for (const h of check(file)) {
      total++
      console.log(`G5 ${rel}:${h.line} ${h.code}`)
    }
  }
}
process.exit(total > 0 ? 1 : 0)
