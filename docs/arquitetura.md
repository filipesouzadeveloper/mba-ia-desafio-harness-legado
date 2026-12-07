# Arquitetura do Balcão

## Processos

| Processo | Entrada | O que faz |
|---|---|---|
| API | `api/src/main.ts` | Express em `/api/*` |
| Worker de triagem | `api/src/jobs/triage-worker.ts` | A cada `TRIAGE_INTERVAL_MS`, classifica os chamados `pending` com a IA (fake por padrão) |
| Front | `web/src/main.tsx` | React + Vite; fala com a API da própria cópia (`VITE_API_URL`) |
| Banco | `docker-compose.yml` | Postgres 16, um container por cópia |

## Camadas da API (`api/src/`)

```
http/  ──►  container.ts  ──►  services/  ──►  repositories/  ──►  Prisma (@prisma/client)
  │                               │   └──────►  integrations/  ──►  openai (modo openai)
  │                               └──►  domain/  (tipos, DomainError, formatTicketRef)
  └──►  domain/                 config/env.ts  ◄── todos (único leitor de process.env)
jobs/triage-worker.ts  ──►  repositories/ + integrations/ + config/
```

| Pasta | Responsabilidade | Não pode |
|---|---|---|
| `config/` | Lê e valida `process.env` (zod), com os defaults históricos | (é a exceção da G5) |
| `domain/` | Tipos de domínio, `DomainError`, `UploadedFile`, `formatTicketRef` | depender de qualquer outra camada |
| `http/` | Rotas, middlewares, `HttpError` e a tradução `DomainError` → status | importar `repositories/` ou `@prisma/client` (G4) |
| `services/` | Regras de negócio | importar `express`, `multer` ou `http/`, nem só de tipo (G6) |
| `repositories/` | Acesso a dados via Prisma; interfaces + instâncias | — |
| `integrations/` | Cliente de IA (fake e OpenAI) | — (é o único lugar do `openai`, G7) |
| `container.ts` | Composition root: instancia repositórios e serviços | — |

### Erros

Os serviços lançam `DomainError(code, message)` (`domain/errors.ts`). O `errorHandler` (`http/errors.ts`)
traduz o código para o status de sempre, e o corpo continua `{"error": code, "message": ...}`:

| code | status |
|---|---|
| `forbidden` | 403 |
| `not_found` | 404 |
| `validation_error` | 422 |
| `invalid_transition` | 409 |
| `file_too_large` | 413 |
| `unsupported_type` | 415 |

`HttpError` existe só em `http/`, para casos da própria camada (401 e `email_taken`, por exemplo).

### Usuário autenticado

`requireAuth` preenche `req.user` (tipado por augmentation de `express-serve-static-core`). As rotas usam
`currentUser(req)` e passam o `CurrentUser` para os serviços.

## Configuração

Todas as variáveis estão em `api/src/config/env.ts`. Variável vazia vale como ausente e cai no default.

| Variável | Default | Quem preenche por cópia |
|---|---|---|
| `DATABASE_URL` | — (obrigatória em `repositories/prisma.ts`) | `npm run up` |
| `PORT` | 4000 | `npm run up` |
| `CORS_ORIGIN` | `http://localhost:5173` | `npm run up` (URL do front da cópia) |
| `UPLOAD_DIR` | `/tmp/balcao/uploads` | `npm run up` (`.balcao/uploads` da cópia) |
| `AI_MODE` | `fake` | `api/.env.example` |
| `OPENAI_API_KEY` | — | você, só no modo `openai` |
| `JWT_SECRET` | `dev-secret` | `api/.env.example` |
| `TRIAGE_INTERVAL_MS` | 2000 | `api/.env.example` |

No front, `web/src/config/index.ts` exporta `API_URL` (de `VITE_API_URL`), e o `web/vite.config.ts` lê `VITE_PORT`.
Os dois vêm do `web/.env.local` gerado pelo `up`.

## Isolamento entre cópias

Cada clone ou worktree ganha um id: os 8 primeiros caracteres do sha1 do caminho real da pasta.
O `scripts/balcao.mjs` usa esse id para:

- o projeto compose `balcao-<id>`, com container e volume próprios;
- portas livres derivadas do id (banco a partir de 15432, API de 14000 e front de 15173), guardadas em `.balcao/state.json`;
- a pasta de anexos `.balcao/uploads`;
- os PIDs da API, do worker e do front, em `.balcao/state.json`. O `down` mata só esses PIDs, com a árvore inteira, nunca por nome.

A seed (`api/prisma/seed.ts`) é idempotente: faz upsert das três contas pelo e-mail e só cria os chamados
de exemplo enquanto o cliente da seed não tem nenhum.
