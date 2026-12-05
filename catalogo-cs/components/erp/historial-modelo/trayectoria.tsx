import { formatCurrency } from "@/lib/calculations";
import { cn } from "@/lib/cn";
import { Panel } from "@/components/erp/primitives";
import type { EmployeeHistory } from "@/lib/types";

import { antiguedad, estrellas, fechaCorta } from "./formato";

/**
 * Lo que se mira para decidir si una modelo sigue: cuanto lleva, cuanto
 * trabaja, si se puede contar con ella y como se porta.
 *
 * Arriba van las senales en frases, porque "41.7 %" no dice nada sin saber
 * cuantas de esas cancelaciones fueron culpa suya. Despues, las cifras en
 * cuatro grupos con el mismo orden en que se hace la pregunta.
 */

type Senal = { texto: string; tono: "bueno" | "atencion" | "grave" };

function senales(h: EmployeeHistory): Senal[] {
  const r = h.resumen;
  const lista: Senal[] = [];
  const veces = (n: number) => (n === 1 ? "1 vez" : `${n} veces`);

  if (r.sancionesVigentes > 0)
    lista.push({
      texto: `Tiene ${r.sancionesVigentes} ${r.sancionesVigentes === 1 ? "sanción vigente" : "sanciones vigentes"}`,
      tono: "grave",
    });
  if (r.canceladosPorElla > 0)
    lista.push({
      texto:
        r.canceladosPorElla === 1
          ? "Se cayó 1 servicio por causa suya"
          : `Se cayeron ${r.canceladosPorElla} servicios por causa suya`,
      tono: "grave",
    });
  if (r.sinResponder > 0)
    lista.push({
      texto: `No respondió a tiempo ${r.sinResponder} ${r.sinResponder === 1 ? "solicitud" : "solicitudes"}`,
      tono: "atencion",
    });
  if (r.rechazados > 0)
    lista.push({
      texto: `Rechazó ${r.rechazados} ${r.rechazados === 1 ? "servicio" : "servicios"}`,
      tono: "atencion",
    });
  if (r.reasignadosAOtra > 0)
    lista.push({
      texto: `Le quitaron ${r.reasignadosAOtra} ${r.reasignadosAOtra === 1 ? "servicio" : "servicios"} para dárselos a otra`,
      tono: "atencion",
    });
  if (r.reportesAbiertos > 0)
    lista.push({
      texto: `${r.reportesAbiertos} ${r.reportesAbiertos === 1 ? "reporte de conducta sin cerrar" : "reportes de conducta sin cerrar"}`,
      tono: "atencion",
    });
  if (r.botonDePanico > 0)
    lista.push({ texto: `Activó el botón de pánico ${veces(r.botonDePanico)}`, tono: "atencion" });
  if (r.diasDesdeUltimoServicio !== null && r.diasDesdeUltimoServicio > 14)
    lista.push({
      texto: `Lleva ${r.diasDesdeUltimoServicio} días sin completar un servicio`,
      tono: "atencion",
    });
  if (r.calificacionDeClientes !== null && r.calificacionDeClientes < 3.5)
    lista.push({
      texto: `Los clientes la califican con ${r.calificacionDeClientes.toFixed(1)} de 5`,
      tono: "atencion",
    });
  if (r.clientesQueRepitieron > 0)
    lista.push({
      texto: `${r.clientesQueRepitieron} ${r.clientesQueRepitieron === 1 ? "cliente volvió" : "clientes volvieron"} a pedirla`,
      tono: "bueno",
    });
  if (r.extrasVendidos > 0 || r.extensiones > 0)
    lista.push({
      texto: `Vendió ${r.extrasVendidos} ${r.extrasVendidos === 1 ? "extra" : "extras"} y extendió ${veces(r.extensiones)}`,
      tono: "bueno",
    });
  if (r.calificacionDeClientes !== null && r.calificacionDeClientes >= 4.5)
    lista.push({
      texto: `Los clientes la califican con ${r.calificacionDeClientes.toFixed(1)} de 5`,
      tono: "bueno",
    });
  return lista;
}

const TONO_SENAL: Record<Senal["tono"], string> = {
  grave: "border-red-400/30 bg-red-400/[0.07] text-red-300",
  atencion: "border-amber-400/30 bg-amber-400/[0.07] text-amber-200",
  bueno: "border-green-400/25 bg-green-400/[0.06] text-green-300",
};

function Cifra({
  label,
  valor,
  nota,
  alerta,
}: {
  label: string;
  valor: string;
  nota?: string;
  alerta?: "atencion" | "grave";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-b border-zinc-800/60 py-2.5">
      <span className="text-[11px] text-zinc-500">{label}</span>
      <span
        className={cn(
          "font-heading text-xl font-semibold tabular-nums text-white",
          alerta === "atencion" && "text-amber-300",
          alerta === "grave" && "text-red-400",
        )}
      >
        {valor}
      </span>
      {nota ? <span className="text-[11px] text-zinc-500">{nota}</span> : null}
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <Panel title={titulo}>
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">{children}</div>
    </Panel>
  );
}

