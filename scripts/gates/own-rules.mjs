// Regras próprias do Balcão que não são de dependência (a G12 está no .dependency-cruiser.cjs).
//
//   G11  Sem endereço fixo: string com localhost:<porta>, 127.0.0.1 ou /tmp/ em api/src e web/src,
//        fora de api/src/config/ e web/src/config/. Endereço fixo é o que impedia duas worktrees
//        de rodarem juntas (porta 4000/5173, CORS localhost:5173, anexos em /tmp/balcao/uploads).
//   G13  Sem comentário de supressão (eslint-disable, @ts-ignore, @ts-expect-error, @ts-nocheck) em
//        api/src e web/src. Violação se corrige, não se esconde; o ESLint já ignora esses comentários
//        (noInlineConfig), então um deles só serviria para enganar quem lê.
//
// Uso: node scripts/gates/own-rules.mjs <raiz>   → imprime "<ID> <arquivo>:<linha> <trecho>" por ocorrência.
// Motivação e exemplos de violação: docs/gates.md
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = path.resolve(process.argv[2] || '.')
const TREES = [
  { dir: 'api/src', config: 'api/src/config/' },
  { dir: 'web/src', config: 'web/src/config/' },
]
const EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const FIXED_ADDRESS = /localhost:\d+|127\.0\.0\.1|\/tmp\//
const SUPPRESSION = /eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck/

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(full, out)
    } else if (EXT.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function fixedAddresses(file, text) {
  const kind = /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const hits = []
  const visit = (node) => {
    const isString =
      ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)
    if (isString && FIXED_ADDRESS.test(node.text)) {
      hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, code: node.getText(sf).slice(0, 60) })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return hits
}

let total = 0
const report = (id, rel, line, code) => {
  total++
  console.log(`${id} ${rel}:${line} ${code.trim()}`)
}

for (const tree of TREES) {
  for (const file of walk(path.join(ROOT, tree.dir))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/')
    const text = fs.readFileSync(file, 'utf8')

    text.split('\n').forEach((line, i) => {
      if (SUPPRESSION.test(line)) report('G13', rel, i + 1, line.slice(0, 60))
    })

    if (!rel.startsWith(tree.config)) {
      for (const h of fixedAddresses(file, text)) report('G11', rel, h.line, h.code)
    }
  }
}
process.exit(total > 0 ? 1 : 0)
