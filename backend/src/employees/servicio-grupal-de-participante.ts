import type { Servicios } from '../services/entities/service.entity';
import type { Viajes } from '../trips/entities/trip.entity';
import {
  operationStateFromLegacy,
  type EmployeeOperationAction,
} from '../services/operations/service-operation-state';
import { calculateEmployeeNetShare } from '../services/service-financial-calculator';
import type { EmployeePortalActiveService } from './dto/employee-portal.dto';

/**
 * Lo que una participante ve de un grupal que no es suyo.
 *
 * Un grupal cuelga de la responsable (`servicios.empleada_id`), asi que el
 * portal de las demas no lo encontraba: no veian a su chofer ni el coche, no
 * podian marcar su Uber y no recibian el aviso de llegada. Aqui se arma la
 * tarjeta de la participante con lo suyo: su viaje, su chofer, sus horas, su
 * ganancia y quien es la responsable. Nunca el total del cliente ni lo de las
 * demas. Funciones puras, sin base de datos, para poder probarlas.
 */

const VIAJE_ABIERTO = new Set([
  'notificado',
  'aceptado',
  'en_camino',
  'llegado',
  'en_curso',
]);

/** Los viajes en los que va ella de pasajera. */
function viajesDe(servicio: Servicios, employeeId: string): Viajes[] {
  return (servicio.viajes ?? []).filter((viaje) =>
    (viaje.passengers ?? []).some((p) => p.employeeId === employeeId),
  );
}

/**
 * El viaje que enseña su tarjeta: con el servicio cerrado, su regreso abierto;
 * en curso, el que siga abierto (la ida o el regreso) y, si ninguno, el
 * primero que tenga.
 */
export function viajeDeLaParticipante(
  servicio: Servicios,
  employeeId: string,
): Viajes | null {
  const suyos = viajesDe(servicio, employeeId);
  if (servicio.estado === 'finalizado') {
    return (
      suyos.find(
        (viaje) => viaje.tipo === 'regreso' && VIAJE_ABIERTO.has(viaje.estado),
      ) ?? null
    );
  }
  return (
    suyos.find((viaje) => VIAJE_ABIERTO.has(viaje.estado)) ?? suyos[0] ?? null
  );
}

/**
 * Lo que puede pulsar: solo marcar su propio trayecto en un transporte externo.
 * Finalizar, extender o aceptar son de la responsable y de la oficina.
 */
export function accionesDeLaParticipante(
  viaje: Viajes | null,
): EmployeeOperationAction[] {
  if (!viaje || viaje.proveedorTransporte !== 'uber') return [];
  const regreso = viaje.tipo === 'regreso';
  if (['aceptado', 'en_camino', 'llegado'].includes(viaje.estado)) {
    return [regreso ? 'marcar_regreso' : 'marcar_en_camino'];
  }
  if (viaje.estado === 'en_curso') {
    return [regreso ? 'marcar_llegada_regreso' : 'marcar_llegada'];
  }
  return [];
}

/** Si el grupal sigue siendo trabajo suyo en el portal. */
export function grupalVigenteParaParticipante(
  servicio: Servicios,
  employeeId: string,
  regresoSinCerrar: (servicio: Servicios) => boolean,
): boolean {
  if (servicio.serviceType !== 'grupal') return false;
  const mia = (servicio.participantes ?? []).find(
    (p) => p.employeeId === employeeId,
  );
  if (!mia) return false;
  if (servicio.estado === 'finalizado')
    return mia.status === 'retirada' && regresoSinCerrar(servicio);
  return (
    servicio.estado === 'en_curso' &&
    ['activa', 'reservada', 'pendiente_pago'].includes(mia.status)
  );
}

export function servicioDeParticipante(
  servicio: Servicios,
  employeeId: string,
): EmployeePortalActiveService {
  const mia = (servicio.participantes ?? []).find(
    (p) => p.employeeId === employeeId,
  );
  const horas = Number(mia?.billableHours ?? servicio.duracionPactadaHoras);
  const susExtras = (servicio.extrasServicios ?? []).filter(
    (extra) => extra.participantId && extra.participantId === mia?.id,
  );
  const totalExtras = susExtras.reduce(
    (suma, extra) => suma + Number(extra.precioCobrado),
    0,
  );
  const responsable = (servicio.participantes ?? []).find(
    (p) => p.role === 'responsable',
  );
  const viaje = viajeDeLaParticipante(servicio, employeeId);
  const inicio = servicio.horaInicioServicio
    ? new Date(servicio.horaInicioServicio)
    : null;
  const estadoOperativo =
    servicio.operationalState ?? operationStateFromLegacy(servicio);

  return {
    id: servicio.id,
    estado: servicio.estado,
    estadoOperativo,
    accionesDisponibles: accionesDeLaParticipante(viaje),
    aceptacionExpiraAt: null,
    duracionHoras: horas,
    tarifaHora: Number(mia?.hourlyRateSnapshot ?? 0),
    metodoPago: servicio.metodoPago,
    horaInicio: inicio?.toISOString() ?? null,
    horaFinEstimada: inicio
      ? new Date(inicio.getTime() + horas * 3_600_000).toISOString()
      : null,
    // Su parte, no la del servicio: lo suyo es su subtotal y sus extras.
    gananciaEstimada: calculateEmployeeNetShare({
      totalBase: Number(mia?.confirmedSubtotal ?? 0),
      totalExtras,
      extras: susExtras,
    }),
    prorrogasUsadas: servicio.prorrogasUsadas ?? 0,
    notasJefe: servicio.notasJefe || null,
    habitacion: servicio.habitacion || null,
    destino: servicio.locationNameSnapshot || null,
    destinoDireccion: servicio.locationAddressSnapshot || null,
    esperandoAlistado: false,
    empleadaListaAt: null,
    esParticipante: true,
    responsable: responsable?.employee?.nombreArtistico ?? null,
    transporte: viaje
      ? {
          id: viaje.id,
          tipo: viaje.tipo,
          proveedor: viaje.proveedorTransporte,
          estado: viaje.estado,
          choferNombre: viaje.chofer?.nombre || undefined,
          uberScreenshotUrl: viaje.uberScreenshotUrl || undefined,
          externalPlatform: viaje.externalPlatform || undefined,
          externalSharedLink: viaje.externalSharedLink || undefined,
        }
      : null,
  };
}
