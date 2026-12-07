// Único lugar do front que lê variáveis de ambiente (regra G5).
// VITE_API_URL vem de web/.env.local, gerado por `npm run up` para cada cópia.
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
