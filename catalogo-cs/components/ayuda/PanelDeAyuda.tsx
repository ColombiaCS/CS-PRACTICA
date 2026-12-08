"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { CircleHelp, Search, SendHorizontal, X } from "lucide-react";

import {
  obtenerGuiaAction,
  preguntarAction,
  valorarConsultaAction,
} from "@/lib/actions/asistente-del-sistema";
import {
  AVISO_DEL_ASISTENTE,
  buscarSecciones,
  MENSAJE_SIN_SERVICIO,
  pantallaDeLaRuta,
  type GuiaDelRol,
  type PantallaEnlace,
  type SeccionDeGuia,
  type TurnoDelHistorial,
} from "@/lib/asistente-del-sistema";

type Pestana = "guia" | "preguntar";

interface Mensaje {
  clave: number;
  rol: "usuario" | "asistente";
  texto: string;
  pantallas: PantallaEnlace[];
  /** Solo en modo guia: lo mas parecido que tiene la guia. */
  secciones: SeccionDeGuia[];
  consultaId: string | null;
  valorada: boolean | null;
}

interface PanelDeAyudaProps {
  /** Texto accesible y rotulo del boton; por defecto "Ayuda". */
  etiqueta?: string;
  /** Muestra el rotulo junto al icono (menus laterales). */
  conRotulo?: boolean;
  className?: string;
}

const CLASE_BOTON_POR_DEFECTO =
  "flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]";

/**
 * Boton y panel de ayuda del personal. Es un `<dialog>` modal: el navegador
 * resuelve el foco, el Esc y la inercia del resto de la pagina. En movil ocupa
 * toda la pantalla y en escritorio es una hoja lateral de 420 px.
 *
 * La guia viene del backend sin IA y es lo que siempre funciona; la pestana
 * "Preguntar" solo aparece si el rol tiene asistente, y cuando este falla el
 * propio servidor devuelve la guia mas parecida a lo preguntado.
 */
