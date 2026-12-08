import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Empleadas } from '../employees/entities/employee.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import { Usuarios } from '../users/entities/user.entity';
import { ReceiptAuthorizationsController } from './receipt-authorizations.controller';
import { ReceiptAuthorizationsService } from './receipt-authorizations.service';

/**
 * `RealtimeEventsService` llega por `RealtimeModule`, que es global. Lo importa
 * `ConversationsModule`, que es quien recibe y analiza los comprobantes.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PaymentReceiptValidations, Empleadas, Usuarios]),
    NotificationsModule,
  ],
  controllers: [ReceiptAuthorizationsController],
  providers: [ReceiptAuthorizationsService],
  exports: [ReceiptAuthorizationsService],
})
export class ReceiptAuthorizationsModule {}
