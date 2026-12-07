# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano,
atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma (Postgres) e o worker de triagem, que roda num processo separado.
- `web/`: front em React + Vite.
- `blackbox/`: suíte caixa-preta da API (o contrato).
- `kit-gates/`: kit que testa os gates, plantando violações.

Este repositório tem um **harness** para que qualquer pessoa ou agente suba o ambiente, mexa no código e prove que não
quebrou nada, inclusive com várias cópias (worktrees) rodando ao mesmo tempo. Agentes começam pelo [AGENTS.md](AGENTS.md).

## Como rodar

### Pré-requisitos

- Linux ou macOS (no Windows, use o WSL)
- Docker, com o daemon rodando
- Git
- Node.js 22 ou superior (LTS)

Nada mais: as dependências são instaladas pelo próprio comando de subida, com `npm ci`, respeitando os lockfiles.

### Comandos (na raiz do repositório)

| Comando | O que faz |
|---|---|
| `npm run up` | Sobe **esta cópia** inteira: instala as dependências, sobe o Postgres, aplica as migrations, carrega a seed e sobe API, worker e front. Também ativa o hook de pre-commit. Pode rodar de novo a qualquer momento: reinicia os processos sem duplicar a seed. |
| `npm run down` | Derruba tudo o que a subida **desta cópia** iniciou (API, worker, front e container do banco), sem afetar outras cópias. Os dados ficam no volume; `npm run down -- --limpar` também apaga o banco. |
| `npm run info` | Mostra de novo os endereços desta cópia e se os processos estão no ar. |
| `npm run gates` | Roda todas as verificações (G1 a G13) e lista as violações. Ver [Gates](#gates). |

### O que a subida informa

```
Balcão no ar (cópia c71b0e8a, /home/voce/copia-a)
  API ............ http://localhost:14342   (saúde: http://localhost:14342/api/health)
  Front .......... http://localhost:15515
  Banco .......... postgresql://balcao:balcao@localhost:15774/balcao   (container do projeto compose balcao-c71b0e8a)
  Anexos ......... /home/voce/copia-a/.balcao/uploads
  Logs ........... /home/voce/copia-a/.balcao/logs
  IA ............. fake
Derrubar esta cópia: npm run down
```

As portas variam de uma cópia para outra e se mantêm estáveis entre subidas da mesma cópia. Abra o endereço do front e
entre com uma das contas da seed.

### Duas cópias ao mesmo tempo

```bash
git worktree add ../copia-b
cd ../copia-b && npm run up    # outras portas, outro banco, outra pasta de anexos, outro worker
```

### Testes

- **Unitários** (sem banco): `cd api && npm test`. Também rodam no `npm run gates` (G3).
- **Caixa-preta**, com a cópia no ar: `cd blackbox && npm ci && API_URL=<url da API> npm test`. A URL da API é a que o `npm run up` informa.
- **Integração** (fora dos critérios do harness): usam o banco `balcao_test` no Postgres da cópia. O `api/.env` gerado já traz
  `DATABASE_URL_TEST`. Crie o banco uma vez com
  `docker compose -p balcao-<id> exec db psql -U balcao -c "CREATE DATABASE balcao_test"`, onde `<id>` é o da saída do `npm run up`.
  Depois aplique as migrations com `cd api && DATABASE_URL=<DATABASE_URL_TEST do api/.env> npx prisma migrate deploy` e rode `npm run test:integration`.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A IA roda em modo fake por padrão (`AI_MODE=fake`): classifica por palavras-chave e não precisa de chave. Para usar a
OpenAI, ponha `AI_MODE=openai` e `OPENAI_API_KEY` no `api/.env` e rode `npm run up`.

## Gates

`npm run gates` roda tudo sem parar na primeira falha e termina com uma linha por violação, com o ID e o arquivo.
Dependência sem uso traz também o nome, como em `G10 api/package.json left-pad`. O comando sai com código diferente de zero se qualquer regra falhar.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | TypeScript (`tsc --noEmit`) |
| G2 | Lint sem erro nem warning (variável/import sem uso, `any` explícito...) | ESLint + typescript-eslint |
| G3 | Testes unitários da API passam | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | verificador próprio com a AST do TypeScript (`scripts/gates/env-check.mjs`) |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/` (nem só de tipo) | dependency-cruiser |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser |
| G8 | `web/` não importa nada de `api/` (nem só de tipo) | dependency-cruiser |
| G9 | Nenhum import circular em `api/src/` e `web/src/` | dependency-cruiser |
| G10 | Nenhum arquivo, export (inclusive tipo) ou dependência sem uso | knip |
| **G11** | **Própria.** Sem endereço fixo (`localhost:<porta>`, `127.0.0.1`, `/tmp/`) fora de `config/` | verificador próprio (`scripts/gates/own-rules.mjs`) |
| **G12** | **Própria.** Teste unitário não importa `@prisma/client`, `repositories/prisma` nem o `container` | dependency-cruiser |
| **G13** | **Própria.** Sem comentário de supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`) | verificador próprio (`scripts/gates/own-rules.mjs`) |

Motivação das regras próprias, em resumo (o detalhe está em [docs/gates.md](docs/gates.md)):

- **G11**: endereço fixo é o que impedia duas cópias de rodar juntas.
- **G12**: os testes unitários prometem rodar sem banco.
- **G13**: um agente deixou um `eslint-disable` sem efeito, que passaria pelos gates.

