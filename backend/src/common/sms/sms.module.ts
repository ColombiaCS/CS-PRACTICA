import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogSmsSender } from './log-sms-sender';
import { SmsSender } from './sms-sender';
import { TwilioSmsSender } from './twilio-sms-sender';

/**
 * Con las tres variables de Twilio el SMS sale por Twilio; sin ellas se queda
 * en el registro, igual que el correo en `MailModule`.
 */
@Global()
@Module({
  providers: [
    LogSmsSender,
    TwilioSmsSender,
    {
      provide: SmsSender,
      inject: [ConfigService, LogSmsSender, TwilioSmsSender],
      useFactory: (
        config: ConfigService,
        log: LogSmsSender,
        twilio: TwilioSmsSender,
      ): SmsSender => {
        if (
          config.get('TWILIO_ACCOUNT_SID') &&
          config.get('TWILIO_AUTH_TOKEN') &&
          config.get('TWILIO_FROM')
        ) {
          return twilio;
        }
        new Logger('SmsModule').warn(
          'Twilio sin configurar: los SMS solo se escriben en el registro.',
        );
        return log;
      },
    },
  ],
  exports: [SmsSender],
})
export class SmsModule {}
