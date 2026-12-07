import { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env'
import { CurrentUser, Role } from '../../domain/ticket'
import { HttpError } from '../errors'

// req.user, preenchido por requireAuth.
declare module 'express-serve-static-core' {
  interface Request {
    user?: CurrentUser
  }
}

const secret = env.JWT_SECRET

export function signToken(user: { id: string; role: string }) {
  return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '8h' })
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
  }
  try {
    const payload = jwt.verify(header.slice(7), secret) as jwt.JwtPayload
    req.user = { id: String(payload.sub), role: payload.role as Role }
    next()
  } catch {
    return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
  }
}

// Usuário autenticado da requisição. Só use depois de requireAuth.
export function currentUser(req: Request): CurrentUser {
  if (!req.user) throw new HttpError(401, 'unauthorized', 'Token ausente')
  return req.user
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}
