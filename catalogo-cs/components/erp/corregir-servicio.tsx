"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { Panel } from "@/components/erp/primitives";
import {
  cambiarEstadoFinalAction,
  corregirExtensionAction,
  corregirExtraAction,
  corregirServicioAction,
  quitarExtensionAction,
  quitarExtraAction,
  type CorreccionDelServicio,
  type ResultadoDeCorreccion,
} from "@/lib/actions/correcciones-del-servicio";
import { desdeHoraDelNegocio, paraInputDeFechaHora } from "@/lib/locale";
import type { ResultadoAccion } from "@/lib/resultado-accion";

/**
 * Seccion "Corregir" del expediente de un servicio. Solo la ve el admin.
 *
 * Todo lo que se cambia aqui pide un motivo y deja un asiento con el antes y el
 * despues. Los importes no se calculan en pantalla: se manda el dato corregido
 * (horas, precio, descuento...) y la base recalcula los totales. Un servicio
 * cerrado solo puede pasar de finalizado a cancelado o al reves; nunca vuelve a
 * pendiente, agendado ni en curso.
 */

export type ExtraCorregible = {
  id: string;
  nombre: string;
  precio: number;
  metodoPago: string | null;
};

export type ExtensionCorregible = {
  id: string;
  horas: number;
  monto: number;
};

export type ServicioCorregible = {
  id: string;
  estado: string;
  serviceType?: "individual" | "grupal";
  metodoPago: string;
  duracionPactadaHoras: string | number;
  duracionFinalHoras: string | number | null;
  precioBaseHoraPactado: string | number;
  descuentoClientePorcentaje?: string | number | null;
  customerTransportCharge?: string | number | null;
  totalTransporte?: string | number | null;
  horaInicioServicio?: string | null;
  horaFinServicio?: string | null;
};

const CAMPO =
  "min-h-11 w-full rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-base text-zinc-100 outline-none focus:border-[#C5A55A]/50 aria-[invalid=true]:border-red-400/60";

const BOTON_DORADO =
  "min-h-11 rounded-xl border border-[#C5A55A]/50 px-4 py-2 text-[12px] font-semibold text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-50";

const BOTON_NEUTRO =
  "min-h-11 rounded-xl border border-zinc-800 px-4 py-2 text-[12px] font-semibold text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white disabled:opacity-50";

const num = (valor: unknown) => Number(valor ?? 0) || 0;

/** Texto de un campo numerico; vacio si no hay dato. */
const texto = (valor: unknown) =>
  valor === null || valor === undefined || valor === "" ? "" : String(Number(valor));

function Campo({
  etiqueta,
  ayuda,
  error,
  children,
  id,
}: {
  etiqueta: string;
  ayuda?: string;
  error?: string | null;
  children: ReactNode;
  id: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
        {etiqueta}
      </label>
      {children}
      <p
        id={`${id}-ayuda`}
        role={error ? "alert" : undefined}
        className={error ? "text-[11px] text-red-400" : "text-[11px] text-zinc-600"}
      >
        {error ?? ayuda ?? ""}
      </p>
    </div>
  );
}

/** Avisa del resultado y, si hay que recargar, lo hace. Devuelve si salio bien. */
function useResultado() {
  const router = useRouter();
  return (resultado: ResultadoAccion<ResultadoDeCorreccion | void>, exito: string) => {
    if (!resultado.ok) {
      toast.error(resultado.error);
      return false;
    }
    const sincronizado =
      resultado.data && "sincronizado" in resultado.data ? resultado.data.sincronizado : true;
    if (sincronizado === false) {
      toast.warning(
        `${exito} Falta rehacer el registro de liquidación: usa "Resincronizar" en la conciliación.`,
      );
    } else {
      toast.success(exito);
    }
    router.refresh();
    return true;
  };
}

export default function CorregirServicio({
  servicio,
  extras,
  extensiones,
}: {
  servicio: ServicioCorregible;
  extras: ExtraCorregible[];
  extensiones: ExtensionCorregible[];
}) {
  const [abierto, setAbierto] = useState(false);

  return (
    <Panel
      title="Corregir"
      subtitle="Solo administración. Cada cambio pide un motivo y queda en el historial."
      action={
        <button
          type="button"
          aria-expanded={abierto}
          onClick={() => setAbierto((valor) => !valor)}
          className={BOTON_NEUTRO}
        >
          {abierto ? "Ocultar" : "Abrir"}
        </button>
      }
    >
      {abierto ? (
        <div className="flex flex-col gap-8">
          <DatosDelServicio servicio={servicio} />
          <EstadoFinal servicio={servicio} />
          {extras.length > 0 || extensiones.length > 0 ? (
            <ExtrasYExtensiones
              servicioId={servicio.id}
              extras={extras}
              extensiones={extensiones}
              grupal={servicio.serviceType === "grupal"}
            />
          ) : null}
        </div>
      ) : (
        <p className="text-[13px] text-zinc-500">
          Importes, horas reales, estado final, extras y extensiones.
        </p>
      )}
    </Panel>
  );
}

