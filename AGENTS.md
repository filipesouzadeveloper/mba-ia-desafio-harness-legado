# AGENTS.md: Balcão

Central de chamados: API (Express + Prisma + Postgres), worker de triagem (processo separado) e front (React + Vite).
Este arquivo é o índice; o detalhe está nos links. Responda em português.

## Ambiente (uma instância isolada por clone ou worktree)
- `npm run up`: sobe Postgres, migrations, seed, API, worker e front **desta cópia**. É idempotente: rode de novo para reiniciar.
  No fim, imprime as URLs da API e do front, o banco e a pasta de anexos.
- `npm run info`: mostra de novo os endereços desta cópia e se os processos estão no ar.
- `npm run down`: derruba só esta cópia. `npm run down -- --limpar` também apaga o banco dela.
- Logs: `.balcao/logs/` (`api.log`, `worker.log`, `web.log`). Config gerada pelo `up`: `api/.env` e `web/.env.local`.
- A IA roda em modo fake por padrão (`AI_MODE=fake`), sem chave.

## Verificar antes de entregar
- `npm run gates`: roda G1 a G13 e termina com uma linha `<ID> <arquivo>` por violação. Precisa passar.
- `npm run gates -- --only G1,G2`: roda só as regras listadas.
- O hook `.githooks/pre-commit` roda G1, G2 e G13 em todo commit (o `npm run up` ativa).
- Contrato da API (suíte caixa-preta): `cd blackbox && npm ci && API_URL=<url da API> npm test`.
  Troque `<url da API>` pela URL que o `npm run info` mostra (ex.: `http://localhost:14346`).
- Mexeu na configuração de algum gate? Rode `bash kit-gates/verificar.sh . "npm run gates"` (Linux, macOS ou Git Bash).
- Regras, ferramentas e exemplos de violação: `docs/gates.md`.

## Contas da seed
| Papel | E-mail | Senha |
|---|---|---|
| admin | admin@balcao.dev | Admin@123 |
| atendente | agente@balcao.dev | Agente@123 |
| cliente | cliente@balcao.dev | Cliente@123 |

## Camadas da API (`api/src/`); detalhe em `docs/arquitetura.md`
- `http/`: rotas e middlewares. Fala só com serviços (via `container.ts`), nunca com `repositories/` nem `@prisma/client` (G4).
- `services/`: regras de negócio. Lançam `DomainError` (`domain/errors.ts`) e não conhecem `express`, `multer` nem `http/` (G6).
- `repositories/`: o único acesso ao Prisma. `container.ts` é o único lugar que junta repositórios e serviços.
- `integrations/`: o único lugar que importa `openai` (G7).
- `config/`: o único lugar que lê `process.env` (G5). No front, só `web/src/config/` lê `import.meta.env`.
- `web/` não importa nada de `api/` (G8); os tipos do contrato ficam em `web/src/types/`.
- Testes unitários: `api/src/**/*.test.ts`, ao lado do código, com repositórios fake e sem banco (G12).

## Regras de trabalho (cada uma veio de um erro real; ver `docs/incidentes.md`)
- Não mude o comportamento da API: rotas, corpos, status e códigos de erro. A blackbox não cobre tudo,
  então não normalize nem "limpe" a entrada na rota; repasse para o serviço como ela chega.
- Dependências: `npm ci` só reinstala o que já está no lockfile (o `npm run up` já faz isso) e não adiciona pacote.
  Para adicionar ou remover, use `npm install <pacote>` ou `npm uninstall <pacote>` dentro de `api/` ou `web/`. Depois confira no `git diff` que o lockfile mudou só nesse pacote.
- Processos: use `npm run down` e `npm run up`. Nunca `pkill` nem `kill -9`, que derrubam outras cópias e até o seu shell.
- Violação se corrige, não se esconde: comentário de supressão é violação (G13), e excluir arquivo na config de um gate não vale.
- Endereço fixo (porta, `localhost`, `/tmp`) só em `config/` (G11).

## Onde está o resto
- `README.md`: visão para humanos e decisões do harness.
- `docs/arquitetura.md`, `docs/gates.md`, `docs/incidentes.md` e `kit-gates/README.md`.
