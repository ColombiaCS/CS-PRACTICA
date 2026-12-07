import { NotificationsModule } from '../notifications/notifications.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RealtimeModule } from '../realtime/realtime.module';
import { DisciplineController } from './discipline.controller';
import { DisciplineService } from './discipline.service';
import { ConductReport } from './entities/conduct-report.entity';
import { DisciplinarySanction } from './entities/disciplinary-sanction.entity';
import { TransportOperationsModule } from '../transport-operations/transport-operations.module';
import { InteractionRating } from './entities/interaction-rating.entity';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      InteractionRating,
      ConductReport,
      DisciplinarySanction,
    ]),
    RealtimeModule,
    // La revocacion de una multa de chofer le devuelve lo descontado en su corte.
    TransportOperationsModule,
  ],
  controllers: [DisciplineController],
  providers: [DisciplineService],
  exports: [DisciplineService],
})
export class DisciplineModule {}