function DatosDelServicio({ servicio }: { servicio: ServicioCorregible }) {
  const id = useId();
  const resultado = useResultado();
  const [pendiente, startTransition] = useTransition();
  const grupal = servicio.serviceType === "grupal";
  const finalizado = servicio.estado === "finalizado";
  const puedeHoraInicio = servicio.estado === "en_curso" || finalizado;

  const inicial = {
    duracion: texto(servicio.duracionPactadaHoras),
    precio: texto(servicio.precioBaseHoraPactado),
    metodo: servicio.metodoPago,
    descuento: texto(servicio.descuentoClientePorcentaje ?? 0),
    transporte: texto(servicio.customerTransportCharge ?? servicio.totalTransporte ?? 0),
    inicio: servicio.horaInicioServicio
      ? paraInputDeFechaHora(new Date(servicio.horaInicioServicio))
      : "",
    fin: servicio.horaFinServicio ? paraInputDeFechaHora(new Date(servicio.horaFinServicio)) : "",
    duracionFinal: texto(servicio.duracionFinalHoras),
  };
  const [valores, setValores] = useState(inicial);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [cambios, setCambios] = useState<CorreccionDelServicio | null>(null);

  const poner = (campo: keyof typeof inicial) => (valor: string) =>
    setValores((previo) => ({ ...previo, [campo]: valor }));

  /** Compara con lo guardado y arma solo lo que cambio; marca lo invalido. */
  function revisar() {
    const nuevo: CorreccionDelServicio = {};
    const fallos: Record<string, string> = {};
    const numero = (clave: keyof typeof inicial, minimo: number, maximo: number) => {
      const valor = Number(valores[clave].replace(",", "."));
      if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
        fallos[clave] = `Debe estar entre ${minimo} y ${maximo}.`;
        return null;
      }
      return valor;
    };

    if (!grupal) {
      if (valores.duracion !== inicial.duracion) {
        const horas = numero("duracion", 0.25, 24);
        if (horas !== null && Math.round(horas * 100) % 25 !== 0)
          fallos.duracion = "Las horas van en múltiplos de 0.25.";
        else if (horas !== null) nuevo.duracionPactadaHoras = horas;
      }
      if (valores.precio !== inicial.precio) {
        const precio = numero("precio", 0.01, 1_000_000);
        if (precio !== null) nuevo.precioBaseHoraPactado = precio;
      }
      if (valores.metodo !== inicial.metodo)
        nuevo.metodoPago = valores.metodo as CorreccionDelServicio["metodoPago"];
      if (valores.descuento !== inicial.descuento) {
        const descuento = numero("descuento", 0, 100);
        if (descuento !== null) nuevo.descuentoClientePorcentaje = descuento;
      }
      if (valores.transporte !== inicial.transporte) {
        const transporte = numero("transporte", 0, 1_000_000);
        if (transporte !== null) nuevo.customerTransportCharge = transporte;
      }
    }
    if (puedeHoraInicio && valores.inicio !== inicial.inicio) {
      const fecha = desdeHoraDelNegocio(valores.inicio);
      if (fecha) nuevo.horaInicioServicio = fecha.toISOString();
      else fallos.inicio = "Escribe una fecha y hora válidas.";
    }
    if (finalizado && valores.fin !== inicial.fin) {
      const fecha = desdeHoraDelNegocio(valores.fin);
      if (fecha) nuevo.horaFinServicio = fecha.toISOString();
      else fallos.fin = "Escribe una fecha y hora válidas.";
    }
    if (finalizado && valores.duracionFinal !== inicial.duracionFinal) {
      const horas = numero("duracionFinal", 0, 99);
      if (horas !== null) nuevo.duracionFinalHoras = horas;
    }

    setErrores(fallos);
    if (Object.keys(fallos).length > 0) return;
    if (Object.keys(nuevo).length === 0) {
      toast.info("No hay cambios por guardar.");
      return;
    }
    setCambios(nuevo);
  }

  async function confirmar(motivo: string) {
    if (!cambios) return false;
    return new Promise<boolean>((resolver) => {
      startTransition(async () => {
        const salio = resultado(
          await corregirServicioAction(servicio.id, cambios, motivo),
          "Servicio corregido. Los totales los recalculó el sistema.",
        );
        if (salio) setCambios(null);
        resolver(salio);
      });
    });
  }

  return (
    <section aria-labelledby={`${id}-titulo`} className="flex flex-col gap-4">
      <h3 id={`${id}-titulo`} className="font-heading text-sm font-semibold text-zinc-200">
        Importes y horas
      </h3>
      {grupal ? (
        <p className="text-[12px] text-zinc-500">
          Un servicio grupal cambia su importe desde el servicio grupal. Aquí solo se corrigen las
          horas reales.
        </p>
      ) : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {!grupal ? (
          <>
            <Campo
              id={`${id}-duracion`}
              etiqueta="Duración pactada (h)"
              ayuda="Múltiplos de 0.25. Incluye las extensiones."
              error={errores.duracion}
            >
              <input
                id={`${id}-duracion`}
                name="duracionPactadaHoras"
                inputMode="decimal"
                value={valores.duracion}
                onChange={(e) => poner("duracion")(e.target.value)}
                aria-invalid={Boolean(errores.duracion)}
                aria-describedby={`${id}-duracion-ayuda`}
                className={CAMPO}
              />
            </Campo>
            <Campo
              id={`${id}-precio`}
              etiqueta="Precio base por hora"
              ayuda="Pesos mexicanos."
              error={errores.precio}
            >
              <input
                id={`${id}-precio`}
                name="precioBaseHoraPactado"
                inputMode="decimal"
                value={valores.precio}
                onChange={(e) => poner("precio")(e.target.value)}
                aria-invalid={Boolean(errores.precio)}
                aria-describedby={`${id}-precio-ayuda`}
                className={CAMPO}
              />
            </Campo>
            <Campo id={`${id}-metodo`} etiqueta="Método de pago">
              <select
                id={`${id}-metodo`}
                name="metodoPago"
                value={valores.metodo}
                onChange={(e) => poner("metodo")(e.target.value)}
                className={CAMPO}
              >
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="transferencia">Transferencia</option>
                {valores.metodo === "mixto" ? <option value="mixto">Mixto</option> : null}
              </select>
            </Campo>
            <Campo
              id={`${id}-descuento`}
              etiqueta="Descuento al cliente (%)"
              ayuda="Sobre la base. El importe lo calcula el sistema."
              error={errores.descuento}
            >
              <input
                id={`${id}-descuento`}
                name="descuentoClientePorcentaje"
                inputMode="decimal"
                value={valores.descuento}
                onChange={(e) => poner("descuento")(e.target.value)}
                aria-invalid={Boolean(errores.descuento)}
                aria-describedby={`${id}-descuento-ayuda`}
                className={CAMPO}
              />
            </Campo>
            <Campo
              id={`${id}-transporte`}
              etiqueta="Transporte cobrado al cliente"
              error={errores.transporte}
            >
              <input
                id={`${id}-transporte`}
                name="customerTransportCharge"
                inputMode="decimal"
                value={valores.transporte}
                onChange={(e) => poner("transporte")(e.target.value)}
                aria-invalid={Boolean(errores.transporte)}
                aria-describedby={`${id}-transporte-ayuda`}
                className={CAMPO}
              />
            </Campo>
          </>
        ) : null}
        {puedeHoraInicio ? (
          <Campo
            id={`${id}-inicio`}
            etiqueta="Hora de inicio real"
            ayuda="Hora de Ciudad de México."
            error={errores.inicio}
          >
            <input
              id={`${id}-inicio`}
              name="horaInicioServicio"
              type="datetime-local"
              value={valores.inicio}
              onChange={(e) => poner("inicio")(e.target.value)}
              aria-invalid={Boolean(errores.inicio)}
              aria-describedby={`${id}-inicio-ayuda`}
              className={CAMPO}
            />
          </Campo>
        ) : null}
        {finalizado ? (
          <>
            <Campo
              id={`${id}-fin`}
              etiqueta="Hora de fin real"
              ayuda="Hora de Ciudad de México."
              error={errores.fin}
            >
              <input
                id={`${id}-fin`}
                name="horaFinServicio"
                type="datetime-local"
                value={valores.fin}
                onChange={(e) => poner("fin")(e.target.value)}
                aria-invalid={Boolean(errores.fin)}
                aria-describedby={`${id}-fin-ayuda`}
                className={CAMPO}
              />
            </Campo>
            <Campo
              id={`${id}-duracion-final`}
              etiqueta="Duración real (h)"
              ayuda="Si cambias las horas de inicio o fin sin tocar esto, se recalcula."
              error={errores.duracionFinal}
            >
              <input
                id={`${id}-duracion-final`}
                name="duracionFinalHoras"
                inputMode="decimal"
                value={valores.duracionFinal}
                onChange={(e) => poner("duracionFinal")(e.target.value)}
                aria-invalid={Boolean(errores.duracionFinal)}
                aria-describedby={`${id}-duracion-final-ayuda`}
                className={CAMPO}
              />
            </Campo>
          </>
        ) : null}
      </div>

      {cambios ? (
        <ConfirmarConMotivo
          tono="dorado"
          pregunta={`¿Por qué se corrige? Se cambia: ${Object.keys(cambios).length} campo(s).`}
          etiquetaConfirmar="Guardar corrección"
          pendiente={pendiente}
          onConfirmar={confirmar}
          onCancelar={() => setCambios(null)}
        />
      ) : (
        <div>
          <button type="button" onClick={revisar} className={BOTON_DORADO}>
            Revisar cambios
          </button>
        </div>
      )}
    </section>
  );
}

