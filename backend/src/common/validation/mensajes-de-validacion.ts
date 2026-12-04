import { BadRequestException, ValidationPipeOptions } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/**
 * Mensajes de validacion en español.
 *
 * class-validator redacta sus mensajes por defecto en ingles
 * ("motivo must be a string", "property motivo should not exist"), y el panel
 * los mostraba junto a los mensajes propios de cada DTO, ya en español. Aqui se
 * traducen por codigo de restriccion y solo cuando el mensaje es el de fabrica:
 * uno personalizado en el DTO ("Las notas no pueden pasar de 2000 caracteres")
 * se respeta tal cual.
 *
 * El texto nunca incluye el valor recibido, el objeto validado ni el patron de
 * una expresion regular: solo el nombre del campo, que ya viaja en la peticion.
 */

type Plantilla = [RegExp, (campo: string, partes: RegExpMatchArray) => string];

/**
 * Cada plantilla reconoce la frase inglesa por defecto de su restriccion (sin
 * el nombre del campo) y arma la equivalente en español. Los argumentos
 * (limites, listas de valores) salen de la propia frase.
 */
const PLANTILLAS: Record<string, Plantilla> = {
  isString: [/^must be a string$/, (c) => `${c} debe ser un texto`],
  isNotEmpty: [/^should not be empty$/, (c) => `${c} no puede estar vacío`],
  arrayNotEmpty: [/^should not be empty$/, (c) => `${c} no puede estar vacío`],
  isDefined: [
    /^should not be null or undefined$/,
    (c) => `${c} es obligatorio`,
  ],
  isEmail: [/^must be an email$/, (c) => `${c} debe ser un correo válido`],
  isUUID: [/^must be a UUID$/, (c) => `${c} debe ser un identificador válido`],
  isIn: [
    /^must be one of the following values: (.*)$/,
    (c, p) => `${c} debe ser uno de estos valores: ${p[1]}`,
  ],
  isEnum: [
    /^must be one of the following values: (.*)$/,
    (c, p) => `${c} debe ser uno de estos valores: ${p[1]}`,
  ],
  isInt: [
    /^must be an integer number$/,
    (c) => `${c} debe ser un número entero`,
  ],
  isNumber: [
    /^must be a number conforming to the specified constraints$/,
    (c) => `${c} debe ser un número`,
  ],
  isNumberString: [
    /^must be a number string$/,
    (c) => `${c} debe ser un número`,
  ],
  isBoolean: [
    /^must be a boolean value$/,
    (c) => `${c} debe ser verdadero o falso`,
  ],
  isPositive: [
    /^must be a positive number$/,
    (c) => `${c} debe ser un número positivo`,
  ],
  isNegative: [
    /^must be a negative number$/,
    (c) => `${c} debe ser un número negativo`,
  ],
  min: [
    /^must not be less than (.*)$/,
    (c, p) => `${c} no puede ser menor que ${p[1]}`,
  ],
  max: [
    /^must not be greater than (.*)$/,
    (c, p) => `${c} no puede ser mayor que ${p[1]}`,
  ],
  minLength: [
    /^must be longer than or equal to (\d+) characters$/,
    (c, p) => `${c} debe tener al menos ${p[1]} caracteres`,
  ],
  maxLength: [
    /^must be shorter than or equal to (\d+) characters$/,
    (c, p) => `${c} no puede pasar de ${p[1]} caracteres`,
  ],
  length: [
    /^must be (longer|shorter) than or equal to (\d+) characters$/,
    (c, p) =>
      p[1] === 'longer'
        ? `${c} debe tener al menos ${p[2]} caracteres`
        : `${c} no puede pasar de ${p[2]} caracteres`,
  ],
  isArray: [/^must be an array$/, (c) => `${c} debe ser una lista`],
  arrayMinSize: [
    /^must contain at least (\d+) elements$/,
    (c, p) => `${c} debe tener al menos ${p[1]} elementos`,
  ],
  arrayMaxSize: [
    /^must contain no more than (\d+) elements$/,
    (c, p) => `${c} no puede tener más de ${p[1]} elementos`,
  ],
  isDateString: [
    /^must be a valid ISO 8601 date string$/,
    (c) => `${c} debe ser una fecha válida`,
  ],
  isISO8601: [
    /^must be a valid ISO 8601 date string$/,
    (c) => `${c} debe ser una fecha válida`,
  ],
  isDate: [
    /^must be a Date instance$/,
    (c) => `${c} debe ser una fecha válida`,
  ],
  // El patron de la expresion regular es un detalle interno: no se repite.
  matches: [
    /^must match .* regular expression$/,
    (c) => `${c} no tiene un formato válido`,
  ],
  isObject: [/^must be an object$/, (c) => `${c} debe ser un objeto`],
  isNotEmptyObject: [
    /^must be a non-empty object$/,
    (c) => `${c} no puede ser un objeto vacío`,
  ],
  isUrl: [
    /^must be a URL address$/,
    (c) => `${c} debe ser una dirección web válida`,
  ],
  isLatitude: [
    /^must be a latitude string or number$/,
    (c) => `${c} debe ser una latitud válida`,
  ],
  isLongitude: [
    /^must be a longitude string or number$/,
    (c) => `${c} debe ser una longitud válida`,
  ],
  isPhoneNumber: [
    /^must be a valid phone number$/,
    (c) => `${c} debe ser un teléfono válido`,
  ],
  isMobilePhone: [
    /^must be a phone number$/,
    (c) => `${c} debe ser un teléfono válido`,
  ],
};

