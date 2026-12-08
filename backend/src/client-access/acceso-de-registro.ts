import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  CODIGO_REGISTRO_POR_INVITACION,
  EstadoDeAcceso,
  OrigenDeAcceso,
} from './acceso-del-cliente.constants';
import { AjustesDeAccesoCliente } from './entities/client-access-settings.entity';

export type AccesoDeRegistro = {
  estado: EstadoDeAcceso;
  origen: OrigenDeAcceso;
  /** Texto que queda en la bitacora de la ficha recien creada. */
  motivo: string;
};

/**
 * Decide como nace una cuenta nueva segun el modo vigente. Se llama dentro de
 * la transaccion del registro, antes de comprobar si el correo existe: con la
 * lista cerrada el 403 sale primero y no se puede sondear que correos tienen
 * cuenta.
 *
 * Si la fila de ajustes faltara se asume `abierto`, el valor con el que nace la
 * migracion: lo contrario cerraria el registro entero por un dato borrado.
 */
export async function resolverAccesoDeRegistro(
  manager: EntityManager,
): Promise<AccesoDeRegistro> {
  const ajustes = await manager.findOne(AjustesDeAccesoCliente, {
    where: { id: 1 },
  });
  if (!ajustes || ajustes.modo === 'abierto') {
    return {
      estado: 'concedido',
      origen: 'registro_abierto',
      motivo: 'Alta con el registro abierto',
    };
  }
  if (!ajustes.listaDeEsperaAbierta) {
    throw new ForbiddenException({
      statusCode: 403,
      codigo: CODIGO_REGISTRO_POR_INVITACION,
      message: 'En este momento solo admitimos nuevos miembros por invitación.',
    });
  }
  return {
    estado: 'en_espera',
    origen: 'solicitud',
    motivo: 'Solicitud de acceso recibida',
  };
}
