import type { Senal } from "@/components/erp/ficha/senales";
import { formatCurrency } from "@/lib/calculations";
import type { Service, ServiceRecord } from "@/lib/types";

/** Umbrales a partir de los cuales un tiempo deja de ser normal. */
const MINUTOS_PARA_ATENDER = 15;
const MINUTOS_PARA_ACEPTAR = 10;
const MINUTOS_DE_RETRASO = 15;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Lo que hay que saber del servicio antes de leer el resto: si se cayo y por
 * culpa de quien, si hubo panico o reportes, si algo tardo de mas, si quedo
 * dinero pendiente. Lo bueno tambien cuenta, pero va despues.
 */
export function senalesDelServicio(service: Service, expediente: ServiceRecord): Senal[] {
  const senales: Senal[] = [];
  const { tiempos, personas, conducta, cancelacion } = expediente;

  if (cancelacion) {
    senales.push({
      texto:
        cancelacion.atribuidaA === "empleada"
          ? `Cancelado por la modelo: ${cancelacion.motivo.toLowerCase()}`
          : `Cancelado: ${cancelacion.motivo.toLowerCase()}`,
      tono: cancelacion.atribuidaA === "empleada" ? "grave" : "atencion",
    });
  }
  if (expediente.eventos.some((e) => e.titulo === "La modelo activó el botón de pánico")) {
    senales.push({ texto: "La modelo activó el botón de pánico", tono: "grave" });
  }
  if (conducta.reportes.length > 0) {
    senales.push({
      texto: plural(conducta.reportes.length, "reporte de conducta", "reportes de conducta"),
      tono: "grave",
    });
  }
  const malas = conducta.calificaciones.filter((c) => c.estrellas <= 2);
  if (malas.length > 0) {
    senales.push({
      texto: plural(malas.length, "calificación de 2 o menos", "calificaciones de 2 o menos"),
      tono: "atencion",
    });
  }
  const saldo = Number(service.pendingBalance ?? 0);
  if (service.estado === "finalizado" && saldo > 0) {
    senales.push({ texto: `Quedó un saldo de ${formatCurrency(saldo)}`, tono: "atencion" });
  }
  if ((tiempos.minutosParaAtender ?? 0) > MINUTOS_PARA_ATENDER) {
    senales.push({
      texto: `La solicitud tardó ${tiempos.minutosParaAtender} min en atenderse`,
      tono: "atencion",
    });
  }
  if ((tiempos.minutosParaQueAceptaraLaModelo ?? 0) > MINUTOS_PARA_ACEPTAR) {
    senales.push({
      texto: `La modelo tardó ${tiempos.minutosParaQueAceptaraLaModelo} min en aceptar`,
      tono: "atencion",
    });
  }
  if ((tiempos.minutosDeRetrasoAlEmpezar ?? 0) > MINUTOS_DE_RETRASO) {
    senales.push({
      texto: `Empezó ${tiempos.minutosDeRetrasoAlEmpezar} min tarde`,
      tono: "atencion",
    });
  }
  if (personas.modeloAnterior) {
    senales.push({
      texto: `Se pasó de ${personas.modeloAnterior.nombre} a ${personas.modelo?.nombre ?? "otra modelo"}`,
      tono: "atencion",
    });
  }
  const corregidos = expediente.viajes.filter((v) => v.choferAnterior).length;
  if (corregidos > 0) {
    senales.push({
      texto: plural(corregidos, "viaje cambió de chofer", "viajes cambiaron de chofer"),
      tono: "atencion",
    });
  }
  const pendientes = conducta.alertas.filter((a) => !a.atendida).length;
  if (pendientes > 0) {
    senales.push({
      texto: plural(pendientes, "alerta del chat sin atender", "alertas del chat sin atender"),
      tono: "atencion",
    });
  }

  const horasExtra = expediente.extensiones.reduce((suma, x) => suma + x.horas, 0);
  if (horasExtra > 0) {
    senales.push({ texto: `Se extendió ${horasExtra} h`, tono: "bueno" });
  }
  if (expediente.extras.length > 0) {
    senales.push({
      texto: plural(expediente.extras.length, "extra vendido", "extras vendidos"),
      tono: "bueno",
    });
  }
  const delCliente = conducta.calificaciones.find((c) => c.de.endsWith("(cliente)"));
  if (delCliente && delCliente.estrellas >= 5) {
    senales.push({ texto: "El cliente la calificó con 5", tono: "bueno" });
  }
  if ((personas.cliente?.serviciosAntes ?? 0) >= 3) {
    senales.push({
      texto: `Cliente recurrente: ${personas.cliente?.serviciosAntes} servicios antes`,
      tono: "bueno",
    });
  }
  return senales;
}
