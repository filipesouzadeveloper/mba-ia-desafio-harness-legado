import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// A porta vem de web/.env.local (gerado por `npm run up`), para cada worktree ter a sua.
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: {
      port: Number(fileEnv.VITE_PORT || 5173),
      strictPort: true,
    },
  }
})
