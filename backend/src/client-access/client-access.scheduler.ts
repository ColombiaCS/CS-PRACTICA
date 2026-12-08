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
import { ClientAccessService } from './client-access.service';

/** Una vez al dia basta: el plazo de retencion se cuenta en dias. */
const INTERVALO_MS = 24 * 60 * 60 * 1000;

/** Primer barrido poco despues de arrancar, sin competir con el arranque. */
const RETRASO_INICIAL_MS = 120_000;

/**
 * Purga de solicitudes de acceso sin atender. Borra datos personales, asi que
 * va bajo advisory lock: con dos replicas, una sola ejecuta cada barrido.
 */
@Injectable()
export class ClientAccessScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClientAccessScheduler.name);
  private timer?: any;
  private running = false;

  constructor(
    private readonly clientAccess: ClientAccessService,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runCycle(), INTERVALO_MS);
    if (typeof this.timer?.unref === 'function') this.timer.unref();

    const inicial: any = setTimeout(
      () => void this.runCycle(),
      RETRASO_INICIAL_MS,
    );
    if (typeof inicial?.unref === 'function') inicial.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runCycle() {
    if (this.running) return;
    this.running = true;
    try {
      await withAdvisoryLock(
        this.dataSource,
        ADVISORY_LOCKS.accesoDeClientes,
        async () => {
          const purgadas = await this.clientAccess.purgarSolicitudesVencidas();
          if (purgadas > 0) {
            this.logger.log(`Solicitudes de acceso purgadas: ${purgadas}`);
          }
        },
      );
    } catch (error) {
      this.logger.error('Error en ClientAccessScheduler:', error);
    } finally {
      this.running = false;
    }
  }
}
