import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { TelegramUbicacionService } from './telegram-ubicacion.service';
import { TelegramWebhookGuard } from './telegram-webhook.guard';

/**
 * La puerta publica por la que Telegram entrega los updates.
 *
 * Sin `@Roles`, `JwtAuthGuard` ni `CsrfGuard` a proposito: Telegram no tiene
 * sesion ni cookies, y el `TelegramWebhookGuard` es el control de acceso. Sin
 * limite de peticiones por IP tampoco: todo el trafico llega de las direcciones
 * de Telegram y el limite global lo estrangularia; el tope por chat vive en el
 * servicio.
 *
 * El cuerpo se recibe como `unknown` y se valida a mano en el parser: un DTO con
 * el `ValidationPipe` global (`forbidNonWhitelisted`) rechazaria cada update por
 * traer campos que no declara.
 *
 * Siempre responde 200 con el secreto correcto; un error aqui haria que
 * Telegram reintentara el mismo update sin parar.
 */
@Controller('telegram')
@SkipThrottle()
export class TelegramWebhookController {
  constructor(private readonly ubicacion: TelegramUbicacionService) {}

  @Post('webhook')
  @HttpCode(200)
  @UseGuards(TelegramWebhookGuard)
  async recibir(@Body() update: unknown) {
    await this.ubicacion.procesar(update);
    return { ok: true };
  }
}
