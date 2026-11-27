import { Writable } from 'node:stream';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createLogger, safeError } from '../src/lib/logger';

const app = createApp({ writeLimit: 1000 });

function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { log: createLogger(stream), lines };
}

describe('headers de segurança (helmet)', () => {
  it('respostas da API saem com os headers do helmet e sem X-Powered-By', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
    // frontend em outra origem (Vercel) precisa conseguir ler a API
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });
});

describe('sanitização de log', () => {
  it('redact mascara Authorization, X-User-Id e campos de senha', () => {
    const { log, lines } = captureLogger();
    log.info({
      req: { headers: { authorization: 'Bearer eyJ.abc.def', 'x-user-id': 'uuid-123', accept: 'json' } },
      body: { password: 'segredo123' },
    });
    const out = lines.join('');
    expect(out).not.toContain('eyJ.abc.def');
    expect(out).not.toContain('uuid-123');
    expect(out).not.toContain('segredo123');
    expect(out).toContain('[REDACTED]');
    expect(out).toContain('json');
  });

  it('erros do Prisma perdem a mensagem (que pode trazer os dados da query)', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Invalid data: aluna@unifor.br $2a$10$hash', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['email'] },
    });
    const safe = JSON.stringify(safeError(err));
    expect(safe).toContain('P2002');
    expect(safe).not.toContain('aluna@unifor.br');
    expect(safe).not.toContain('$2a$10$hash');
  });
});
