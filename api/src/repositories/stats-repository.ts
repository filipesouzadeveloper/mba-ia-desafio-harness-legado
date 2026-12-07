import { prisma } from './prisma'
import { TicketCategory, TicketPriority, TicketStatus } from '../domain/ticket'

export type TicketCounts = {
  byStatus: { status: TicketStatus; count: number }[]
  byCategory: { category: TicketCategory | null; count: number }[]
  byPriority: { priority: TicketPriority | null; count: number }[]
}

export interface StatsRepository {
  countTickets(): Promise<TicketCounts>
}

class PrismaStatsRepository implements StatsRepository {
  async countTickets() {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])
    return {
      byStatus: statusRows.map((row) => ({ status: row.status, count: row._count._all })),
      byCategory: categoryRows.map((row) => ({ category: row.category, count: row._count._all })),
      byPriority: priorityRows.map((row) => ({ priority: row.priority, count: row._count._all })),
    }
  }
}

export const statsRepository = new PrismaStatsRepository()