/**
 * Nombres de campo del API que llegan en ingles (o en camelCase) y como se le
 * dicen a quien usa el panel. Lo que no esta aqui se muestra tal cual: es mejor
 * un nombre tecnico que uno inventado.
 */
const NOMBRES_DE_CAMPO: Record<string, string> = {
  reason: 'motivo',
  amount: 'monto',
  notes: 'notas',
  note: 'nota',
  name: 'nombre',
  email: 'correo',
  password: 'contraseña',
  phone: 'teléfono',
  address: 'dirección',
  description: 'descripción',
  status: 'estado',
  date: 'fecha',
  type: 'tipo',
  title: 'título',
  message: 'mensaje',
  platform: 'plataforma',
  sharedLink: 'enlace del viaje',
  durationHours: 'duración en horas',
  hours: 'horas',
  employeeId: 'empleada',
  driverId: 'chofer',
  serviceId: 'servicio',
  tripId: 'viaje',
  clientId: 'cliente',
  userId: 'usuario',
  latitude: 'latitud',
  longitude: 'longitud',
  paymentMethod: 'método de pago',
  startDate: 'fecha de inicio',
  endDate: 'fecha de fin',
  comment: 'comentario',
  rating: 'calificación',
};

/**
 * Restricciones que dicen de que tipo debe ser el valor. Si una falla, las
 * demas del mismo campo (largo, formato, rango) ya no tienen sentido: class
 * validator las evalua igual y salia "5 no puede pasar de 255 caracteres" donde
 * el valor ni siquiera era un texto.
 */
const RESTRICCIONES_DE_TIPO = new Set([
  'isString',
  'isNumber',
  'isInt',
  'isBoolean',
  'isArray',
  'isObject',
  'isDateString',
  'isDate',
  'isNumberString',
  'isEnum',
  'isIn',
  'isDefined',
]);

const PREFIJO_CADA_VALOR = 'each value in ';
const PREFIJO_CAMPO = 'El campo ';

/** Una frase de fabrica de class-validator esta en ingles y lleva un modal. */
const ES_DE_FABRICA = /\b(must|should)\b/;

function traducir(
  codigo: string,
  mensaje: string,
  propiedad: string,
  campo: string,
): string | null {
  // "property x should not exist" y "nested property x must be ..." no llevan
  // el nombre del campo al principio.
  if (codigo === 'whitelistValidation') {
    return `${campo} no está permitido`;
  }
  if (codigo === 'nestedValidation' || codigo === 'isNested') {
    return `${campo} debe ser un objeto o una lista`;
  }

  let resto = mensaje;
  let porValor = false;
  if (resto.startsWith(PREFIJO_CADA_VALOR)) {
    resto = resto.slice(PREFIJO_CADA_VALOR.length);
    porValor = true;
  }
  if (!resto.startsWith(`${propiedad} `)) return null;
  const frase = resto.slice(propiedad.length + 1);
  // "El campo x" pasa a "Cada valor de x" cuando el error es de un elemento.
  const nombre = porValor
    ? `Cada valor de ${campo.slice(PREFIJO_CAMPO.length)}`
    : campo;

  const plantilla = PLANTILLAS[codigo];
  if (plantilla) {
    const partes = frase.match(plantilla[0]);
    if (partes) return plantilla[1](nombre, partes);
  }
  // Frase de fabrica de una restriccion sin plantilla: mejor un mensaje
  // generico en español que dejar el ingles al usuario.
  if (ES_DE_FABRICA.test(frase)) return `${nombre} no es válido`;
  return null;
}

function recoger(
  errores: ValidationError[],
  ruta: string[],
  salida: string[],
): void {
  for (const error of errores) {
    const camino = [...ruta, error.property];
    const campo = `${PREFIJO_CAMPO}${camino
      .map((segmento) => NOMBRES_DE_CAMPO[segmento] ?? segmento)
      .join('.')}`;
    const restricciones = Object.entries(error.constraints ?? {});
    const falloElTipo = restricciones.some(([codigo]) =>
      RESTRICCIONES_DE_TIPO.has(codigo),
    );
    for (const [codigo, mensaje] of restricciones) {
      if (falloElTipo && !RESTRICCIONES_DE_TIPO.has(codigo)) continue;
      salida.push(traducir(codigo, mensaje, error.property, campo) ?? mensaje);
    }
    if (error.children?.length) recoger(error.children, camino, salida);
  }
}

/**
 * Mensajes en español de los errores de class-validator, sin repetidos y en el
 * orden en que se encontraron.
 */
export function mensajesDeValidacion(errores: ValidationError[]): string[] {
  const salida: string[] = [];
  recoger(errores, [], salida);
  return [...new Set(salida)];
}

/** `exceptionFactory` del `ValidationPipe`: mismo 400 que el de Nest, en español. */
export function exceptionFactoryEnEspanol(
  errores: ValidationError[],
): BadRequestException {
  return new BadRequestException(mensajesDeValidacion(errores));
}

/**
 * Opciones del `ValidationPipe` global. `main.ts`, los e2e y los pipes de
 * controlador las comparten para que ninguno devuelva el ingles de fabrica.
 */
export function opcionesDeValidacion(
  extra: ValidationPipeOptions = {},
): ValidationPipeOptions {
  return {
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: exceptionFactoryEnEspanol,
    ...extra,
  };
}
