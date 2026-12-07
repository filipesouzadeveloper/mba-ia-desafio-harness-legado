import { z } from 'zod'

// Único lugar da API que lê process.env (regra G5). O resto do código importa `env` daqui.
// Os defaults são os valores que o Balcão sempre usou; `npm run up` gera api/.env para cada cópia.
const schema = z.object({
  // Obrigatória só para quem fala com o banco (repositories/prisma.ts). Os testes unitários rodam sem ela.
  DATABASE_URL: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Origem do front desta cópia, liberada no CORS.
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_SECRET: z.string().default('dev-secret'),
  // 'openai' usa a OpenAI; qualquer outro valor usa o modo fake (padrão, sem chave).
  AI_MODE: z.string().default('fake'),
  OPENAI_API_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().default('/tmp/balcao/uploads'),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
})

// Variável vazia (ex.: OPENAI_API_KEY=) vale como ausente, como no `process.env.X || padrão` de antes.
const defined = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== undefined && value !== ''))

export const env = schema.parse(defined)
