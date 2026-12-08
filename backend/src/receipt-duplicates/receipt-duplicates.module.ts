import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReceiptDuplicateIncident } from './entities/receipt-duplicate-incident.entity';
import { ReceiptDuplicatesController } from './receipt-duplicates.controller';
import { ReceiptDuplicatesService } from './receipt-duplicates.service';

/**
 * `RealtimeEventsService` llega por `RealtimeModule`, que es global. Sin
 * dependencias de otros modulos de feature: lo importan `ConversationsModule`
 * (que detecta el duplicado) y nadie mas.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ReceiptDuplicateIncident])],
  controllers: [ReceiptDuplicatesController],
  providers: [ReceiptDuplicatesService],
  exports: [ReceiptDuplicatesService],
})
export class ReceiptDuplicatesModule {}
