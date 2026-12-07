// Erros de regra de negócio. Os serviços lançam DomainError sem saber de HTTP (regra G6);
// a camada http/ traduz o código para o status (http/errors.ts).
export type DomainErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'validation_error'
  | 'invalid_transition'
  | 'file_too_large'
  | 'unsupported_type'

export class DomainError extends Error {
  constructor(
    public code: DomainErrorCode,
    message: string,
  ) {
    super(message)
  }
}
