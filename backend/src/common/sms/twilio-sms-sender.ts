import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SmsSaliente, SmsSender } from './sms-sender';

/**
 * Envia el SMS por la API REST de Twilio con `fetch`, sin el SDK: es una sola
 * llamada autenticada con la cuenta y su token.
 */
@Injectable()
export class TwilioSmsSender extends SmsSender {
  private readonly logger = new Logger(TwilioSmsSender.name);

  constructor(private readonly config: ConfigService) {
    super();
  }

  async enviar(sms: SmsSaliente): Promise<void> {
    const cuenta = this.config.getOrThrow<string>('TWILIO_ACCOUNT_SID');
    const token = this.config.getOrThrow<string>('TWILIO_AUTH_TOKEN');
    const cuerpo = new URLSearchParams({
      To: sms.para,
      From: this.config.getOrThrow<string>('TWILIO_FROM'),
      Body: sms.texto,
    });
    const respuesta = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${cuenta}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${cuenta}:${token}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: cuerpo,
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      this.logger.error(
        `Twilio rechazo el SMS (${respuesta.status}): ${detalle.slice(0, 300)}`,
      );
      throw new Error(`Twilio respondio ${respuesta.status}`);
    }
  }
}
