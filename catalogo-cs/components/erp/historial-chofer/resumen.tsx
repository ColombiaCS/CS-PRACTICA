import { formatCurrency } from "@/lib/calculations";
import type { DriverHistory } from "@/lib/types";

import { Cifra, GrupoDeCifras as Grupo, Grupos, si } from "@/components/erp/ficha/cifras";
import { antiguedad, estrellas, fechaCorta } from "@/components/erp/ficha/formato";
import type { Senal } from "@/components/erp/ficha/senales";

/**
 * Lo que se mira para decidir si un chofer sigue: si toma los viajes que le
 * ofrecen y rapido, si los termina, como lo tratan las modelos y su conducta.
 */
export function senalesDelChofer(h: DriverHistory): Senal[] {
  const r = h.resumen;
  const lista: Senal[] = [];

  if (r.sancionesVigentes > 0)
    lista.push({
      texto: `Tiene ${r.sancionesVigentes} ${r.sancionesVigentes === 1 ? "sanción vigente" : "sanciones vigentes"}`,
      tono: "grave",
    });
  if (h.chofer.cuentaActiva === false)
    lista.push({ texto: "Su cuenta está desactivada", tono: "grave" });
  if (r.tasaDeAceptacion !== null && r.tasaDeAceptacion < 60)
    lista.push({
      texto: `Solo toma el ${r.tasaDeAceptacion} % de los viajes que le ofrecen`,
      tono: "atencion",
    });
  if (h.chofer.rechazosSeguidos >= 2)
    lista.push({
      texto: `Lleva ${h.chofer.rechazosSeguidos} rechazos seguidos`,
      tono: "atencion",
    });
  if (r.viajesQuitados > 0)
    lista.push({
      texto: `Le quitaron ${r.viajesQuitados} ${r.viajesQuitados === 1 ? "viaje" : "viajes"}`,
      tono: "atencion",
    });
  if (r.minutosParaAceptar !== null && r.minutosParaAceptar > 5)
    lista.push({
      texto: `Tarda ${r.minutosParaAceptar} min en aceptar`,
      tono: "atencion",
    });
  if (r.reportesAbiertos > 0)
    lista.push({
      texto: `${r.reportesAbiertos} ${r.reportesAbiertos === 1 ? "reporte sin cerrar" : "reportes sin cerrar"}`,
      tono: "atencion",
    });
  if (r.calificacionDeModelos !== null && r.calificacionDeModelos < 3.5)
    lista.push({
      texto: `Las modelos lo califican con ${r.calificacionDeModelos.toFixed(1)} de 5`,
      tono: "atencion",
    });
  if (r.diasDesdeUltimoViaje !== null && r.diasDesdeUltimoViaje > 14)
    lista.push({
      texto: `Lleva ${r.diasDesdeUltimoViaje} días sin completar un viaje`,
      tono: "atencion",
    });
  if (r.calificacionDeModelos !== null && r.calificacionDeModelos >= 4.5)
    lista.push({
      texto: `Las modelos lo califican con ${r.calificacionDeModelos.toFixed(1)} de 5`,
      tono: "bueno",
    });
  if (r.tasaDeAceptacion !== null && r.tasaDeAceptacion >= 90 && r.ofertasRecibidas >= 5)
    lista.push({ texto: `Toma el ${r.tasaDeAceptacion} % de los viajes`, tono: "bueno" });
  return lista;
}

export default function ResumenDelChofer({ historial }: { historial: DriverHistory }) {
  const { chofer, resumen: r } = historial;
  return (
    <Grupos>
      <Grupo titulo="Permanencia">
        <Cifra label="En la empresa" valor={antiguedad(chofer.diasEnLaEmpresa)} nota={`Desde el ${fechaCorta(chofer.altaEl)}`} />
        <Cifra
          label="Último viaje completado"
          valor={r.diasDesdeUltimoViaje === null ? "Nunca" : r.diasDesdeUltimoViaje === 0 ? "Hoy" : `Hace ${r.diasDesdeUltimoViaje} días`}
          nota={r.ultimoViajeAt ? fechaCorta(r.ultimoViajeAt) : undefined}
          alerta={si((r.diasDesdeUltimoViaje ?? 0) > 14, "atencion")}
        />
        <Cifra label="Último acceso al portal" valor={fechaCorta(chofer.ultimoAccesoAt)} nota={chofer.cuentaActiva === false ? "Cuenta desactivada" : undefined} alerta={si(chofer.cuentaActiva === false, "grave")} />
        <Cifra label="Vehículo" valor={chofer.placa ?? "Sin placa"} nota={chofer.vehiculo ?? "Sin datos del vehículo"} />
      </Grupo>

      <Grupo titulo="Viajes">
        <Cifra label="Completados" valor={String(r.completados)} nota={`${r.viajesTotales} en total, ${r.enCurso} abiertos`} />
        <Cifra label="Cancelados" valor={String(r.cancelados)} alerta={si(r.cancelados > 0 && r.cancelados >= r.completados, "atencion")} />
        <Cifra label="Modelos distintas" valor={String(r.modelosDistintas)} />
        <Cifra label="Duración promedio" valor={r.minutosDeViaje === null ? "Sin datos" : `${r.minutosDeViaje} min`} />
      </Grupo>

      <Grupo titulo="Cómo responde">
        <Cifra
          label="Toma los viajes que le ofrecen"
          valor={r.tasaDeAceptacion === null ? "Sin ofertas" : `${r.tasaDeAceptacion} %`}
          nota={`${r.ofertasRecibidas - r.ofertasNoTomadas} de ${r.ofertasRecibidas} ofertas`}
          alerta={si(r.tasaDeAceptacion !== null && r.tasaDeAceptacion < 60, "atencion")}
        />
        <Cifra label="Tarda en aceptar" valor={r.minutosParaAceptar === null ? "Sin datos" : `${r.minutosParaAceptar} min`} alerta={si((r.minutosParaAceptar ?? 0) > 5, "atencion")} />
        <Cifra label="Viajes que le quitaron" valor={String(r.viajesQuitados)} nota={`Recibió ${r.viajesRecibidos} de otros`} alerta={si(r.viajesQuitados > 0, "atencion")} />
        <Cifra label="Rechazos seguidos" valor={String(chofer.rechazosSeguidos)} alerta={si(chofer.rechazosSeguidos >= 2, "atencion")} />
      </Grupo>

      <Grupo titulo="Dinero y conducta">
        <Cifra label="Ganado en viajes" valor={formatCurrency(r.ganancia)} nota={`Tarifa promedio ${formatCurrency(r.tarifaPromedio)}`} />
        <Cifra label="Semanas pagadas" valor={String(r.semanasPagadas)} nota={r.pendienteDePago ? `Pendiente ${formatCurrency(r.pendienteDePago)}` : "Nada pendiente"} />
        <Cifra label="Calificación de modelos" valor={estrellas(r.calificacionDeModelos)} nota={`${r.opinionesDeModelos} ${r.opinionesDeModelos === 1 ? "opinión" : "opiniones"} · ${r.encuestasHechas} encuestas llenadas`} alerta={si(r.calificacionDeModelos !== null && r.calificacionDeModelos < 3.5, "atencion")} />
        <Cifra
          label="Reportes y sanciones"
          valor={`${r.reportesRecibidos} / ${r.sancionesTotales}`}
          nota={r.multas ? `Multas por ${formatCurrency(r.multas)}` : `${r.reportesHechos} reportes hechos por él`}
          alerta={si(r.sancionesVigentes > 0, "grave") ?? si(r.reportesAbiertos > 0, "atencion")}
        />
      </Grupo>
    </Grupos>
  );
}