**Como aplicar o exemplo de violação de cada regra própria.** Os exemplos estão versionados em `kit-gates/violacoes/G11-*`,
`G12-*` e `G13-*`, no formato do kit. Com o `git status` limpo, rode:

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
bash kit-gates/verificar.sh . "npm run gates" G13
```

O kit planta cada violação, roda os gates (que falham com a linha `G11 <arquivo>` etc.) e desfaz tudo. Para ver à mão:
`cp kit-gates/violacoes/G11-a-porta-fixa-na-api/arquivos/api/src/services/link-painel.ts.modelo api/src/services/link-painel.ts && npm run gates`.
Depois apague o arquivo.

**Hook.** O `.githooks/pre-commit` roda tipo, lint e supressão (`node scripts/gates.mjs --only G1,G2,G13`) e bloqueia o
commit se falharem. O `npm run up` ativa o hook (`git config core.hooksPath .githooks`).

Para testar os próprios gates: `bash kit-gates/verificar.sh . "npm run gates"`. Veja também o [kit-gates/README.md](kit-gates/README.md).

## Decisões

### Como as cópias foram isoladas

- **Identidade.** Cada clone ou worktree tem um id: os 8 primeiros caracteres do sha1 do caminho da pasta. Tudo o que a
  subida cria leva esse id, e o estado fica em `.balcao/` (ignorado pelo Git).
- **Banco.** Cada cópia tem o próprio Postgres: `docker compose -p balcao-<id>`, com container e volume próprios, numa
  porta escolhida pela cópia. O `down` de uma não encosta na outra.
- **Portas.** API, front e banco usam portas livres derivadas do id, guardadas em `.balcao/state.json` e reaproveitadas nas próximas subidas.
- **Configuração.** O `npm run up` gera o `api/.env` (`DATABASE_URL`, `PORT`, `UPLOAD_DIR`, `CORS_ORIGIN`) e o
  `web/.env.local` (`VITE_API_URL`, `VITE_PORT`). Assim cada front conversa com a API da sua cópia, e o CORS libera só ele.
- **Anexos e worker.** Os anexos vão para `.balcao/uploads` da cópia. Cada cópia tem o seu worker, apontado para o seu banco.
- **Derrubada.** O `down` mata só os PIDs que a própria cópia registrou, com a árvore de processos inteira, nunca por nome. Depois para o container dela.
- **Subida repetida.** A seed virou idempotente: faz upsert das contas pelo e-mail, e os chamados de exemplo só entram na primeira vez.
  Subir de novo reinicia os processos e reaproveita as portas.
- **Portabilidade.** Os scripts são em Node, sem bash, então rodam em Linux, macOS e Windows. Um `.gitattributes` força LF no checkout.

### Como as violações que já existiam foram corrigidas

As regras foram escritas primeiro; o código foi corrigido guiado pela saída dos gates, de 52 violações até 0, e a blackbox foi rodada depois de cada etapa.
Nada foi escondido: não há comentário de supressão nem arquivo de `api/src/` ou `web/src/` fora das verificações.

- **G4.** Um composition root (`api/src/container.ts`) junta repositórios e serviços. As rotas só falam com serviços.
  Health, stats e sugestão de resposta ganharam serviços próprios, e `GET /me` passou para o `AuthService`.
- **G5.** `api/src/config/env.ts` cobre todas as variáveis, com os mesmos defaults de antes. No front, só `web/src/config/` lê o env.
  O worker deixou de criar o próprio `PrismaClient` e passou a usar o repositório.
- **G6.** Os serviços lançam `DomainError` (`api/src/domain/errors.ts`), e `http/errors.ts` traduz para o mesmo status e
  corpo de antes. O `AttachmentService` recebe usuário e arquivo em vez do `Request` do Express.
- **G7.** A rota de sugestão chamava a OpenAI direto; agora usa `integrations/ai-client.ts`. O texto do modo fake é idêntico.
- **G8.** O front tem os próprios tipos do contrato em `web/src/types/`.
- **G9.** `formatTicketRef` foi para `domain/`, o que quebrou o ciclo `ticket-service` ↔ `notification-service`.
- **G10.** Saíram `utils/legacy-sla.ts`, o `lodash` e o `axios` (sem uso) e os exports sem uso.
- **G2.** Os `any` viraram tipos (`req.user` tipado por augmentation do Express, tipos de domínio para resposta e anexo).

A API responde exatamente como antes: a suíte caixa-preta do repositório base passa (51/51), e casos de borda foram conferidos à mão.

### O que mudou na documentação para agentes

- O **`CLAUDE.md` antigo mentia**: mandava rodar `npm run migrate`, que não existe; citava `api/src/controllers/` e
  `api/tests/`, que não existem; e mandava usar `any` e `kill -9`. Agora ele só aponta para o `AGENTS.md`.
- O **`AGENTS.md`** (menos de 60 linhas) é um índice: como subir, derrubar e verificar, as contas, as regras de camada e
  as regras de trabalho, cada uma aprendida num incidente. O detalhe fica em `docs/` (progressive disclosure):
  [arquitetura](docs/arquitetura.md) e [gates](docs/gates.md).
- O **README** foi reescrito para humanos: um comando para subir em vez de seis passos em três terminais.
- **Validação com um agente novo.** Depois da troca, abrimos uma sessão nova do Claude Code numa worktree limpa, sem contexto.
  Ela achou o `AGENTS.md`, subiu o ambiente com `npm run up`, conferiu a triagem e rodou gates e blackbox de primeira, com
  endereços próprios. O único tropeço (achar que `npm ci` adiciona dependência) virou o incidente 8 e um ajuste no `AGENTS.md`.

## Registro de incidentes

Os erros reais dos agentes e a mudança no harness que impede cada um estão em [docs/incidentes.md](docs/incidentes.md).
