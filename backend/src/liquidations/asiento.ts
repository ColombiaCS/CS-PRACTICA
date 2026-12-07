import type { EntityManager } from 'typeorm';
import { LiquidationAudit } from './entities/liquidation-audit.entity';

export interface DatosDeAsiento {
  entityType: LiquidationAudit['entityType'];
  entityId: string;
  action: LiquidationAudit['action'];
  actorUserId: string;
  antes: object | null;
  despues: object | null;
  /** Por que se corrigio. Obligatorio en todo lo que mueve dinero a mano. */
  motivo?: string | null;
}

/**
 * Escribe un asiento en `liquidation_audit_log` dentro de la transaccion de
 * quien lo pide.
 *
 * Es una funcion y no un servicio para que el dinero de transporte, la
 * disciplina y las liquidaciones asienten en el mismo registro sin depender
 * unos de otros: para responder "quien movio este saldo y cuando" hace falta un
 * solo sitio donde mirar. Va con el `manager` de la transaccion: un asiento
 * fuera de ella podria quedar escrito aunque el cambio se deshiciera.
 */
export function asentar(manager: EntityManager, datos: DatosDeAsiento) {
  const repositorio = manager.getRepository(LiquidationAudit);
  return repositorio.save(
    repositorio.create({
      entityType: datos.entityType,
      entityId: datos.entityId,
      action: datos.action,
      actorUserId: datos.actorUserId,
      beforeValue: datos.antes as Record<string, unknown> | null,
      afterValue: datos.despues as Record<string, unknown> | null,
      motivo: datos.motivo?.trim() || null,
    }),
  );
}
