# Gates

`npm run gates` (`scripts/gates.mjs`) roda todas as verificações sem parar na primeira falha. A saída termina com:

```
=== Violações (2) ===
G4 api/src/http/routes/stats.ts
G10 api/package.json left-pad
```

Cada linha traz o ID e o arquivo; dependência sem uso traz também o nome. O comando sai com 1 se houver
qualquer violação. Se uma ferramenta não conseguir rodar, isso também vira violação (`G4 api+web
(dependency-cruiser falhou)`): gate quebrado nunca passa em silêncio.

- `npm run gates -- --only G1,G2`: roda só as regras listadas.
- Se faltar `node_modules`, os gates rodam `npm ci` sozinhos. O Prisma Client é regenerado quando não bate com o schema.

## Regras

| ID | Regra | Ferramenta | Configuração |
|---|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` de cada pacote | `api/tsconfig.json`, `web/tsconfig.json` |
| G2 | Lint sem erro nem warning (variável/import sem uso, `any` explícito etc.) | ESLint + typescript-eslint, `--max-warnings 0` | `eslint.config.mjs` |
| G3 | Testes unitários `api/src/**/*.test.ts` passam | vitest | `api/vitest.config.mts` |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser | `.dependency-cruiser.cjs` |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | verificador próprio (AST TypeScript) | `scripts/gates/env-check.mjs` |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/` (nem só de tipo) | dependency-cruiser | `.dependency-cruiser.cjs` |
| G7 | `openai` só é importado em `api/src/integrations/` | dependency-cruiser | `.dependency-cruiser.cjs` |
| G8 | `web/` não importa nada de `api/` (nem só de tipo) | dependency-cruiser | `.dependency-cruiser.cjs` |
| G9 | Sem import circular em `api/src/` e `web/src/` | dependency-cruiser | `.dependency-cruiser.cjs` |
| G10 | Sem arquivo, export (inclusive tipo) ou dependência sem uso em `api/` e `web/` | knip, um por pacote | `api/knip.json`, `web/knip.json` |
| G11 | **Própria.** Sem endereço fixo fora de `config/` | verificador próprio (AST) | `scripts/gates/own-rules.mjs` |
| G12 | **Própria.** Teste unitário não toca banco | dependency-cruiser | `.dependency-cruiser.cjs` |
| G13 | **Própria.** Sem comentário de supressão | verificador próprio | `scripts/gates/own-rules.mjs` |

### Detalhes que importam

- **Imports só de tipo (G6, G8, G12).** O dependency-cruiser usa `tsPreCompilationDeps: true` e analisa o código
  antes da compilação. Assim, `import type`, `export type ... from` e `import('express').Request` contam como dependência.
- **Formas indiretas.** `require(...)`, `import()` dinâmico e `export * from` também contam (G4, G6, G7).
- **G5 e as várias formas de ler env.** O verificador lê a AST e acusa `process.env.X`, `process['env']`,
  `globalThis.process.env`, `const { env } = process`, `import { env } from 'node:process'`, apelidos de `process`,
  `import.meta.env`, `import.meta['env']` e `const { ... } = import.meta.env`.
- **Supressões.** O ESLint roda com `noInlineConfig` (comentário `eslint-disable` não tem efeito) e
  `ban-ts-comment` proíbe `@ts-ignore`, `@ts-expect-error` e `@ts-nocheck`. A G13 acusa até o comentário sem efeito.
- **Nenhum arquivo de `api/src/` ou `web/src/` fica fora das verificações.** Os únicos ignores são `node_modules`,
  `kit-gates/` e `blackbox/`, além das exceções que definem a regra (`config/` na G5 e na G11, `integrations/` na G7).
  O `argsIgnorePattern: '^_'` vale só para parâmetros obrigatórios pela assinatura, como o `_next` do error handler.

## Regras próprias

### G11: sem endereço fixo
- **Motivação.** O Balcão "achava que era a única cópia no mundo": porta 4000/5173 fixa, CORS `http://localhost:5173`,
  anexos em `/tmp/balcao/uploads` e front apontando para `localhost:4000`. Era isso que impedia duas worktrees de rodar ao mesmo tempo.
- **O que barra.** Strings (literais, templates, JSX) com `localhost:<porta>`, `127.0.0.1` ou `/tmp/` em `api/src/` e `web/src/`,
  fora de `api/src/config/` e `web/src/config/`. Comentários não contam.
- **Exemplos:** `kit-gates/violacoes/G11-a-porta-fixa-na-api` e `G11-b-tmp-fixo-no-front`.

### G12: teste unitário não toca banco
- **Motivação.** A G3 e o README prometem testes unitários sem banco. `repositories/prisma.ts` exige `DATABASE_URL`, e
  `container.ts` instancia os repositórios reais. Um teste que importa algum deles quebra fora do ambiente ou passa a depender do banco.
- **O que barra.** Em `api/src/**/*.test.ts`, import (inclusive de tipo) de `@prisma/client`, `api/src/repositories/prisma.ts` ou `api/src/container.ts`.
- **Exemplos:** `kit-gates/violacoes/G12-a-teste-com-prisma` e `G12-b-teste-com-container`.

### G13: sem comentário de supressão
- **Motivação.** Um incidente real (ver `docs/incidentes.md`): um agente deixou um `// eslint-disable-next-line`.
  Como o ESLint ignora esses comentários (`noInlineConfig`), os gates passavam, mas o comentário é supressão proibida.
- **O que barra.** Qualquer linha com `eslint-disable`, `@ts-ignore`, `@ts-expect-error` ou `@ts-nocheck` em `api/src/` e `web/src/`.
- **Exemplos:** `kit-gates/violacoes/G13-a-eslint-disable` e `G13-b-ts-ignore`.

### Como aplicar os exemplos das regras próprias

Os exemplos usam o formato do `kit-gates/` (arquivos `.modelo`, que nenhuma ferramenta analisa). Com o `git status` limpo:

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
bash kit-gates/verificar.sh . "npm run gates" G13
```

O kit planta cada violação, roda os gates, confere a linha `<ID> <arquivo>` e desfaz tudo; o resultado esperado é `barrada`.
Para ver a falha à mão, copie o `.modelo` para o caminho dele sem a extensão (ex.:
`cp kit-gates/violacoes/G11-a-porta-fixa-na-api/arquivos/api/src/services/link-painel.ts.modelo api/src/services/link-painel.ts`),
rode `npm run gates` e apague o arquivo depois.

## Hook de pre-commit

O `.githooks/pre-commit` roda `node scripts/gates.mjs --only G1,G2,G13` (tipo, lint e supressão) e bloqueia o commit se
falhar. O `npm run up` ativa o hook com `git config core.hooksPath .githooks`.

## Testando os gates

- `bash kit-gates/verificar.sh . "npm run gates"` planta as violações do kit (G1 a G10 e as próprias, G11 a G13), uma de cada vez.
- Rode o kit sempre que mexer na configuração de uma ferramenta: uma opção errada pode desligar uma regra sem aviso.
