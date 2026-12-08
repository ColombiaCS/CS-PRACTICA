import type { RolConAsistente } from './tipos';

/** Sugerencias de pregunta por rol: se muestran como atajos en el panel. */
export const SUGERENCIAS_POR_ROL: Record<RolConAsistente, readonly string[]> = {
  admin: [
    'Donde reviso los comprobantes duplicados',
    'Como corrijo un servicio',
    'Donde veo el dinero de una persona',
    'Como doy de baja a un chofer',
  ],
  jefe: [
    'Como acepto o rechazo un servicio',
    'Como detengo la busqueda de chofer',
    'Que pasa si cierro mi jornada',
    'Donde apruebo una publicacion',
  ],
  empleada: [
    'Como abro mi jornada',
    'Como comparto mi ubicacion',
    'Como solicito un servicio',
    'Donde veo mis ganancias',
  ],
  chofer: [
    'Como acepto un viaje',
    'Por que no me llegan viajes',
    'Como marco que ya llegue',
    'Donde veo mis ganancias',
  ],
};
