import { Panel, PersonCell } from "@/components/erp/primitives";
import { Cifra } from "@/components/erp/ficha/cifras";
import type { ServiceRecord } from "@/lib/types";

const ROL_DEL_JEFE: Record<string, string> = {
  admin: "Administración responsable",
  jefe: "Jefe responsable",
};

/**
 * Quien estuvo en el servicio, con nombre y enlace a su ficha, y quien tomo
 * cada decision (atenderlo, cancelarlo, pasarlo a otra modelo, cerrarlo).
 */
export function PersonasDelServicio({ expediente }: { expediente: ServiceRecord }) {
  const { personas } = expediente;
  const decisiones: Array<[string, string | null]> = [
    ["Atendió la solicitud", personas.atendidoPor],
    ["La pasó a otra modelo", personas.reasignadoPor],
    ["La canceló", personas.canceladoPor],
    ["La cerró la oficina", personas.cerradoPor],
    ["La anuló", personas.anuladoPor],
  ];

  return (
    <Panel title="Personas">
      <div className="flex flex-col gap-4">
        <PersonCell
          name={personas.modelo?.nombre ?? "Sin modelo"}
          meta={
            personas.modeloAnterior
              ? `Modelo · antes la tenía ${personas.modeloAnterior.nombre}`
              : "Modelo"
          }
          href={personas.modelo ? `/admin/modelos/${personas.modelo.id}` : undefined}
          enmarcada
        />
        <PersonCell
          name={personas.cliente?.nombre ?? personas.clienteLibre ?? "Cliente sin nombre"}
          meta={
            personas.cliente
              ? personas.cliente.serviciosAntes > 0
                ? `Cliente · ${personas.cliente.serviciosAntes} servicios antes de este`
                : "Cliente · primer servicio"
              : "Cliente sin cuenta, registrado a mano"
          }
          href={personas.cliente ? `/admin/clientes/${personas.cliente.id}` : undefined}
          enmarcada
        />
        {personas.jefe ? (
          <PersonCell
            name={personas.jefe.nombre}
            meta={ROL_DEL_JEFE[personas.jefe.rol] ?? "Responsable"}
            href={`/admin/jefes/${personas.jefe.id}`}
            enmarcada
          />
        ) : null}
        {expediente.viajes
          .filter((viaje) => viaje.chofer)
          .map((viaje) => (
            <PersonCell
              key={viaje.id}
              name={viaje.chofer!.nombre}
              meta={`Chofer de ${viaje.tipo === "ida" ? "la ida" : "el regreso"}`}
              href={`/admin/drivers/${viaje.chofer!.id}`}
              enmarcada
            />
          ))}

        {decisiones.some(([, valor]) => valor) ? (
          <dl className="flex flex-col border-t border-zinc-800 pt-3">
            {decisiones
              .filter(([, valor]) => valor)
              .map(([label, valor]) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-4 py-1.5 text-[13px]"
                >
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="text-right font-semibold text-zinc-200">{valor}</dd>
                </div>
              ))}
          </dl>
        ) : null}
      </div>
    </Panel>
  );
}

const minutos = (valor: number | null) =>
  valor === null ? "No ocurrió" : `${valor} min`;

/** Cuanto tardo cada paso. Solo se colorea lo que se sale de lo normal. */
export function TiemposDelServicio({ expediente }: { expediente: ServiceRecord }) {
  const { tiempos } = expediente;
  const retraso = tiempos.minutosDeRetrasoAlEmpezar;
  return (
    <Panel title="Tiempos">
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-3">
        <Cifra
          label="Para atender la solicitud"
          valor={minutos(tiempos.minutosParaAtender)}
          alerta={(tiempos.minutosParaAtender ?? 0) > 15 ? "atencion" : undefined}
        />
        <Cifra
          label="Para que la modelo aceptara"
          valor={minutos(tiempos.minutosParaQueAceptaraLaModelo)}
          alerta={(tiempos.minutosParaQueAceptaraLaModelo ?? 0) > 10 ? "atencion" : undefined}
        />
        <Cifra
          label="Inicio contra lo previsto"
          valor={
            retraso === null
              ? "Sin dato"
              : retraso > 0
                ? `${retraso} min tarde`
                : retraso < 0
                  ? `${-retraso} min antes`
                  : "A tiempo"
          }
          alerta={(retraso ?? 0) > 15 ? "atencion" : undefined}
        />
      </div>
    </Panel>
  );
}
