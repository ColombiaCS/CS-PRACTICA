import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { TelegramConfig } from './telegram.config';

const huella = (valor: string) => createHash('sha256').update(valor).digest();

/**
 * Deja pasar solo lo que Telegram firma con el secreto del webhook.
 *
 * La ruta es publica --Telegram no tiene sesion--, asi que el secreto de la
 * cabecera es la unica prueba de que quien llama es Telegram. Sin secreto
 * configurado (modo desactivado o polling) no se acepta nada: cerrada por
 * defecto.
 *
 * Se comparan los hashes y no las cadenas para que ni la longitud del secreto
 * se pueda deducir midiendo tiempos.
 */
@Injectable()
export class TelegramWebhookGuard implements CanActivate {
  constructor(private readonly config: TelegramConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const esperado = this.config.webhookSecret;
    const recibido = context.switchToHttp().getRequest<Request>().headers[
      'x-telegram-bot-api-secret-token'
    ];

    if (
      !esperado ||
      typeof recibido !== 'string' ||
      !timingSafeEqual(huella(recibido), huella(esperado))
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
