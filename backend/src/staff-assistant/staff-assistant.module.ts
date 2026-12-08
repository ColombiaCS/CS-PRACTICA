import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module';
import { ConsultaAsistentePersonal } from './entities/consulta-asistente-personal.entity';
import { UsoAsistentePersonal } from './entities/uso-asistente-personal.entity';
import { PurgaDeConsultasScheduler } from './purga-de-consultas.scheduler';
import { StaffAssistantController } from './staff-assistant.controller';
import { StaffAssistantService } from './staff-assistant.service';

@Module({
  imports: [
    AiModule,
    TypeOrmModule.forFeature([ConsultaAsistentePersonal, UsoAsistentePersonal]),
  ],
  controllers: [StaffAssistantController],
  providers: [StaffAssistantService, PurgaDeConsultasScheduler],
})
export class StaffAssistantModule {}
