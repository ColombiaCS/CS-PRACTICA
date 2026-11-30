/**
 * Normaliza un telefono al formato E.164 con el que se manda el SMS y con el
 * que se compara para que dos cuentas no verifiquen el mismo numero.
 *
 * El negocio se opera desde Mexico, asi que un numero de diez digitos sin
 * lada se toma como mexicano (+52). Acepta lo que la gente teclea: espacios,
 * guiones, parentesis, el prefijo 52 o el 521 antiguo de los celulares.
 * Devuelve `null` si lo que llega no puede ser un telefono.
 */
export function normalizarTelefono(crudo: string): string | null {
  const texto = crudo.trim();
  if (!texto) return null;
  const conMas = texto.startsWith('+');
  const digitos = texto.replace(/\D/g, '');
  if (!digitos) return null;

  if (conMas) {
    // Numero internacional escrito completo: E.164 admite de 8 a 15 digitos.
    return digitos.length >= 8 && digitos.length <= 15 ? `+${digitos}` : null;
  }
  if (digitos.length === 10) return `+52${digitos}`;
  // 52 + 10 digitos, o el 521 + 10 que se usaba antes para celulares.
  if (digitos.length === 12 && digitos.startsWith('52')) return `+${digitos}`;
  if (digitos.length === 13 && digitos.startsWith('521')) {
    return `+52${digitos.slice(3)}`;
  }
  return null;
}

/** Oculta el numero salvo los ultimos cuatro digitos, para mostrarlo al cliente. */
export function enmascararTelefono(telefono: string): string {
  const ultimos = telefono.slice(-4);
  return `${'*'.repeat(Math.max(telefono.length - 4, 0))}${ultimos}`;
}
