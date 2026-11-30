import { Injectable, Logger } from '@nestjs/common';
import { SmsSaliente, SmsSender } from './sms-sender';

/**
 * Sustituto sin proveedor: deja el SMS en el registro para poder probar la
 * verificacion del telefono en desarrollo leyendo el codigo ahi.
 */
@Injectable()
export class LogSmsSender extends SmsSender {
  private readonly logger = new Logger(LogSmsSender.name);

  enviar(sms: SmsSaliente): Promise<void> {
    this.logger.warn(`SMS sin proveedor para ${sms.para}: ${sms.texto}`);
    return Promise.resolve();
  }
}
