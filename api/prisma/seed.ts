import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

type SeedUser = { name: string; email: string; password: string; role: 'admin' | 'agent' | 'customer' }

// Idempotente: pode rodar quantas vezes for preciso no mesmo banco.
// As contas são garantidas por e-mail (upsert) e sempre voltam com a senha da seed.
async function ensureUser(user: SeedUser) {
  const data = { name: user.name, passwordHash: await bcrypt.hash(user.password, 10), role: user.role }
  return prisma.user.upsert({
    where: { email: user.email },
    update: data,
    create: { ...data, email: user.email },
  })
}

async function main() {
  const admin = await ensureUser({ name: 'Admin', email: 'admin@balcao.dev', password: 'Admin@123', role: 'admin' })
  const agent = await ensureUser({ name: 'Ana Atendente', email: 'agente@balcao.dev', password: 'Agente@123', role: 'agent' })
  const customer = await ensureUser({
    name: 'Carlos Cliente',
    email: 'cliente@balcao.dev',
    password: 'Cliente@123',
    role: 'customer',
  })

  // Os chamados de exemplo só entram na primeira vez, enquanto o cliente da seed não tem chamados.
  const existingTickets = await prisma.ticket.count({ where: { customerId: customer.id } })
  if (existingTickets > 0) {
    console.log(`seed ok (contas garantidas, chamados de exemplo já existiam): ${admin.email}, ${agent.email}, ${customer.email}`)
    return
  }

  await prisma.ticket.create({
    data: {
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
      customerId: customer.id,
    },
  })

  await prisma.ticket.create({
    data: {
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    },
  })

  await prisma.ticket.create({
    data: {
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
