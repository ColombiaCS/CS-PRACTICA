"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  Banknote,
  Briefcase,
  Car,
  ClipboardList,
  Clock3,
  Crown,
  LayoutGrid,
  ListChecks,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Siren,
  type LucideIcon,
} from "lucide-react";

import { useModalAccesible } from "@/hooks/useModalAccesible";
import { cn } from "@/lib/cn";
import type { ComoSeCerro } from "@/lib/tutorial-portal";
import type { EsquemaDelPaso, PasoDelTutorial } from "@/components/tutorial/pasos";

/** Icono grande de cada esquema, para los pasos sin elemento que senalar. */
const ICONO_DEL_ESQUEMA: Record<EsquemaDelPaso, LucideIcon> = {
  bienvenida: Crown,
  jornada: Clock3,
  ubicacion: MapPin,
  oferta: Car,
  pasos: ListChecks,
  dinero: Banknote,
  servicio: Briefcase,
  durante: Siren,
  mensajes: MessageCircle,
  chats: LayoutGrid,
  autorizar: ShieldCheck,
  transporte: Car,
  registros: ClipboardList,
};

/** Aire entre el elemento resaltado y el borde del foco. */
const MARGEN_DEL_FOCO = 6;

type Caja = { top: number; left: number; width: number; height: number };

/**
 * La primera ancla de la lista que exista y se vea. Un mismo `data-tutorial`
 * puede estar repetido (la barra de navegacion del jefe tiene una version de
 * movil y otra de escritorio, y una siempre esta oculta): se elige la que tiene
 * caja en pantalla.
 */
export function buscarAncla(anclas: readonly string[] | undefined): HTMLElement | null {
  for (const ancla of anclas ?? []) {
    const candidatos = document.querySelectorAll<HTMLElement>(`[data-tutorial="${ancla}"]`);
    for (const elemento of Array.from(candidatos)) {
      const caja = elemento.getBoundingClientRect();
      if (elemento.getClientRects().length > 0 && caja.width > 0 && caja.height > 0) {
        return elemento;
      }
    }
  }
  return null;
}

