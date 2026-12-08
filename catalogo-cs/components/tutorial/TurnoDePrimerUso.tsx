"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { pedirConSesion } from "@/lib/client-fetch";
import {
  claveDeRespaldo,
  debeMostrarse,
  inicioDelRol,
  leerTutorialVisto,
  marcarVisto,
  VERSION_DEL_TUTORIAL,
  type ComoSeCerro,
  type RolConTutorial,
  type TutorialPorRol,
} from "@/lib/tutorial-portal";
import { PASOS_DEL_TUTORIAL } from "@/components/tutorial/pasos";

// El recorrido pesa (iconos, medicion) y casi nadie lo abre: se descarga solo
// cuando de verdad toca mostrarlo.
const RecorridoDelPortal = dynamic(() => import("@/components/tutorial/RecorridoDelPortal"), {
  ssr: false,
});

const RUTA = "/api/user-preferences/tutorial_portal";

/** Tope de la consulta inicial: sin respuesta pronto, el aviso no espera mas. */
export const ESPERA_MAXIMA_MS = 4000;

type Fase = "consultando" | "pendiente" | "abierto" | "libre";

const TurnoContext = createContext<boolean>(true);

/**
 * Turno de la primera pantalla: el tutorial va antes que el aviso de
 * notificaciones, para no apilar dos tarjetas sobre la primera impresion.
 *
 * Sin proveedor (admin, auditor, cliente) devuelve `true`: nadie espera.
 * Con proveedor, es `true` solo cuando ya se vio la version vigente, cuando el
 * tutorial se cerro u omitio, o cuando no se pudo consultar a tiempo.
 */
export function useTurnoDePrimerUsoLibre(): boolean {
  return useContext(TurnoContext);
}

function leerRespaldo(usuarioId: string): { version: number } | null {
  try {
    const crudo = window.localStorage.getItem(claveDeRespaldo(usuarioId));
    if (!crudo) return null;
    const valor = JSON.parse(crudo) as { version?: unknown };
    return typeof valor.version === "number" ? { version: valor.version } : null;
  } catch {
    return null;
  }
}

function guardarRespaldo(usuarioId: string, rol: RolConTutorial, como: ComoSeCerro) {
  try {
    window.localStorage.setItem(
      claveDeRespaldo(usuarioId),
      JSON.stringify({ rol, version: VERSION_DEL_TUTORIAL[rol], como, en: new Date().toISOString() }),
    );
  } catch {
    // Sin almacenamiento solo se pierde el respaldo: el peor caso es verlo otra vez.
  }
}

function borrarRespaldo(usuarioId: string) {
  try {
    window.localStorage.removeItem(claveDeRespaldo(usuarioId));
  } catch {
    // Nada que limpiar si no hay almacenamiento.
  }
}

/** Lee el ajuste con tope de tiempo. Devuelve `null` si no se pudo consultar. */
async function consultar(): Promise<TutorialPorRol | null> {
  const control = new AbortController();
  let plazo: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    plazo = setTimeout(() => {
      control.abort();
      rechazar(new Error("tiempo agotado"));
    }, ESPERA_MAXIMA_MS);
  });
  try {
    const respuesta = await Promise.race([
      pedirConSesion(RUTA, { signal: control.signal }),
      limite,
    ]);
    if (!respuesta.ok) return null;
    // El backend contesta con cuerpo vacio cuando nunca se guardo nada.
    const texto = await respuesta.text();
    return leerTutorialVisto(texto ? JSON.parse(texto) : null);
  } catch {
    return null;
  } finally {
    if (plazo) clearTimeout(plazo);
  }
}

async function guardar(valor: TutorialPorRol): Promise<boolean> {
  try {
    const respuesta = await pedirConSesion(RUTA, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: valor }),
    });
    return respuesta.ok;
  } catch {
    return false;
  }
}

