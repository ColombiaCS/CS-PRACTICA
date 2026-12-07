import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { TelegramWebhookGuard } from './telegram-webhook.guard';
import type { TelegramConfig } from './telegram.config';

const SECRETO = 'secreto-de-prueba-0123456789';

function contexto(cabeceras: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers: cabeceras }) }),
  } as unknown as ExecutionContext;
}

const guard = (secreto: string) =>
  new TelegramWebhookGuard({ webhookSecret: secreto } as TelegramConfig);

describe('TelegramWebhookGuard', () => {
  it('deja pasar el secreto correcto', () => {
    expect(
      guard(SECRETO).canActivate(
        contexto({ 'x-telegram-bot-api-secret-token': SECRETO }),
      ),
    ).toBe(true);
  });

  it.each([
    ['sin cabecera', {}],
    ['secreto incorrecto', { 'x-telegram-bot-api-secret-token': 'otro' }],
    ['secreto mas largo', { 'x-telegram-bot-api-secret-token': SECRETO + 'x' }],
    ['cabecera repetida', { 'x-telegram-bot-api-secret-token': [SECRETO] }],
  ])('responde 401 con %s', (_nombre, cabeceras) => {
    expect(() => guard(SECRETO).canActivate(contexto(cabeceras))).toThrow(
      UnauthorizedException,
    );
  });

  it('sin secreto configurado no acepta nada, ni siquiera una cabecera vacia', () => {
    expect(() =>
      guard('').canActivate(
        contexto({ 'x-telegram-bot-api-secret-token': '' }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
