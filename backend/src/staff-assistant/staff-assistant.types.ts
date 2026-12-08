import type { RolConGuia } from './conocimiento/tipos';

/** Enlace que el frontend dibuja: sale siempre del catalogo, nunca del modelo. */
export interface PantallaEnlace {
  id: string;
  ruta: string;
  titulo: string;
}

export interface SeccionDeGuia {
  id: string;
  titulo: string;
  texto: string;
  pantallas: PantallaEnlace[];
}

export interface GuiaDelRol {
  rol: RolConGuia;
  version: number;
  /** Solo los roles con asistente tienen sugerencias y pueden preguntar. */
  asistenteDisponible: boolean;
  secciones: SeccionDeGuia[];
  pantallas: PantallaEnlace[];
  sugerencias: string[];
}

export type ModoDeRespuesta = 'ia' | 'guia';

/** Motivo por el que la respuesta cayo a la guia en vez de venir del modelo. */
export type MotivoDeGuia =
  'sin_ia' | 'limite' | 'saturado' | 'error' | 'desviada';

export interface RespuestaDelAsistente {
  modo: ModoDeRespuesta;
  /** Id de la consulta guardada, para valorarla; null si no se registro. */
  consultaId: string | null;
  respuesta: string;
  pantallas: PantallaEnlace[];
  /** Secciones de la guia mas parecidas, solo en modo guia. */
  secciones: SeccionDeGuia[];
  motivo?: MotivoDeGuia;
}
