// Tipos do contrato da API, do lado do front. O front não importa nada de api/ (regra G8):
// se o contrato mudar, atualize aqui.
export type TicketStatus = 'open' | 'in_progress' | 'resolved'

export type TicketCategory = 'billing' | 'technical' | 'account' | 'other'

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent'

export type TriageStatus = 'pending' | 'done' | 'failed'
