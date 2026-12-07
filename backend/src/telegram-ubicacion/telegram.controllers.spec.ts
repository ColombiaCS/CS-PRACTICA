import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  TelegramAdminController,
  TelegramVinculoController,
} from './telegram-vinculo.controller';
import { TelegramWebhookController } from './telegram-webhook.controller';
import { TelegramWebhookGuard } from './telegram-webhook.guard';

const manejador = (controller: any, nombre: string): object =>
  Object.getOwnPropertyDescriptor(controller.prototype, nombre)!.value;

const roles = (controller: any, handler: string) =>
  Reflect.getMetadata(ROLES_KEY, controller.prototype[handler]);

describe('rutas de Telegram', () => {
  it.each([
    [TelegramVinculoController, 'estado'],
    [TelegramVinculoController, 'codigo'],
    [TelegramVinculoController, 'desvincular'],
  ])('%p.%s es solo de la empleada', (controller, handler) => {
    expect(roles(controller, handler)).toEqual(['empleada']);
  });

  it('el admin puede desvincular desde la ficha y nadie mas', () => {
    expect(roles(TelegramAdminController, 'desvincular')).toEqual(['admin']);
  });

  it.each([TelegramVinculoController, TelegramAdminController])(
    '%p exige sesion y rol',
    (controller) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toEqual([
        JwtAuthGuard,
        RolesGuard,
      ]);
    },
  );

  it('el webhook es publico: no pide rol ni sesion, solo el secreto', () => {
    const handler = manejador(TelegramWebhookController, 'recibir');
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
    expect(
      Reflect.getMetadata(GUARDS_METADATA, TelegramWebhookController),
    ).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      TelegramWebhookGuard,
    ]);
  });

  it('el codigo de vinculacion tiene un tope de 5 por minuto', () => {
    const handler = manejador(TelegramVinculoController, 'codigo');
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(5);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });
});
