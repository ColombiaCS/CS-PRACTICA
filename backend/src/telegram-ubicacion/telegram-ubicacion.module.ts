import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Empleadas } from '../employees/entities/employee.entity';
import { LocationsModule } from '../locations/locations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { VinculoTelegram } from './entities/vinculo-telegram.entity';
import {
  TelegramApi,
  TelegramApiDesactivada,
  TelegramApiHttp,
} from './telegram-api';
import { TelegramAvisoScheduler } from './telegram-aviso.scheduler';
import { TelegramEntradaService } from './telegram-entrada.service';
import { TelegramUbicacionService } from './telegram-ubicacion.service';
import {
  TelegramAdminController,
  TelegramVinculoController,
} from './telegram-vinculo.controller';
import { TelegramVinculoService } from './telegram-vinculo.service';
import { TelegramWebhookController } from './telegram-webhook.controller';
import { TelegramWebhookGuard } from './telegram-webhook.guard';
import { TelegramConfig } from './telegram.config';

/**
 * Telegram solo para que las modelos compartan su ubicacion.
 *
 * Es lo unico de Telegram que queda en el sistema, y vive entero aqui: el
 * resto de la plataforma es web. No es obligatorio --con `TELEGRAM_MODO` en
 * `desactivado` el reparto sigue usando la ubicacion del navegador--, asi que
 * ningun otro modulo puede depender de que este activo.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([VinculoTelegram, Empleadas]),
    AuthModule,
    LocationsModule,
    NotificationsModule,
  ],
  controllers: [
    TelegramWebhookController,
    TelegramVinculoController,
    TelegramAdminController,
  ],
  providers: [
    TelegramConfig,
    {
      provide: TelegramApi,
      useFactory: (config: TelegramConfig): TelegramApi =>
        config.activo
          ? new TelegramApiHttp(config)
          : new TelegramApiDesactivada(),
      inject: [TelegramConfig],
    },
    TelegramWebhookGuard,
    TelegramVinculoService,
    TelegramUbicacionService,
    TelegramEntradaService,
    TelegramAvisoScheduler,
  ],
  exports: [TelegramVinculoService],
})
export class TelegramUbicacionModule {}
