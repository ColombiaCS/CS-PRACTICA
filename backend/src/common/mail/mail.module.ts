import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogMailer } from './log-mailer';
import { Mailer } from './mailer';
import { ResendMailer } from './resend-mailer';

/**
 * Con `RESEND_API_KEY` y `MAIL_FROM` el correo sale por Resend; sin ellas se
 * queda en el registro (`LogMailer`), que es lo que quiere un entorno de
 * desarrollo. El aviso al arrancar evita descubrir en produccion que nadie
 * recibe el correo de verificacion.
 */
@Global()
@Module({
  providers: [
    LogMailer,
    ResendMailer,
    {
      provide: Mailer,
      inject: [ConfigService, LogMailer, ResendMailer],
      useFactory: (
        config: ConfigService,
        log: LogMailer,
        resend: ResendMailer,
      ): Mailer => {
        if (config.get<string>('RESEND_API_KEY') && config.get('MAIL_FROM')) {
          return resend;
        }
        new Logger('MailModule').warn(
          'RESEND_API_KEY o MAIL_FROM sin configurar: los correos solo se escriben en el registro.',
        );
        return log;
      },
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
