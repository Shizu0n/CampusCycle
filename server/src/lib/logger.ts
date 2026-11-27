import pino, { type DestinationStream, type LoggerOptions } from 'pino';

/**
 * Caminhos mascarados em todo log (pino `redact`). O pino-http registra os headers
 * da requisição por padrão — sem isso, o JWT (Authorization) e a identidade anônima
 * (X-User-Id, que funciona como credencial no estágio 1) iriam para o log do Render.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-user-id"]',
  'res.headers["set-cookie"]',
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'token',
  '*.token',
];

export const loggerOptions: LoggerOptions = {
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
};

export function createLogger(destination?: DestinationStream) {
  return destination ? pino(loggerOptions, destination) : pino(loggerOptions);
}

export const logger = createLogger();

/**
 * Serialização segura de erros inesperados. Erros do Prisma podem trazer os
 * argumentos da query na mensagem (ex.: PrismaClientValidationError imprime o
 * `data` inteiro, com e-mail e hash de senha): deles só sai nome, código e meta.
 */
export function safeError(err: unknown) {
  if (!(err instanceof Error)) return { type: typeof err };
  const code = (err as { code?: unknown }).code;
  if (err.name.startsWith('Prisma')) {
    return { type: err.name, code, meta: (err as { meta?: unknown }).meta };
  }
  return { type: err.name, code, message: err.message, stack: err.stack };
}