function EstadoFinal({ servicio }: { servicio: ServicioCorregible }) {
  const id = useId();
  const resultado = useResultado();
  const [pendiente, startTransition] = useTransition();
  const [paso, setPaso] = useState<"cerrado" | "cancelar" | "finalizar">("cerrado");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const esFinalizado = servicio.estado === "finalizado";
  const esCancelado = servicio.estado === "cancelado";
  if (!esFinalizado && !esCancelado) return null;
  if (servicio.serviceType === "grupal" && esCancelado) return null;

  function pedirHoras() {
    const desde = desdeHoraDelNegocio(inicio);
    const hasta = desdeHoraDelNegocio(fin);
    if (!desde || !hasta) return setError("Escribe la hora de inicio y la de fin.");
    if (hasta.getTime() <= desde.getTime())
      return setError("La hora de fin debe ser posterior a la de inicio.");
    setError(null);
    setPaso("finalizar");
  }

  async function confirmar(motivo: string) {
    return new Promise<boolean>((resolver) => {
      startTransition(async () => {
        const horas =
          esCancelado
            ? {
                horaInicioServicio: desdeHoraDelNegocio(inicio)!.toISOString(),
                horaFinServicio: desdeHoraDelNegocio(fin)!.toISOString(),
              }
            : undefined;
        const salio = resultado(
          await cambiarEstadoFinalAction(
            servicio.id,
            esFinalizado ? "cancelado" : "finalizado",
            motivo,
            horas,
          ),
          esFinalizado
            ? "El servicio quedó cancelado y su dinero excluido."
            : "El servicio quedó finalizado y su dinero se rehízo.",
        );
        if (salio) setPaso("cerrado");
        resolver(salio);
      });
    });
  }

  return (
    <section aria-labelledby={`${id}-titulo`} className="flex flex-col gap-3">
      <h3 id={`${id}-titulo`} className="font-heading text-sm font-semibold text-zinc-200">
        Estado final
      </h3>
      <p className="text-[12px] text-zinc-500">
        {esFinalizado
          ? "Pasarlo a cancelado lo anula: libera lo pendiente y saca su dinero del corte."
          : "Pasarlo a finalizado pide las horas reales, quita las exclusiones y rehace su dinero. Los viajes siguen cancelados: corrígelos desde Transporte."}
      </p>

      {esCancelado && paso === "cerrado" ? (
        <div className="grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo id={`${id}-inicio`} etiqueta="Hora de inicio real" error={error}>
            <input
              id={`${id}-inicio`}
              type="datetime-local"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={`${id}-inicio-ayuda`}
              className={CAMPO}
            />
          </Campo>
          <Campo id={`${id}-fin`} etiqueta="Hora de fin real">
            <input
              id={`${id}-fin`}
              type="datetime-local"
              value={fin}
              onChange={(e) => setFin(e.target.value)}
              className={CAMPO}
            />
          </Campo>
        </div>
      ) : null}

      {paso === "cerrado" ? (
        <div>
          <button
            type="button"
            onClick={() => (esFinalizado ? setPaso("cancelar") : pedirHoras())}
            className={BOTON_NEUTRO}
          >
            {esFinalizado ? "Pasar a cancelado" : "Pasar a finalizado"}
          </button>
        </div>
      ) : (
        <ConfirmarConMotivo
          tono={esFinalizado ? "peligro" : "dorado"}
          pregunta={
            esFinalizado
              ? "¿Por qué hay que cancelar un servicio ya finalizado?"
              : "¿Por qué hay que finalizar un servicio cancelado?"
          }
          etiquetaConfirmar={esFinalizado ? "Cancelar el servicio" : "Finalizar el servicio"}
          pendiente={pendiente}
          onConfirmar={confirmar}
          onCancelar={() => setPaso("cerrado")}
        />
      )}
    </section>
  );
}

