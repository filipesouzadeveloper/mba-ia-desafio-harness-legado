import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Origem do front desta cópia. `npm run up` preenche com a URL do front da worktree.
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
})

export const env = schema.parse(process.env)
