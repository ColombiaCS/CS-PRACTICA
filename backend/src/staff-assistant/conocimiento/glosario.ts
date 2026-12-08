import type { Seccion } from './tipos';

const TODOS = ['admin', 'jefe', 'empleada', 'chofer', 'auditor'] as const;

/** Terminos del oficio, explicados una sola vez para todos los roles. */
export const GLOSARIO: readonly Seccion[] = [
  {
    id: 'glosario-corte',
    titulo: 'Que es un corte',
    texto:
      'Un corte es el cierre periodico de cuentas de una persona: se suma lo trabajado, se descuenta lo retenido y se asienta lo que queda por pagar o por cobrar.',
    roles: ['admin', 'jefe', 'auditor'],
    pantallas: [],
    palabrasClave: ['corte', 'cierre', 'liquidacion'],
  },
  {
    id: 'glosario-jornada',
    titulo: 'Que es la jornada',
    texto:
      'La jornada es el periodo en que una persona esta disponible. Con ella cerrada no se le asignan servicios ni viajes.',
    roles: TODOS,
    pantallas: [],
    palabrasClave: ['jornada', 'disponible', 'turno'],
  },
  {
    id: 'glosario-prorroga',
    titulo: 'Prorroga y extra',
    texto:
      'Una prorroga extiende el tiempo de un servicio en curso. Un extra es un adicional que se agrega al servicio. Ambos se registran desde la pantalla del servicio y suman al total.',
    roles: ['admin', 'jefe', 'empleada'],
    pantallas: [],
    palabrasClave: ['prorroga', 'extra', 'extender', 'adicional'],
  },
  {
    id: 'glosario-grupal',
    titulo: 'Servicio grupal',
    texto:
      'Un servicio grupal involucra a varias modelos en una misma solicitud y se atiende desde Servicios grupales.',
    roles: ['admin', 'jefe', 'empleada'],
    pantallas: [],
    palabrasClave: ['grupal', 'grupo', 'varias modelos'],
  },
  {
    id: 'glosario-registro-a-mano',
    titulo: 'Registro a mano',
    texto:
      'Un registro a mano es un servicio que se cuadro fuera del sistema y se da de alta despues para que cuente en el historial y en el dinero.',
    roles: ['admin', 'jefe', 'empleada'],
    pantallas: [],
    palabrasClave: ['registro a mano', 'manual', 'cuadrado'],
  },
  {
    id: 'glosario-vetado',
    titulo: 'Lugar vetado',
    texto:
      'Un lugar vetado es un sitio registrado donde no se debe atender sin aprobacion de un jefe.',
    roles: ['admin', 'jefe', 'empleada'],
    pantallas: [],
    palabrasClave: ['vetado', 'veto', 'lugar'],
  },
];
