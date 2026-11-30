import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoSaliente, Mailer } from './mailer';

const URL_DE_RESEND = 'https://api.resend.com/emails';

/**
 * Envia el correo por Resend.
 *
 * Usa `fetch` en vez del SDK: es una sola llamada y evita una dependencia que
 * actualizar. Si Resend rechaza el envio lanza, y quien llama decide que hacer
 * (el registro, por ejemplo, no se deshace porque un correo falle).
 */
@Injectable()
export class ResendMailer extends Mailer {
  private readonly logger = new Logger(ResendMailer.name);

  constructor(private readonly config: ConfigService) {
    super();
  }

  async enviar(correo: CorreoSaliente): Promise<void> {
    const respuesta = await fetch(URL_DE_RESEND, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.getOrThrow<string>('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.config.getOrThrow<string>('MAIL_FROM'),
        to: [correo.para],
        subject: correo.asunto,
        text: correo.texto,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      this.logger.error(
        `Resend rechazo el correo a ${correo.para} (${respuesta.status}): ${detalle.slice(0, 300)}`,
      );
      throw new Error(`Resend respondio ${respuesta.status}`);
    }
  }
}