type Edicion =
  | { tipo: "extra"; id: string; modo: "editar" | "quitar" }
  | { tipo: "extension"; id: string; modo: "editar" | "quitar" }
  | null;

function ExtrasYExtensiones({
  servicioId,
  extras,
  extensiones,
  grupal,
}: {
  servicioId: string;
  extras: ExtraCorregible[];
  extensiones: ExtensionCorregible[];
  grupal: boolean;
}) {
  const id = useId();
  const resultado = useResultado();
  const [pendiente, startTransition] = useTransition();
  const [edicion, setEdicion] = useState<Edicion>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState<string | null>(null);

  function abrir(siguiente: Edicion, primero = "", segundo = "") {
    setEdicion(siguiente);
    setA(primero);
    setB(segundo);
    setError(null);
  }

  async function confirmar(motivo: string) {
    if (!edicion) return false;
    const actual = edicion;
    let cambiosExtra: Parameters<typeof corregirExtraAction>[2] | null = null;
    let cambiosExtension: Parameters<typeof corregirExtensionAction>[2] | null = null;

    if (actual.modo === "editar") {
      if (actual.tipo === "extra") {
        const precio = Number(a.replace(",", "."));
        if (!Number.isFinite(precio) || precio <= 0) {
          setError("El precio debe ser mayor que cero.");
          return false;
        }
        cambiosExtra = {
          precioCobrado: precio,
          metodoPago: b as "tarjeta" | "transferencia" | "efectivo",
        };
      } else {
        const horas = Number(a.replace(",", "."));
        const monto = Number(b.replace(",", "."));
        if (!Number.isFinite(horas) || horas < 0.25 || Math.round(horas * 100) % 25 !== 0) {
          setError("Las horas van en múltiplos de 0.25.");
          return false;
        }
        if (!Number.isFinite(monto) || monto <= 0) {
          setError("El monto debe ser mayor que cero.");
          return false;
        }
        cambiosExtension = { horasAgregadas: horas, montoAgregado: monto };
      }
    }

    return new Promise<boolean>((resolver) => {
      startTransition(async () => {
        const respuesta =
          actual.tipo === "extra"
            ? actual.modo === "editar"
              ? await corregirExtraAction(servicioId, actual.id, cambiosExtra!, motivo)
              : await quitarExtraAction(servicioId, actual.id, motivo)
            : actual.modo === "editar"
              ? await corregirExtensionAction(servicioId, actual.id, cambiosExtension!, motivo)
              : await quitarExtensionAction(servicioId, actual.id, motivo);
        const salio = resultado(
          respuesta,
          actual.modo === "editar" ? "Corrección guardada." : "Quitado. Los totales se rehicieron.",
        );
        if (salio) setEdicion(null);
        resolver(salio);
      });
    });
  }

  const enEdicion = (tipo: "extra" | "extension", itemId: string) =>
    edicion?.tipo === tipo && edicion.id === itemId;

  return (
    <section aria-labelledby={`${id}-titulo`} className="flex flex-col gap-3">
      <h3 id={`${id}-titulo`} className="font-heading text-sm font-semibold text-zinc-200">
        Extras y extensiones
      </h3>
      <ul className="flex flex-col divide-y divide-zinc-800/60">
        {!grupal
          ? extensiones.map((extension) => (
              <li key={extension.id} className="flex flex-col gap-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] text-zinc-200">
                    Extensión: {extension.horas} h por {num(extension.monto)}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className={BOTON_NEUTRO}
                      onClick={() =>
                        abrir(
                          { tipo: "extension", id: extension.id, modo: "editar" },
                          texto(extension.horas),
                          texto(extension.monto),
                        )
                      }
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className={BOTON_NEUTRO}
                      onClick={() => abrir({ tipo: "extension", id: extension.id, modo: "quitar" })}
                    >
                      Quitar
                    </button>
                  </span>
                </div>
                {enEdicion("extension", extension.id) ? (
                  <Formulario
                    edicion={edicion!}
                    a={a}
                    b={b}
                    setA={setA}
                    setB={setB}
                    error={error}
                    pendiente={pendiente}
                    onConfirmar={confirmar}
                    onCancelar={() => setEdicion(null)}
                  />
                ) : null}
              </li>
            ))
          : null}
        {extras.map((extra) => (
          <li key={extra.id} className="flex flex-col gap-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] text-zinc-200">
                {extra.nombre}: {num(extra.precio)}
                {extra.metodoPago ? ` (${extra.metodoPago})` : ""}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className={BOTON_NEUTRO}
                  onClick={() =>
                    abrir(
                      { tipo: "extra", id: extra.id, modo: "editar" },
                      texto(extra.precio),
                      extra.metodoPago ?? "efectivo",
                    )
                  }
                >
                  Editar
                </button>
                <button
                  type="button"
                  className={BOTON_NEUTRO}
                  onClick={() => abrir({ tipo: "extra", id: extra.id, modo: "quitar" })}
                >
                  Quitar
                </button>
              </span>
            </div>
            {enEdicion("extra", extra.id) ? (
              <Formulario
                edicion={edicion!}
                a={a}
                b={b}
                setA={setA}
                setB={setB}
                error={error}
                pendiente={pendiente}
                onConfirmar={confirmar}
                onCancelar={() => setEdicion(null)}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Formulario({
  edicion,
  a,
  b,
  setA,
  setB,
  error,
  pendiente,
  onConfirmar,
  onCancelar,
}: {
  edicion: NonNullable<Edicion>;
  a: string;
  b: string;
  setA: (valor: string) => void;
  setB: (valor: string) => void;
  error: string | null;
  pendiente: boolean;
  onConfirmar: (motivo: string) => Promise<boolean>;
  onCancelar: () => void;
}) {
  const id = useId();
  const quitar = edicion.modo === "quitar";
  return (
    <div className="flex flex-col gap-3">
      {!quitar ? (
        <div className="grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
          {edicion.tipo === "extra" ? (
            <>
              <Campo id={`${id}-a`} etiqueta="Precio cobrado" error={error}>
                <input
                  id={`${id}-a`}
                  inputMode="decimal"
                  value={a}
                  onChange={(e) => setA(e.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={`${id}-a-ayuda`}
                  className={CAMPO}
                />
              </Campo>
              <Campo
                id={`${id}-b`}
                etiqueta="Método de pago"
                ayuda="Solo la tarjeta paga comisión a la casa."
              >
                <select
                  id={`${id}-b`}
                  value={b}
                  onChange={(e) => setB(e.target.value)}
                  className={CAMPO}
                >
                  <option value="tarjeta">Tarjeta</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="efectivo">Efectivo</option>
                </select>
              </Campo>
            </>
          ) : (
            <>
              <Campo
                id={`${id}-a`}
                etiqueta="Horas agregadas"
                ayuda="Múltiplos de 0.25. Mueven la duración pactada."
                error={error}
              >
                <input
                  id={`${id}-a`}
                  inputMode="decimal"
                  value={a}
                  onChange={(e) => setA(e.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={`${id}-a-ayuda`}
                  className={CAMPO}
                />
              </Campo>
              <Campo id={`${id}-b`} etiqueta="Monto acordado">
                <input
                  id={`${id}-b`}
                  inputMode="decimal"
                  value={b}
                  onChange={(e) => setB(e.target.value)}
                  className={CAMPO}
                />
              </Campo>
            </>
          )}
        </div>
      ) : null}
      <ConfirmarConMotivo
        tono={quitar ? "peligro" : "dorado"}
        pregunta={quitar ? "¿Por qué se quita?" : "¿Por qué se corrige?"}
        etiquetaConfirmar={quitar ? "Quitar" : "Guardar corrección"}
        pendiente={pendiente}
        onConfirmar={onConfirmar}
        onCancelar={onCancelar}
      />
    </div>
  );
}
