export interface SmsSaliente {
  /** Numero en formato E.164, por ejemplo +5214421234567. */
  para: string;
  texto: string;
}

/**
 * Puerto de salida de SMS. La aplicacion depende solo de esta clase; el
 * proveedor (Twilio) se elige en `SmsModule`.
 */
export abstract class SmsSender {
  abstract enviar(sms: SmsSaliente): Promise<void>;
}
