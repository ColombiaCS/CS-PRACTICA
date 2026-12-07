/**
 * Lee un update de Telegram y lo reduce a lo unico que al sistema le importa.
 *
 * Es una funcion pura sobre `unknown`: el webhook es publico y llega cualquier
 * cosa, asi que nada se da por supuesto. El `ValidationPipe` global, con
 * `forbidNonWhitelisted`, rechazaria un DTO que no declare cada campo del
 * update, de modo que la validacion se hace a mano aqui.
 *
 * Un update que no encaja se devuelve como `ignorado`, nunca como error: el
 * webhook responde 200 a todo lo que trae el secreto correcto, o Telegram
 * reintenta el mismo update sin parar.
 */

export type EventoTelegram =
  /** `/start <codigo>` en privado: vincula el chat con la modelo del codigo. */
  | { tipo: 'start'; chatId: string; codigo: string | null }
  /** Cualquier otro texto en privado: se responde con la ayuda. */
  | { tipo: 'texto'; chatId: string }
  /** Primer mensaje de una ubicacion en tiempo real. */
  | {
      tipo: 'inicio_vivo';
      chatId: string;
      lat: number;
      lng: number;
      mensajeId: string;
      periodoS: number;
      marca: Date;
    }
  /** Una ubicacion suelta, por ejemplo la del boton "Enviar ubicacion actual". */
  | {
      tipo: 'ubicacion';
      chatId: string;
      lat: number;
      lng: number;
      mensajeId: string;
      marca: Date;
    }
  /** Una actualizacion de la ubicacion en vivo (Telegram edita el mensaje). */
  | {
      tipo: 'edicion';
      chatId: string;
      lat: number;
      lng: number;
      mensajeId: string;
      periodoS: number | null;
      marca: Date;
    }
  /** La edicion final de un mensaje de ubicacion que ya no esta en vivo. */
  | { tipo: 'detenida'; chatId: string; mensajeId: string; marca: Date }
  /** La modelo bloqueo el bot o lo volvio a desbloquear. */
  | { tipo: 'bloqueo'; chatId: string; bloqueado: boolean }
  | { tipo: 'ignorado'; razon: string };

type Registro = Record<string, unknown>;

const esRegistro = (valor: unknown): valor is Registro =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

const entero = (valor: unknown): number | null =>
  typeof valor === 'number' && Number.isSafeInteger(valor) ? valor : null;

const ignorado = (razon: string): EventoTelegram => ({
  tipo: 'ignorado',
  razon,
});

/** Campos que Telegram pone solo en un mensaje reenviado. */
const CAMPOS_DE_REENVIO = [
  'forward_origin',
  'forward_date',
  'forward_from',
  'forward_from_chat',
  'forward_sender_name',
];

function coordenadas(location: Registro): { lat: number; lng: number } | null {
  const lat = location.latitude;
  const lng = location.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function fechaDe(segundos: unknown): Date | null {
  const valor = entero(segundos);
  return valor !== null && valor > 0 ? new Date(valor * 1000) : null;
}

export function parsearUpdate(update: unknown): EventoTelegram {
  if (!esRegistro(update)) return ignorado('no es un objeto');

  if (esRegistro(update.my_chat_member)) {
    return parsearCambioDeMembresia(update.my_chat_member);
  }
  if (esRegistro(update.message)) {
    return parsearMensaje(update.message, false);
  }
  if (esRegistro(update.edited_message)) {
    return parsearMensaje(update.edited_message, true);
  }
  return ignorado('tipo de update no usado');
}

/** Solo interesa el chat privado: la ubicacion de una modelo no va a un grupo. */
function chatPrivado(chat: unknown): string | null {
  if (!esRegistro(chat) || chat.type !== 'private') return null;
  const id = entero(chat.id);
  return id === null ? null : String(id);
}

function parsearCambioDeMembresia(cambio: Registro): EventoTelegram {
  const chatId = chatPrivado(cambio.chat);
  if (!chatId) return ignorado('cambio de membresia fuera de un chat privado');
  const nuevo = cambio.new_chat_member;
  if (!esRegistro(nuevo)) return ignorado('cambio de membresia sin estado');
  // `kicked` es lo que Telegram informa cuando el usuario bloquea el bot.
  if (nuevo.status === 'kicked') {
    return { tipo: 'bloqueo', chatId, bloqueado: true };
  }
  if (nuevo.status === 'member') {
    return { tipo: 'bloqueo', chatId, bloqueado: false };
  }
  return ignorado('estado de membresia no usado');
}

function parsearMensaje(mensaje: Registro, editado: boolean): EventoTelegram {
  const chatId = chatPrivado(mensaje.chat);
  if (!chatId) return ignorado('mensaje fuera de un chat privado');

  // Un reenvio no es la ubicacion de quien lo manda: podria ser la de cualquiera.
  if (CAMPOS_DE_REENVIO.some((campo) => campo in mensaje)) {
    return ignorado('mensaje reenviado');
  }

  const mensajeId = entero(mensaje.message_id);
  const marca = fechaDe(editado ? mensaje.edit_date : mensaje.date);

  if (esRegistro(mensaje.location)) {
    const punto = coordenadas(mensaje.location);
    if (!punto || mensajeId === null || !marca) {
      return ignorado('ubicacion incompleta o fuera de rango');
    }
    const periodo = entero(mensaje.location.live_period);
    const base = { chatId, mensajeId: String(mensajeId), marca, ...punto };

    if (!editado) {
      return periodo
        ? { tipo: 'inicio_vivo', periodoS: periodo, ...base }
        : { tipo: 'ubicacion', ...base };
    }
    // Una edicion sin `live_period` es la que deja Telegram al detener la
    // comparticion. Pendiente de confirmar con un bot real.
    return periodo
      ? { tipo: 'edicion', periodoS: periodo, ...base }
      : { tipo: 'detenida', chatId, mensajeId: base.mensajeId, marca };
  }

  if (editado || typeof mensaje.text !== 'string') {
    return ignorado('mensaje sin ubicacion ni texto');
  }

  const inicio = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/.exec(mensaje.text);
  if (inicio) {
    return { tipo: 'start', chatId, codigo: inicio[1] ?? null };
  }
  return { tipo: 'texto', chatId };
}