function reducirMovimiento(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Recorrido guiado del primer uso: una tarjeta modal con los pasos del rol y,
 * cuando el paso senala algo de la pantalla, un foco que oscurece el resto.
 *
 * Es un dialogo y no un globo anclado: en el telefono una tarjeta pegada al
 * borde se lee mejor y nunca queda fuera de la pantalla. El foco se re-mide con
 * resize, scroll y ResizeObserver porque el portal se refresca en vivo y puede
 * mover el elemento mientras se lee el paso.
 *
 * Mientras esta abierto, una capa a pantalla completa evita pulsar los
 * elementos reales: es un recorrido, no una zona de pruebas.
 */
export default function RecorridoDelPortal({
  pasos,
  onCerrar,
}: {
  pasos: PasoDelTutorial[];
  onCerrar: (como: ComoSeCerro) => void;
}) {
  const [indice, setIndice] = useState(0);
  const [caja, setCaja] = useState<Caja | null>(null);
  const [abajo, setAbajo] = useState(true);
  const titulo = useRef<HTMLHeadingElement>(null);
  const tituloId = useId();
  const textoId = useId();
  const paso = pasos[indice];
  const ultimo = indice === pasos.length - 1;

  const omitir = useCallback(() => onCerrar("omitido"), [onCerrar]);
  const tarjeta = useModalAccesible<HTMLDivElement>({ onCerrar: omitir });

  const medir = useCallback((elemento: HTMLElement | null) => {
    if (!elemento || !elemento.isConnected) {
      setCaja(null);
      setAbajo(true);
      return;
    }
    const r = elemento.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setCaja(null);
      setAbajo(true);
      return;
    }
    setCaja({
      top: r.top - MARGEN_DEL_FOCO,
      left: r.left - MARGEN_DEL_FOCO,
      width: r.width + MARGEN_DEL_FOCO * 2,
      height: r.height + MARGEN_DEL_FOCO * 2,
    });
    // La tarjeta se va al lado contrario del elemento para no taparlo.
    setAbajo(r.top + r.height / 2 < window.innerHeight / 2);
  }, []);

  // Al cambiar de paso: centrar el elemento y seguirlo mientras se lee.
  useLayoutEffect(() => {
    const elemento = buscarAncla(paso.anclas);
    if (!elemento) {
      medir(null);
      return;
    }
    elemento.scrollIntoView?.({
      block: "center",
      behavior: reducirMovimiento() ? "auto" : "smooth",
    });
    medir(elemento);

    const remedir = () => medir(elemento);
    window.addEventListener("resize", remedir);
    window.addEventListener("scroll", remedir, { capture: true, passive: true });
    const observador =
      typeof ResizeObserver === "function" ? new ResizeObserver(remedir) : null;
    observador?.observe(elemento);
    return () => {
      window.removeEventListener("resize", remedir);
      window.removeEventListener("scroll", remedir, { capture: true });
      observador?.disconnect();
    };
  }, [paso, medir]);

  // El foco va al titulo en cada paso: asi el lector de pantalla lo anuncia.
  useEffect(() => {
    titulo.current?.focus({ preventScroll: true });
  }, [indice]);

  const Icono = ICONO_DEL_ESQUEMA[paso.esquema];

  return (
    <>
      {/* Capa que traga los toques: los elementos reales no se pulsan. Sin
          elemento que senalar, ella misma oscurece la pantalla. */}
      <div
        aria-hidden="true"
        data-tutorial-capa
        className={cn("fixed inset-0 z-[88]", caja ? "bg-transparent" : "bg-black/75")}
      />
      {caja ? (
        <div
          aria-hidden="true"
          data-tutorial-foco
          className="pointer-events-none fixed z-[89] rounded-xl border-2 border-[#C5A55A]"
          style={{
            top: caja.top,
            left: caja.left,
            width: caja.width,
            height: caja.height,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.75)",
          }}
        />
      ) : null}

      <div
        className={cn(
          "pointer-events-none fixed inset-x-0 z-[90] flex justify-center px-4",
          abajo
            ? "bottom-0 pb-[max(1rem,env(safe-area-inset-bottom))]"
            : "top-0 pt-[calc(1rem+env(safe-area-inset-top))]",
        )}
      >
        <div
          ref={tarjeta}
          role="dialog"
          aria-modal="true"
          aria-labelledby={tituloId}
          aria-describedby={textoId}
          className="pointer-events-auto w-full max-w-md rounded-2xl border border-[#C5A55A]/50 bg-[#050505] p-5 font-body text-white shadow-2xl"
        >
          {!caja ? (
            <div
              aria-hidden="true"
              className="mb-4 flex items-center gap-4 rounded-xl border border-zinc-800 bg-black p-4"
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[#C5A55A]/60 text-[#C5A55A]">
                <Icono size={26} />
              </span>
              <span className="flex-1 space-y-2">
                <span className="block h-2 w-3/4 rounded-full bg-zinc-800" />
                <span className="block h-2 w-full rounded-full bg-zinc-800" />
                <span className="block h-2 w-1/2 rounded-full bg-[#C5A55A]/40" />
              </span>
            </div>
          ) : null}

          <h2
            ref={titulo}
            id={tituloId}
            tabIndex={-1}
            className="font-heading text-xl font-semibold text-[#E8D5A3] outline-none"
          >
            {paso.titulo}
          </h2>
          <p id={textoId} className="mt-2 text-sm leading-relaxed text-zinc-300">
            {paso.texto}
          </p>

          <p
            aria-live="polite"
            className="mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500"
          >
            Paso {indice + 1} de {pasos.length}
          </p>

          <div className="mt-3 flex items-center gap-2">
            {indice > 0 ? (
              <button
                type="button"
                onClick={() => setIndice((actual) => Math.max(0, actual - 1))}
                className="min-h-11 flex-1 rounded-xl border border-zinc-700 px-3 text-xs font-bold uppercase tracking-wider text-zinc-200 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
              >
                Anterior
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => (ultimo ? onCerrar("completado") : setIndice((actual) => actual + 1))}
              className="min-h-11 flex-1 rounded-xl bg-[#C5A55A] px-3 text-xs font-bold uppercase tracking-wider text-black transition-colors hover:bg-[#E8D5A3]"
            >
              {ultimo ? "Terminar" : "Siguiente"}
            </button>
          </div>
          <button
            type="button"
            onClick={omitir}
            className="mt-2 min-h-11 w-full rounded-xl px-3 text-xs font-semibold uppercase tracking-wider text-zinc-500 transition-colors hover:text-white"
          >
            Omitir tutorial
          </button>
        </div>
      </div>
    </>
  );
}
