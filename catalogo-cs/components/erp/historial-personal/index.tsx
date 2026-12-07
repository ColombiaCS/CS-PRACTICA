import Link from "next/link";

import { ENLACE_ESTIRADO, FILA_CLICABLE, Panel, StatusBadge } from "@/components/erp/primitives";
import { formatCurrency } from "@/lib/calculations";
import type { StaffHistory } from "@/lib/types";

import { Cifra, GrupoDeCifras as Grupo, Grupos, si } from "@/components/erp/ficha/cifras";
import { ATRIBUCION, antiguedad, fechaCorta } from "@/components/erp/ficha/formato";
import type { Senal } from "@/components/erp/ficha/senales";

/**
 * Ficha de una persona de la oficina (jefe, admin o auditor). Lo que se juzga
 * de un jefe es como atiende lo que le llega y como le va a su equipo; por eso
 * el resumen va en ese orden y el equipo tiene su propia pestana.
 */

export const ROL: Record<string, string> = {
  jefe: "Jefe",
  admin: "Administrador",
  auditor: "Auditor",
};

export function senalesDelPersonal(h: StaffHistory): Senal[] {
  const r = h.resumen;
  const lista: Senal[] = [];
  const cerrados = r.completados + r.cancelados;
  const tasa = cerrados > 0 ? Math.round((r.cancelados / cerrados) * 100) : 0;
  const conSancion = h.equipo.filter((e) => e.sancionesVigentes > 0).length;

  if (!h.persona.activo) lista.push({ texto: "Su cuenta está desactivada", tono: "grave" });
  if (r.minutosParaAtender !== null && r.minutosParaAtender > 15)
    lista.push({ texto: `Tarda ${r.minutosParaAtender} min en atender una solicitud`, tono: "atencion" });
  if (cerrados >= 5 && tasa > 30)
    lista.push({ texto: `Se cancela el ${tasa} % de las solicitudes que le llegan`, tono: "atencion" });
  if (r.rechazados > 0)
    lista.push({ texto: `Rechazó ${r.rechazados} ${r.rechazados === 1 ? "solicitud" : "solicitudes"}`, tono: "atencion" });
  if (r.entregasDeshechas > 0)
    lista.push({ texto: `Deshizo ${r.entregasDeshechas} ${r.entregasDeshechas === 1 ? "entrega de efectivo" : "entregas de efectivo"}`, tono: "atencion" });
  if (conSancion > 0)
    lista.push({ texto: `${conSancion} de su equipo con sanción vigente`, tono: "atencion" });
  if (r.minutosParaAtender !== null && r.minutosParaAtender <= 5)
    lista.push({ texto: `Atiende en ${r.minutosParaAtender} min`, tono: "bueno" });
  if (r.completados > 0)
    lista.push({ texto: `${r.completados} servicios completados en su equipo`, tono: "bueno" });
  return lista;
}

