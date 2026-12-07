# Registro de incidentes

Erros reais dos agentes que trabalharam no harness (Claude Code). Cada entrada traz o que aconteceu, qual mudança no
harness impede a repetição e o commit dessa mudança (`git show --stat <hash>`).

Para registrar um novo incidente: descreva o erro, mude o harness (gate, hook, script ou documento) para que ele não se
repita e anote aqui o hash do commit da mudança.

---

## 1. Checkout com CRLF quebraria os scripts no Linux

- **O que aconteceu.** O agente clonou o fork no Windows antes de desligar o `core.autocrlf=true` global. Todos os arquivos
  vieram com CRLF, e scripts bash (o `kit-gates/verificar.sh` e, depois, o hook) quebrariam no Linux e no macOS. O agente
  só percebeu pelo `git status`, que mostrava todos os arquivos modificados.
- **Mudança no harness.** `.gitattributes` com `* text=auto eol=lf`: o checkout sai com LF em qualquer máquina, seja qual for a config global.
- **Commit:** `a9f78f0`

## 2. `pkill -f tsx` matou o próprio shell e deixou o banco de pé

- **O que aconteceu.** Para derrubar a linha de base, o agente rodou `pkill -f tsx; docker compose down -v` num shell cuja
  linha de comando continha "tsx". O padrão casou com o próprio shell, que morreu antes do `docker compose down`, e o
  container ficou de pé. Com várias worktrees, matar por nome derrubaria também os processos das outras cópias.
- **Mudança no harness.** O `npm run down` (`scripts/balcao.mjs`) mata só os PIDs que a própria cópia registrou em
  `.balcao/state.json`, com a árvore inteira, e nunca por nome. O `AGENTS.md` proíbe `pkill` e `kill -9` e manda usar
  `npm run down` e `npm run up` (commit `c72c115`).
- **Commit:** `99ec386` (o `down` por PID) e `c72c115` (a regra no `AGENTS.md`)

## 3. Depois de um `npm ci`, os gates acusaram erros de tipo falsos

- **O que aconteceu.** Depois de um `npm ci` em `api/`, o `npm run gates` apontou G1 em `repositories/user-repository.ts`
  ("Module '@prisma/client' has no exported member 'User'"). O código estava certo: o `npm ci` reinstala o `@prisma/client`
  com um client vazio (stub), e os gates só regeneravam o client se o `index.d.ts` não existisse, mas o stub tem esse arquivo.
  O agente quase "corrigiu" código que não estava errado.
- **Mudança no harness.** O `scripts/gates.mjs` compara o `schema.prisma` copiado no client gerado com o
  `api/prisma/schema.prisma` e roda `prisma generate` quando o client não existe ou está desatualizado.
- **Commit:** `8464ab0`. O commit também leva a remoção de `api/src/utils/legacy-sla.ts`, que já estava no stage.

## 4. Comentário `eslint-disable` esquecido passaria pelos gates

- **O que aconteceu.** Ao tipar `req.user`, o agente escreveu um `// eslint-disable-next-line` dentro do `declare global`
  de `api/src/http/middlewares/auth.ts`. Como o ESLint roda com `noInlineConfig`, o comentário não tinha efeito e
  **os gates continuariam passando**. Mesmo assim, é uma supressão proibida pelo enunciado, e o `git grep` do avaliador
  acusaria. O agente percebeu e removeu antes do commit.
- **Mudança no harness.** A regra própria **G13** (`scripts/gates/own-rules.mjs`) acusa qualquer `eslint-disable`,
  `@ts-ignore`, `@ts-expect-error` ou `@ts-nocheck` em `api/src/` e `web/src/`. O hook de pre-commit roda a G13.
- **Commit:** `297bb44`

## 5. `npm uninstall` reescreveu o lockfile inteiro

- **O que aconteceu.** Para remover o `lodash` (dependência sem uso, G10), o agente rodou `npm uninstall lodash`. O npm da
  máquina acrescentou 37 linhas `"peer": true` sem relação com o pacote no `api/package-lock.json`. É a reescrita de
  metadados que muda conforme a versão do npm.
- **Mudança no harness.** O `AGENTS.md` manda instalar com `npm ci` e conferir no `git diff` que o lockfile mudou só no
  pacote mexido. O `npm run up` e os gates sempre instalam com `npm ci`. A remoção foi refeita de forma cirúrgica e validada com `npm ci`.
- **Commit:** `c72c115`

## 6. Refatoração mudou uma resposta da API e a blackbox não pegou

- **O que aconteceu.** Ao tirar o `any` da rota `GET /api/tickets`, o agente passou a montar `{ status, page }` só com
  valores string, em vez de repassar `req.query`. Com `?status=open&status=resolved`, a API passaria de
  `422 validation_error` para `200`, ignorando o filtro. A suíte caixa-preta continuou 51/51; o erro só apareceu num teste manual de borda.
- **Mudança no harness.** O `AGENTS.md` diz que a blackbox não cobre tudo e proíbe normalizar ou "limpar" a entrada na
  rota: ela vai para o serviço como chegou. O serviço passou a aceitar `unknown` e manter a validação de sempre.
- **Commit:** `c72c115`

## 7. O worker morreu em silêncio e a subida seguinte apagou o motivo

- **O que aconteceu.** Ao conferir os comandos do `AGENTS.md`, o `npm run info` mostrou `worker=parado`, com API e front no ar.
  O agente rodou `npm run up` de novo para seguir, e a nova subida **sobrescreveu** o `.balcao/logs/worker.log`. O motivo da
  queda se perdeu e não deu para investigar. Sem o `info`, um chamado ficaria "Em triagem" para sempre sem explicação.
- **Mudança no harness.** O `scripts/balcao.mjs` passou a acumular os logs (`.balcao/logs/*.log`), com um marcador
  `===== <data> subida: <processo> =====` a cada subida. O `npm run info` mostra `PARADO (veja .balcao/logs/<processo>.log)`.
- **Commit:** `0709307`

## 8. Uma sessão nova entendeu que dependência nova se instala com `npm ci`

- **O que aconteceu.** Para validar o harness, abrimos uma sessão **nova** do Claude Code numa worktree limpa, sem contexto,
  só com o `CLAUDE.md` e o `AGENTS.md`. Ela subiu o ambiente, conferiu a triagem e rodou gates e blackbox de primeira. Mas,
  ao resumir as regras, escreveu "dependência nova se instala com `npm ci`". O `npm ci` só reinstala o que já está no lockfile;
  um agente que seguisse isso falharia ao tentar adicionar um pacote. A causa era a frase ambígua do `AGENTS.md`
  ("Para instalar dependências, use `npm ci`. Se adicionar ou remover uma...").
- **Mudança no harness.** O `AGENTS.md` separa os dois casos: o `npm ci` reinstala o lockfile (o `npm run up` já faz isso);
  `npm install <pacote>` e `npm uninstall <pacote>`, dentro de `api/` ou `web/`, mudam dependências, com a conferência do lockfile no `git diff`.
- **Commit:** `dc6067b`
