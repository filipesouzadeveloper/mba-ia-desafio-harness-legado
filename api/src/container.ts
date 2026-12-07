// Composition root: o único lugar que junta repositórios, integrações e serviços.
// A camada http/ importa os serviços daqui e nunca fala com repositories/ (regra G4).
import { env } from './config/env'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { statsRepository } from './repositories/stats-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'

export const ticketService = new TicketService(ticketRepository, replyRepository)
export const attachmentService = new AttachmentService(attachmentRepository, ticketService, env.UPLOAD_DIR)
export const authService = new AuthService(userRepository)
export const healthService = new HealthService(healthRepository)
export const statsService = new StatsService(statsRepository)
export const suggestionService = new SuggestionService(ticketService, userRepository)
