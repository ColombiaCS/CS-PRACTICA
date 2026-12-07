import { NotificationsModule } from '../notifications/notifications.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PresetServiceLocation } from './entities/preset-service-location.entity';
import { TransportSetting } from './entities/transport-setting.entity';
import { ZonaTarifa } from './entities/zona-tarifa.entity';
import { TransportOperationsController } from './transport-operations.controller';
import { TransportOperationsService } from './transport-operations.service';
import { EmployeeCashObligation } from './entities/employee-cash-obligation.entity';
import {
  EmployeeCashPayment,
  EmployeeCashPaymentAllocation,
} from './entities/employee-cash-payment.entity';
import { DriverSettlement } from './entities/driver-settlement.entity';
import { DriverAdjustment } from './entities/driver-adjustment.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { SettlementsService } from './settlements.service';
import { Empleadas } from '../employees/entities/employee.entity';
import { Choferes } from '../drivers/entities/driver.entity';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      TransportSetting,
      ZonaTarifa,
      PresetServiceLocation,
      EmployeeCashObligation,
      EmployeeCashPayment,
      EmployeeCashPaymentAllocation,
      DriverSettlement,
      DriverAdjustment,
      Viajes,
      Empleadas,
      Choferes,
    ]),
  ],
  controllers: [TransportOperationsController],
  providers: [TransportOperationsService, SettlementsService],
  exports: [TransportOperationsService, SettlementsService, TypeOrmModule],
})
export class TransportOperationsModule {}