function hayOtroModalAbierto(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

export default function TurnoDePrimerUso({
  rol,
  usuarioId,
  children,
}: {
  rol: RolConTutorial;
  usuarioId: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [fase, setFase] = useState<Fase>("consultando");
  const visto = useRef<TutorialPorRol>({});
  // `true` cuando se abrio por "Volver a ver el tutorial": no toca lo guardado.
  const repeticion = useRef(false);
  // Si la consulta fallo no se conoce lo guardado: guardar encima borraria otros roles.
  const sinConsulta = useRef(false);
  const [pidioRepetir, setPidioRepetir] = useState(false);

  // Una sola consulta al montar: el servidor no la hace porque `ActualizarEnVivo`
  // refresca la pagina con cada evento y repetiria la peticion.
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const guardado = await consultar();
      if (!vivo) return;
      // Un cambio de fase hecho a mano (repetir el tutorial) no se pisa.
      const liberar = () => setFase((actual) => (actual === "consultando" ? "libre" : actual));
      if (guardado === null) {
        // Sin respuesta no se interrumpe a nadie con una tarjeta de mas.
        sinConsulta.current = true;
        liberar();
        return;
      }
      visto.current = guardado;
      if (!debeMostrarse(rol, guardado)) {
        liberar();
        return;
      }
      const respaldo = leerRespaldo(usuarioId);
      if (respaldo && respaldo.version >= VERSION_DEL_TUTORIAL[rol]) {
        // Ya lo vio pero el servidor no llego a guardarlo: no se reabre y se
        // reintenta el guardado sin avisar.
        const completo = marcarVisto(guardado, rol, "omitido");
        visto.current = completo;
        void guardar(completo).then((ok) => ok && borrarRespaldo(usuarioId));
        liberar();
        return;
      }
      setFase((actual) => (actual === "consultando" ? "pendiente" : actual));
    })();
    return () => {
      vivo = false;
    };
  }, [rol, usuarioId]);

  // "Volver a ver el tutorial": el parametro se lee del navegador y no con
  // `useSearchParams`, que obligaria a envolver el layout en Suspense.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tutorial") === "1") {
      setPidioRepetir(true);
      router.replace(pathname ?? inicioDelRol(rol));
    }
  }, [pathname, router, rol]);

  // Abrir cuando se pueda: pantalla de inicio, con el marcador de la vista
  // cargada (no sobre "portal no disponible" ni sobre un esqueleto), sin
  // `seccion` en la direccion (un aviso push que abre una pestana concreta) y
  // sin otro modal encima.
  useEffect(() => {
    // Repetir espera a la consulta: hace falta saber que hay guardado.
    const quiere = (pidioRepetir && fase !== "consultando") || fase === "pendiente";
    if (!quiere || pathname !== inicioDelRol(rol)) return;

    const intentar = () => {
      if (new URLSearchParams(window.location.search).has("seccion")) return false;
      if (!document.querySelector(`[data-tutorial-portal="${rol}"]`)) return false;
      if (hayOtroModalAbierto()) return false;
      repeticion.current =
        pidioRepetir && (sinConsulta.current || !debeMostrarse(rol, visto.current));
      setPidioRepetir(false);
      setFase("abierto");
      return true;
    };
    if (intentar()) return;

    const observador = new MutationObserver(() => {
      if (intentar()) observador.disconnect();
    });
    observador.observe(document.body, { childList: true, subtree: true });
    return () => observador.disconnect();
  }, [fase, pidioRepetir, pathname, rol]);

  const cerrar = useCallback(
    (como: ComoSeCerro) => {
      // Se cierra en el acto: guardar no puede dejar la tarjeta esperando red.
      setFase("libre");
      if (repeticion.current) return;
      const siguiente = marcarVisto(visto.current, rol, como);
      visto.current = siguiente;
      void guardar(siguiente).then((ok) => {
        if (ok) borrarRespaldo(usuarioId);
        else guardarRespaldo(usuarioId, rol, como);
      });
    },
    [rol, usuarioId],
  );

  return (
    <TurnoContext.Provider value={fase === "libre"}>
      {children}
      {fase === "abierto" ? (
        <RecorridoDelPortal pasos={PASOS_DEL_TUTORIAL[rol]} onCerrar={cerrar} />
      ) : null}
    </TurnoContext.Provider>
  );
}