export function ResumenDelPersonal({ historial }: { historial: StaffHistory }) {
  const { persona, resumen: r } = historial;
  const cerrados = r.completados + r.cancelados;
  const tasa = cerrados > 0 ? Math.round((r.cancelados / cerrados) * 100) : 0;
  return (
    <Grupos>
      <Grupo titulo="Permanencia">
        <Cifra label="En la empresa" valor={antiguedad(persona.diasEnLaEmpresa)} nota={`Desde el ${fechaCorta(persona.altaEl)}`} />
        <Cifra label="Último acceso" valor={fechaCorta(persona.ultimoAccesoAt)} nota={persona.activo ? undefined : "Cuenta desactivada"} alerta={si(!persona.activo, "grave")} />
        <Cifra label="Rol" valor={ROL[persona.rol] ?? persona.rol} />
        <Cifra label="Equipo" valor={String(r.equipo)} nota={r.equipoSecundario ? `Y secundario de ${r.equipoSecundario}` : "Modelos a su cargo"} />
      </Grupo>

      <Grupo titulo="Solicitudes que le llegan">
        <Cifra label="Recibidas" valor={String(r.solicitudes)} nota={`${r.completados} completadas, ${r.enCurso} abiertas`} />
        <Cifra label="Se cancelaron" valor={`${tasa} %`} nota={`${r.cancelados} de ${cerrados} cerradas`} alerta={si(cerrados >= 5 && tasa > 30, "atencion")} />
        <Cifra label="Tarda en atender" valor={r.minutosParaAtender === null ? "Sin datos" : `${r.minutosParaAtender} min`} alerta={si((r.minutosParaAtender ?? 0) > 15, "atencion")} />
        <Cifra label="Canceló / rechazó" valor={`${r.canceladosPorEl} / ${r.rechazados}`} />
        <Cifra label="Ingreso de su equipo" valor={formatCurrency(r.ingresoGestionado)} nota="Servicios completados" />
        <Cifra label="Chats tomados" valor={String(r.chatsTomados)} />
      </Grupo>

      <Grupo titulo="Dinero que movió">
        <Cifra label="Efectivo registrado" valor={formatCurrency(r.efectivoRegistrado)} nota={r.entregasDeshechas ? `${r.entregasDeshechas} entregas deshechas` : "Ninguna deshecha"} alerta={si(r.entregasDeshechas > 0, "atencion")} />
        <Cifra label="Comprobantes revisados" valor={String(r.comprobantesRevisados)} nota={`${r.pagosConfirmados} pagos confirmados`} />
        <Cifra label="Deudas registradas" valor={String(r.deudasRegistradas)} />
        <Cifra label="Servicios a mano resueltos" valor={String(r.manualesResueltos)} />
      </Grupo>

      <Grupo titulo="Sobre otras personas">
        <Cifra label="Sanciones aplicadas" valor={String(r.sancionesAplicadas)} />
        <Cifra label="Perfiles editados" valor={String(r.perfilesEditados)} nota="Cambios en modelos, choferes o cuentas" />
      </Grupo>
    </Grupos>
  );
}

export function EquipoDelJefe({ equipo }: { equipo: StaffHistory["equipo"] }) {
  return (
    <Panel title="Su equipo" subtitle="Últimos 30 días de cada modelo" flush>
      {equipo.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">No tiene modelos a su cargo.</p>
      ) : (
        <ul className="flex flex-col">
          {equipo.map((m) => (
            <li key={m.empleadaId} className={`flex flex-col gap-1 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5 ${FILA_CLICABLE}`}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/modelos/${m.empleadaId}`} className={`font-semibold text-white hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}>
                    {m.nombre}
                  </Link>
                  {!m.principal ? <StatusBadge tone="zinc">Secundario</StatusBadge> : null}
                  {m.sancionesVigentes > 0 ? <StatusBadge tone="red">Sanción vigente</StatusBadge> : null}
                  {m.enJornada === false ? <StatusBadge tone="amber">Fuera de jornada</StatusBadge> : null}
                </div>
                <span className="text-[13px] tabular-nums text-zinc-300">{formatCurrency(m.ingreso30)}</span>
              </div>
              <span className="text-[11px] text-zinc-500">
                {m.completados30} completados · {m.cancelados30} cancelados
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function CancelacionesDelPersonal({
  cancelaciones,
}: {
  cancelaciones: StaffHistory["cancelaciones"];
}) {
  return (
    <Panel title="Lo que canceló" subtitle="Motivo y a quién se atribuye" flush>
      {cancelaciones.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">No ha cancelado servicios.</p>
      ) : (
        <ul className="flex flex-col">
          {cancelaciones.map((c) => {
            const atribucion = ATRIBUCION[c.atribuidaA] ?? ATRIBUCION.ninguno;
            return (
              <li key={c.motivo} className="flex items-center justify-between gap-3 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white">{c.motivo}</span>
                  <StatusBadge tone={atribucion.tone}>{atribucion.label}</StatusBadge>
                </div>
                <span className="text-[13px] tabular-nums text-zinc-300">{c.cantidad}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
