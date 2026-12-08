import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ADVISORY_LOCKS,
  withAdvisoryLock,
} from '../common/scheduling/advisory-lock';
import { StaffAssistantService } from './staff-assistant.service';

/** Una vez al dia basta: la retencion se cuenta en dias. */
const INTERVALO_MS = 24 * 60 * 60 * 1000;

/** Primer barrido poco despues de arrancar, sin competir con el arranque. */
const RETRASO_INICIAL_MS = 150_000;

/**
 * Borra el texto de las consultas vencidas. Escribe datos, asi que va bajo
 * advisory lock: con dos replicas, una sola ejecuta cada barrido.
 */
@Injectable()
export class PurgaDeConsultasScheduler
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PurgaDeConsultasScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private inicial?: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(
    private readonly asistente: StaffAssistantService,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runCycle(), INTERVALO_MS);
    this.timer.unref?.();
    this.inicial = setTimeout(() => void this.runCycle(), RETRASO_INICIAL_MS);
    this.inicial.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.inicial) clearTimeout(this.inicial);
  }

  async runCycle() {
    if (this.running) return;
    this.running = true;
    try {
      await withAdvisoryLock(
        this.dataSource,
        ADVISORY_LOCKS.asistentePersonalPurga,
        async () => {
          const purgadas = await this.asistente.purgarTextoVencido();
          if (purgadas > 0) {
            this.logger.log(`Consultas del asistente purgadas: ${purgadas}`);
          }
        },
      );
    } catch (error) {
      this.logger.error('Error en PurgaDeConsultasScheduler:', error);
    } finally {
      this.running = false;
    }
  }
}