export default function Trayectoria({ historial }: { historial: EmployeeHistory }) {
  const { empleada, resumen: r } = historial;
  const lista = senales(historial);
  const si = (condicion: boolean, tono: "atencion" | "grave") =>
    condicion ? tono : undefined;

  return (
    <section aria-label="Trayectoria" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold text-zinc-100">Trayectoria</h2>
        <span className="text-xs text-zinc-500">
          {antiguedad(empleada.diasEnLaEmpresa)} en la empresa, desde el{" "}
          {fechaCorta(empleada.vinculadaEl)}
        </span>
      </div>

      {lista.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {lista.map((senal) => (
            <li
              key={senal.texto}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-[12px] font-medium",
                TONO_SENAL[senal.tono],
              )}
            >
              {senal.texto}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-zinc-500">
          Sin señales de alerta ni logros destacados todavía.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Grupo titulo="Permanencia">
          <Cifra label="En la empresa" valor={antiguedad(empleada.diasEnLaEmpresa)} nota={`Desde el ${fechaCorta(empleada.vinculadaEl)}`} />
          <Cifra
            label="Último servicio completado"
            valor={r.diasDesdeUltimoServicio === null ? "Nunca" : r.diasDesdeUltimoServicio === 0 ? "Hoy" : `Hace ${r.diasDesdeUltimoServicio} días`}
            nota={r.ultimoServicioAt ? fechaCorta(r.ultimoServicioAt) : undefined}
            alerta={si((r.diasDesdeUltimoServicio ?? 0) > 14, "atencion")}
          />
          <Cifra label="Último acceso al portal" valor={fechaCorta(empleada.ultimoAccesoAt)} nota={empleada.cuentaActiva === false ? "Cuenta desactivada" : undefined} alerta={si(empleada.cuentaActiva === false, "grave")} />
          <Cifra label="Jefe" valor={empleada.jefe ?? "Sin jefe"} nota={empleada.jefeSecundario ? `Secundario: ${empleada.jefeSecundario}` : undefined} />
        </Grupo>

        <Grupo titulo="Rendimiento">
          <Cifra label="Servicios completados" valor={String(r.finalizados)} nota={`${r.serviciosTotales} en total, ${r.enCurso} abiertos`} />
          <Cifra label="Ingreso generado" valor={formatCurrency(r.ingresoGenerado)} nota={`Ticket promedio ${formatCurrency(r.ticketPromedio)}`} />
          <Cifra label="Horas trabajadas" valor={String(r.horasTrabajadas)} nota={r.extensiones ? `${r.extensiones} extensiones, ${r.horasExtendidas} h más` : "Sin extensiones"} />
          <Cifra label="Extras vendidos" valor={String(r.extrasVendidos)} nota={formatCurrency(r.montoDeExtras)} />
          <Cifra label="Clientes distintos" valor={String(r.clientesDistintos)} nota={`${r.clientesQueRepitieron} ${r.clientesQueRepitieron === 1 ? "repitió" : "repitieron"} con ella`} />
          <Cifra label="Grupales y a mano" valor={`${r.grupales} / ${r.manuales}`} nota="Grupales / registrados a mano" />
        </Grupo>

        <Grupo titulo="Confiabilidad">
          <Cifra
            label="Tasa de cancelación"
            valor={`${r.tasaDeCancelacion} %`}
            nota={`${r.cancelados} de ${r.finalizados + r.cancelados} cerrados`}
            alerta={si(r.tasaDeCancelacion > 25, "atencion")}
          />
          <Cifra label="Cancelados por causa suya" valor={String(r.canceladosPorElla)} nota="No pudo asistir o se retrasó" alerta={si(r.canceladosPorElla > 0, "grave")} />
          <Cifra label="Aceptó / rechazó" valor={`${r.aceptados} / ${r.rechazados}`} alerta={si(r.rechazados > 0, "atencion")} />
          <Cifra label="Solicitudes sin responder" valor={String(r.sinResponder)} nota="Se pasaron a otra por no contestar" alerta={si(r.sinResponder > 0, "atencion")} />
          <Cifra label="Servicios que le quitaron" valor={String(r.reasignadosAOtra)} alerta={si(r.reasignadosAOtra > 0, "atencion")} />
          <Cifra label="Viajes" valor={String(r.viajes)} nota={r.viajesExternos ? `${r.viajesExternos} en Uber o DiDi` : "Todos con chofer propio"} />
        </Grupo>

        <Grupo titulo="Conducta y opinión">
          <Cifra label="Reportes de conducta" valor={String(r.reportesRecibidos)} nota={r.reportesAbiertos ? `${r.reportesAbiertos} sin cerrar` : "Todos cerrados"} alerta={si(r.reportesAbiertos > 0, "atencion")} />
          <Cifra label="Quejas de clientes y choferes" valor={String(r.quejas)} alerta={si(r.quejas > 0, "atencion")} />
          <Cifra label="Sanciones" valor={String(r.sancionesTotales)} nota={r.multas ? `Multas por ${formatCurrency(r.multas)}` : r.sancionesVigentes ? `${r.sancionesVigentes} vigentes` : undefined} alerta={si(r.sancionesVigentes > 0, "grave")} />
          <Cifra label="Botón de pánico" valor={String(r.botonDePanico)} alerta={si(r.botonDePanico > 0, "atencion")} />
          <Cifra label="Calificación de clientes" valor={estrellas(r.calificacionDeClientes)} nota={`${r.opinionesDeClientes} ${r.opinionesDeClientes === 1 ? "opinión" : "opiniones"}`} alerta={si(r.calificacionDeClientes !== null && r.calificacionDeClientes < 3.5, "atencion")} />
          <Cifra label="Calificación de choferes" valor={estrellas(r.calificacionDeChoferes)} nota={`${r.opinionesDeChoferes} ${r.opinionesDeChoferes === 1 ? "opinión" : "opiniones"} · ${r.mensajesConCoordinacion} ${r.mensajesConCoordinacion === 1 ? "mensaje" : "mensajes"} con coordinación`} />
        </Grupo>
      </div>
    </section>
  );
}
