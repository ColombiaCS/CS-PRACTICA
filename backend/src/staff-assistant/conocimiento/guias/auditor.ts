import type { Seccion } from '../tipos';

/** Guia del auditor: solo lectura. No tiene asistente de IA, solo esta guia. */
const R = ['auditor'] as const;

export const GUIA_AUDITOR: readonly Seccion[] = [
  {
    id: 'auditor-alcance',
    titulo: 'Que puede hacer el auditor',
    texto:
      'El auditor consulta y no modifica nada: ve el dinero, los cortes, los reportes, las quejas y las calificaciones, y solo puede cambiar su propia contrasena.',
    roles: R,
    pantallas: ['auditor-cuenta'],
    palabrasClave: [
      'auditor',
      'solo lectura',
      'permisos',
      'modificar',
      'editar',
    ],
  },
  {
    id: 'auditor-dinero',
    titulo: 'Dinero y cortes',
    texto:
      'Dinero muestra lo pagado, retenido y adeudado por persona, y Cortes lista las liquidaciones con su detalle. Todo en pesos mexicanos y hora de Mexico.',
    roles: R,
    pantallas: ['auditor-dinero', 'auditor-cortes'],
    palabrasClave: ['dinero', 'corte', 'liquidacion', 'pagos', 'saldo'],
  },
  {
    id: 'auditor-reportes',
    titulo: 'Reportes, quejas y calificaciones',
    texto:
      'Reportes abre cada caso con su expediente. Quejas lista las quejas registradas y Calificaciones los puntajes de modelos y choferes con su detalle.',
    roles: R,
    pantallas: ['auditor-reportes', 'auditor-quejas', 'auditor-calificaciones'],
    palabrasClave: [
      'reportes',
      'quejas',
      'calificaciones',
      'puntaje',
      'caso',
      'expediente',
    ],
  },
  {
    id: 'auditor-cuenta',
    titulo: 'Tu cuenta',
    texto: 'En Cuenta cambias tu contrasena y revisas tu perfil.',
    roles: R,
    pantallas: ['auditor-cuenta'],
    palabrasClave: ['cuenta', 'contrasena', 'perfil', 'clave'],
  },
];