export default function PanelDeAyuda({
  etiqueta = "Ayuda",
  conRotulo = false,
  className,
}: PanelDeAyudaProps) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const ruta = usePathname();

  const [guia, setGuia] = useState<GuiaDelRol | null>(null);
  const [errorDeGuia, setErrorDeGuia] = useState<string | null>(null);
  const [cargandoGuia, setCargandoGuia] = useState(false);
  const [pestana, setPestana] = useState<Pestana>("guia");
  const [busqueda, setBusqueda] = useState("");
  const [pregunta, setPregunta] = useState("");
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [enviando, setEnviando] = useState(false);
  const clave = useRef(0);

  async function cargarGuia() {
    setCargandoGuia(true);
    setErrorDeGuia(null);
    const resultado = await obtenerGuiaAction();
    if (resultado.ok) setGuia(resultado.guia);
    else setErrorDeGuia(resultado.mensaje);
    setCargandoGuia(false);
  }

  function abrir() {
    dialogo.current?.showModal();
    if (!guia && !cargandoGuia) void cargarGuia();
  }

  function cerrar() {
    dialogo.current?.close();
  }

  function nuevoMensaje(parcial: Omit<Mensaje, "clave">): Mensaje {
    clave.current += 1;
    return { clave: clave.current, ...parcial };
  }

  async function enviar(texto: string) {
    const limpio = texto.trim();
    if (limpio.length < 2 || enviando) return;
    const historial: TurnoDelHistorial[] = mensajes
      .slice(-6)
      .map((m) => ({ rol: m.rol, texto: m.texto }));
    setMensajes((previos) => [
      ...previos,
      nuevoMensaje({
        rol: "usuario",
        texto: limpio,
        pantallas: [],
        secciones: [],
        consultaId: null,
        valorada: null,
      }),
    ]);
    setPregunta("");
    setEnviando(true);

    const resultado = await preguntarAction({
      pregunta: limpio,
      historial,
      pantalla: guia ? pantallaDeLaRuta(guia.pantallas, ruta) : undefined,
    });

    // Sin servidor se cae al buscador local sobre la guia ya descargada.
    const respuesta = resultado.ok
      ? resultado.respuesta
      : {
          respuesta: resultado.mensaje || MENSAJE_SIN_SERVICIO,
          pantallas: [],
          secciones: guia ? buscarSecciones(guia.secciones, limpio).slice(0, 3) : [],
          consultaId: null,
        };
    setMensajes((previos) => [
      ...previos,
      nuevoMensaje({
        rol: "asistente",
        texto: respuesta.respuesta,
        pantallas: respuesta.pantallas,
        secciones: respuesta.secciones,
        consultaId: respuesta.consultaId,
        valorada: null,
      }),
    ]);
    setEnviando(false);
  }

  function enviarFormulario(evento: FormEvent) {
    evento.preventDefault();
    void enviar(pregunta);
  }

  function valorar(mensaje: Mensaje, util: boolean) {
    if (!mensaje.consultaId) return;
    setMensajes((previos) =>
      previos.map((m) => (m.clave === mensaje.clave ? { ...m, valorada: util } : m)),
    );
    void valorarConsultaAction(mensaje.consultaId, util);
  }

  const secciones = guia ? buscarSecciones(guia.secciones, busqueda) : [];
  const conAsistente = Boolean(guia?.asistenteDisponible);

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        aria-label={etiqueta}
        className={className ?? CLASE_BOTON_POR_DEFECTO}
      >
        <CircleHelp size={18} aria-hidden="true" />
        {conRotulo ? <span className="ml-2 text-xs font-semibold uppercase tracking-[0.12em]">{etiqueta}</span> : null}
      </button>

      <dialog
        ref={dialogo}
        aria-labelledby={idTitulo}
        // Click fuera para cerrar donde el navegador lo admite; Esc y el gesto
        // de volver ya cierran un modal sin este atributo.
        {...({ closedby: "any" } as object)}
        className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-none border-l border-[#C5A55A]/40 bg-[#050505] p-0 font-body text-white backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/70 sm:max-w-[420px] [&:modal]:overscroll-contain open:flex open:flex-col"
      >
        <header className="border-b border-zinc-800 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <div className="flex items-center justify-between gap-3">
            <h1 id={idTitulo} className="font-heading text-lg text-[#E8D5A3]">
              Ayuda
            </h1>
            <button
              type="button"
              onClick={cerrar}
              aria-label="Cerrar la ayuda"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {conAsistente ? (
            <div role="tablist" aria-label="Modo de ayuda" className="mt-3 grid grid-cols-2 gap-2">
              {(["guia", "preguntar"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={pestana === p}
                  onClick={() => setPestana(p)}
                  className={`h-11 rounded-xl border text-xs font-semibold uppercase tracking-[0.12em] transition-colors ${
                    pestana === p
                      ? "border-[#C5A55A] bg-[#C5A55A] text-black"
                      : "border-zinc-800 text-zinc-400 hover:border-[#C5A55A] hover:text-[#C5A55A]"
                  }`}
                >
                  {p === "guia" ? "Guia" : "Preguntar"}
                </button>
              ))}
            </div>
          ) : null}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {cargandoGuia ? <p className="text-sm text-zinc-400">Cargando la guia...</p> : null}
          {errorDeGuia ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-zinc-300">{errorDeGuia}</p>
              <button
                type="button"
                onClick={() => void cargarGuia()}
                className="h-11 rounded-xl border border-[#C5A55A] px-4 text-xs font-semibold uppercase tracking-[0.12em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black"
              >
                Reintentar
              </button>
            </div>
          ) : null}

          {guia && (pestana === "guia" || !conAsistente) ? (
            <div className="space-y-4">
              <label className="relative block">
                <span className="sr-only">Buscar en la guia</span>
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar en la guia"
                  // 16 px: por debajo, iOS hace zoom al enfocar el campo.
                  className="h-11 w-full rounded-xl border border-zinc-800 bg-black pl-9 pr-3 text-base text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
                />
              </label>
              {secciones.length === 0 ? (
                <p className="text-sm text-zinc-400">
                  No hay resultados. Prueba con otra palabra o consulta a tu jefe o al administrador.
                </p>
              ) : (
                <ul className="space-y-3">
                  {secciones.map((s) => (
                    <li key={s.id}>
                      <TarjetaDeSeccion seccion={s} alNavegar={cerrar} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {guia && conAsistente && pestana === "preguntar" ? (
            <div className="space-y-4">
              <p className="rounded-xl border border-zinc-800 bg-black p-3 text-xs leading-relaxed text-zinc-400">
                {AVISO_DEL_ASISTENTE}
              </p>
              {mensajes.length === 0 ? (
                <ul className="space-y-2" aria-label="Preguntas sugeridas">
                  {guia.sugerencias.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => void enviar(s)}
                        className="min-h-11 w-full rounded-xl border border-zinc-800 px-3 py-2 text-left text-sm text-zinc-300 transition-colors hover:border-[#C5A55A] hover:text-[#E8D5A3]"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <ol className="space-y-3" aria-live="polite">
                {mensajes.map((m) => (
                  <li key={m.clave} className={m.rol === "usuario" ? "flex justify-end" : ""}>
                    <div
                      className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                        m.rol === "usuario"
                          ? "bg-[#C5A55A] text-black"
                          : "border border-zinc-800 bg-black text-zinc-200"
                      }`}
                    >
                      <p className="whitespace-pre-line">{m.texto}</p>
                      {m.pantallas.length > 0 ? (
                        <EnlacesDePantalla pantallas={m.pantallas} alNavegar={cerrar} />
                      ) : null}
                      {m.secciones.length > 0 ? (
                        <ul className="mt-3 space-y-2">
                          {m.secciones.map((s) => (
                            <li key={s.id}>
                              <TarjetaDeSeccion seccion={s} alNavegar={cerrar} />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {m.rol === "asistente" && m.consultaId ? (
                        <div className="mt-2 flex items-center gap-2 text-xs text-zinc-500">
                          {m.valorada === null ? (
                            <>
                              <span>Te sirvio</span>
                              <button type="button" onClick={() => valorar(m, true)} className="min-h-8 rounded-lg border border-zinc-800 px-2 hover:border-[#C5A55A] hover:text-[#C5A55A]">
                                Si
                              </button>
                              <button type="button" onClick={() => valorar(m, false)} className="min-h-8 rounded-lg border border-zinc-800 px-2 hover:border-[#C5A55A] hover:text-[#C5A55A]">
                                No
                              </button>
                            </>
                          ) : (
                            <span>Gracias por avisar</span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
                {enviando ? (
                  <li className="text-sm text-zinc-500">
                    <span className="animate-pulse">Escribiendo...</span>
                  </li>
                ) : null}
              </ol>
            </div>
          ) : null}
        </div>

        {guia && conAsistente && pestana === "preguntar" ? (
          <form
            onSubmit={enviarFormulario}
            className="flex gap-2 border-t border-zinc-800 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3"
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">Tu pregunta</span>
              <input
                type="text"
                value={pregunta}
                onChange={(e) => setPregunta(e.target.value)}
                maxLength={500}
                placeholder="Escribe tu pregunta"
                autoComplete="off"
                className="h-11 w-full rounded-xl border border-zinc-800 bg-black px-3 text-base text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={enviando || pregunta.trim().length < 2}
              aria-label="Enviar pregunta"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#C5A55A] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-40"
            >
              <SendHorizontal size={18} aria-hidden="true" />
            </button>
          </form>
        ) : null}
      </dialog>
    </>
  );
}

function EnlacesDePantalla({
  pantallas,
  alNavegar,
}: {
  pantallas: PantallaEnlace[];
  alNavegar: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {pantallas.map((p) => (
        <Link
          key={p.id}
          href={p.ruta}
          onClick={alNavegar}
          className="inline-flex min-h-11 items-center rounded-xl border border-[#C5A55A] px-3 text-xs font-semibold uppercase tracking-[0.1em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black"
        >
          Ir a {p.titulo}
        </Link>
      ))}
    </div>
  );
}

function TarjetaDeSeccion({
  seccion,
  alNavegar,
}: {
  seccion: SeccionDeGuia;
  alNavegar: () => void;
}) {
  return (
    <article className="rounded-xl border border-zinc-800 bg-black p-3">
      <h2 className="font-heading text-sm text-[#E8D5A3]">{seccion.titulo}</h2>
      <p className="mt-1 text-sm leading-relaxed text-zinc-300">{seccion.texto}</p>
      {seccion.pantallas.length > 0 ? (
        <EnlacesDePantalla pantallas={seccion.pantallas} alNavegar={alNavegar} />
      ) : null}
    </article>
  );
}
