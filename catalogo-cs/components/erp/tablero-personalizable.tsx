"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Minus,
  Plus,
  Rows3,
  RotateCcw,
  Rows4,
} from "lucide-react";

import {
  saveDashboardLayout,
  resetDashboardLayout,
  type DashboardLayout,
} from "@/lib/actions/dashboard-layout";

/**
 * Tablero reordenable del centro de mando.
 *
 * Se eligio dnd-kit y no la rejilla completa de react-grid-layout porque el
 * proyecto es mobile-first: dnd-kit responde al dedo y al teclado y pesa un
 * tercio de la alternativa.
 *
 * El modo de edicion es explicito. Con el arrastre siempre activo, un desliz
 * para hacer scroll en el movil terminaba moviendo un bloque sin querer.
 *
 * Cada bloque tiene tres ajustes que se guardan por administrador:
 *  - su lugar dentro de su grupo (arrastrando su barra de movimiento),
 *  - su ancho, en pasos de una rejilla de doce columnas,
 *  - su nivel de detalle: resumen o completo.
 *
 * Mientras se edita, el contenido de los bloques no recibe clics ni arrastres
 * (mapas, tablas con scroll, enlaces): lo unico que reacciona es la barra del
 * bloque. Antes el mapa en vivo se quedaba con el gesto y el bloque "no se
 * dejaba mover".
 */

export type BloqueTablero = {
  id: string;
  /** Nombre legible; es lo que se ve en la lista de bloques ocultos. */
  titulo: string;
  contenido: ReactNode;
  /** Ocupa la fila entera. Los paneles anchos no comparten fila con nadie. */
  anchoCompleto?: boolean;
};

/**
 * Un grupo de bloques que se reordenan entre si.
 *
 * Existen varios: la fila de indicadores y los paneles, por ejemplo. Se separan
 * porque son piezas de tamaños incompatibles --una tarjeta de KPI metida entre
 * dos paneles anchos queda ridicula-- pero comparten un unico ajuste guardado,
 * de modo que el administrador ve un solo tablero y no varias configuraciones
 * sueltas.
 */
export type GrupoTablero = {
  id: string;
  bloques: BloqueTablero[];
  /**
   * Clases de la rejilla del grupo. De aqui se deduce el ancho por defecto de
   * cada bloque (una rejilla de tres columnas da bloques de un tercio).
   */
  gridClassName: string;
  /**
   * Encabezado de la zona. Se omite en los grupos que continuan la zona
   * anterior: una zona puede repartirse en dos grupos --indicadores y
   * paneles-- porque son rejillas distintas, pero lleva un solo titulo.
   */
  titulo?: string;
  descripcion?: string;
  /**
   * En que pestaña vive el grupo. Sin valor va a la primera: un tablero de una
   * sola pestaña no tiene que declararla en cada grupo.
   */
  pestana?: string;
};

/**
 * Una pestaña del tablero.
 *
 * El centro de mando se partio en dos porque el analisis a fondo quedaba al
 * final de una pagina muy larga: para llegar habia que bajar pasando por todo
 * lo demas. Cada pestaña es una intencion distinta --operar hoy, o
 * investigar-- y no dos partes de la misma lectura.
 */
export type PestanaTablero = {
  id: string;
  titulo: string;
  /** Se pinta bajo la barra, solo en las pestañas que necesitan explicarse. */
  descripcion?: string;
};

/* -------------------------------------------------------------------------- */
/* Anchos                                                                     */
/* -------------------------------------------------------------------------- */

/** Anchos posibles en doceavos de fila: un cuarto, un tercio, la mitad, dos tercios y todo. */
const ANCHOS = [3, 4, 6, 8, 12] as const;
type Ancho = (typeof ANCHOS)[number];

/*
 * Las clases van escritas completas: Tailwind solo genera las que encuentra
 * literalmente en el codigo, asi que no se pueden armar con una plantilla.
 * En pantallas medianas nada baja de la mitad de la fila, para que un bloque
 * de un cuarto no quede aplastado.
 */
const CLASE_XL: Record<Ancho, string> = {
  3: "xl:col-span-3",
  4: "xl:col-span-4",
  6: "xl:col-span-6",
  8: "xl:col-span-8",
  12: "xl:col-span-12",
};
const CLASE_MD: Record<Ancho, string> = {
  3: "md:col-span-6",
  4: "md:col-span-6",
  6: "md:col-span-6",
  8: "md:col-span-12",
  12: "md:col-span-12",
};

const ETIQUETA_DE_ANCHO: Record<Ancho, string> = {
  3: "1/4",
  4: "1/3",
  6: "1/2",
  8: "2/3",
  12: "Todo",
};

/** El ancho valido mas cercano a un numero de doceavos. */
function anchoCercano(valor: number): Ancho {
  return ANCHOS.reduce((mejor, candidato) =>
    Math.abs(candidato - valor) < Math.abs(mejor - valor) ? candidato : mejor,
  );
}

/**
 * Ancho por defecto de un bloque, deducido de la rejilla de su grupo.
 *
 * Asi cada pagina sigue declarando su rejilla como siempre y el tablero respeta
 * el aspecto que ya tenia: con `xl:grid-cols-2` los bloques miden la mitad.
 */
function anchoPorDefecto(grupo: GrupoTablero, bloque: BloqueTablero): Ancho {
  if (bloque.anchoCompleto) return 12;
  const columnas = [...grupo.gridClassName.matchAll(/(?:^|\s)(?:(sm|md|lg|xl):)?grid-cols-(\d+)/g)];
  const orden = ["", "sm", "md", "lg", "xl"];
  let mayor = 1;
  let rango = -1;
  for (const [, prefijo = "", numero] of columnas) {
    const posicion = orden.indexOf(prefijo);
    if (posicion >= rango) {
      rango = posicion;
      mayor = Number(numero);
    }
  }
  return anchoCercano(12 / Math.max(1, mayor));
}

/** Gap de la rejilla original, para no cambiar el aire entre bloques. */
function gapDelGrupo(grupo: GrupoTablero): string {
  return /(?:^|\s)gap-(4|5|6|8)(?:\s|$)/.exec(grupo.gridClassName)?.[0].trim() ?? "gap-4";
}

/* -------------------------------------------------------------------------- */
/* Orden                                                                      */
/* -------------------------------------------------------------------------- */

function ordenarBloques(
  bloques: BloqueTablero[],
  layout: DashboardLayout,
): { visibles: BloqueTablero[]; ocultos: BloqueTablero[] } {
  const posicion = new Map(layout.orden.map((id, indice) => [id, indice]));
  const ocultos = new Set(layout.ocultos);

  /*
   * Un bloque que no este en el orden guardado es uno que se añadio despues.
   * Va al final en vez de desaparecer: quien guardo su tablero hace meses tiene
   * que poder ver lo que se agrego desde entonces.
   */
  const ordenados = bloques.toSorted((a, b) => {
    const pa = posicion.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const pb = posicion.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return bloques.indexOf(a) - bloques.indexOf(b);
  });

  return {
    visibles: ordenados.filter((bloque) => !ocultos.has(bloque.id)),
    ocultos: ordenados.filter((bloque) => ocultos.has(bloque.id)),
  };
}

/* -------------------------------------------------------------------------- */
/* Bloque                                                                     */
/* -------------------------------------------------------------------------- */

const botonDeBarra =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-950 text-zinc-300 transition-colors hover:border-[#C5A55A]/50 hover:text-[#E8D5A3] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-zinc-700 disabled:hover:text-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A]";

function BloqueArrastrable({
  bloque,
  editando,
  ancho,
  anchoBase,
  resumen,
  onOcultar,
  onAncho,
  onDetalle,
}: {
  bloque: BloqueTablero;
  editando: boolean;
  ancho: Ancho;
  anchoBase: Ancho;
  resumen: boolean;
  onOcultar: () => void;
  onAncho: (paso: -1 | 1) => void;
  onDetalle: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: bloque.id, disabled: !editando });

  const indice = ANCHOS.indexOf(ancho);

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      data-detalle={resumen ? "resumen" : "completo"}
      className={[
        "min-w-0",
        CLASE_MD[ancho],
        CLASE_XL[ancho],
        editando
          ? "relative rounded-2xl border border-dashed border-zinc-700 bg-black/20 p-2"
          : "",
        // Con el bloque en el aire queda un hueco tenue en su lugar, sin saltos.
        isDragging ? "opacity-30" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {editando ? (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-1.5">
          {/*
            La barra entera es la zona de arrastre: un objetivo grande se agarra
            con el dedo y con el cursor. `touch-none` evita que el navegador
            robe el gesto para hacer scroll mientras se mueve.
          */}
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            title={`Mover ${bloque.titulo}`}
            aria-label={`Mover ${bloque.titulo}`}
            className="flex h-9 min-w-0 flex-1 cursor-grab touch-none select-none items-center gap-2 rounded-lg border border-[#C5A55A]/40 bg-[#C5A55A]/10 px-2.5 text-left text-[#E8D5A3] active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A]"
          >
            <GripVertical className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate text-[11px] font-semibold uppercase tracking-[0.05em]">
              {bloque.titulo}
            </span>
          </button>

          <div
            className="flex shrink-0 items-center gap-1"
            role="group"
            aria-label={`Ancho de ${bloque.titulo}`}
          >
            <button
              type="button"
              onClick={() => onAncho(-1)}
              disabled={indice === 0}
              title="Hacer más angosto"
              aria-label={`Hacer más angosto ${bloque.titulo}`}
              className={botonDeBarra}
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              className="w-9 text-center text-[10px] font-bold uppercase tracking-wider text-zinc-400 tabular-nums"
              aria-live="polite"
            >
              {ETIQUETA_DE_ANCHO[ancho]}
            </span>
            <button
              type="button"
              onClick={() => onAncho(1)}
              disabled={indice === ANCHOS.length - 1}
              title="Hacer más ancho"
              aria-label={`Hacer más ancho ${bloque.titulo}`}
              className={botonDeBarra}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={onDetalle}
            aria-pressed={resumen}
            title={resumen ? "Mostrar todo el detalle" : "Mostrar solo el resumen"}
            aria-label={
              resumen
                ? `Mostrar todo el detalle de ${bloque.titulo}`
                : `Mostrar solo el resumen de ${bloque.titulo}`
            }
            className={`${botonDeBarra} ${resumen ? "border-[#C5A55A]/60 text-[#E8D5A3]" : ""}`}
          >
            {resumen ? (
              <Rows3 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Rows4 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onOcultar}
            title={`Ocultar ${bloque.titulo}`}
            aria-label={`Ocultar ${bloque.titulo}`}
            className={botonDeBarra}
          >
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/*
        Al editar el contenido no recibe punteros: ni el mapa ni las tablas se
        quedan con el gesto, y un clic suelto no navega a otra pantalla.
        `inert` ademas lo saca del orden de tabulacion.
      */}
      <div
        data-bloque-cuerpo=""
        className={editando ? "pointer-events-none select-none" : undefined}
        inert={editando}
      >
        {bloque.contenido}
      </div>

      {editando && ancho !== anchoBase ? (
        <p className="mt-1.5 text-center text-[10px] text-zinc-600">
          Ancho personalizado
        </p>
      ) : null}
    </div>
  );
}

/**
 * Encabezado de una zona del tablero.
 *
 * Las zonas son la respuesta al problema de fondo del centro de mando: veinte
 * bloques con el mismo peso visual y sin ninguna jerarquia entre ellos. El
 * titulo dice a que pregunta responde lo que viene debajo.
 */
function EncabezadoDeZona({
  titulo,
  descripcion,
}: {
  titulo: string;
  descripcion?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-zinc-800/70 pt-5">
      <div className="min-w-0 text-left">
        <h2 className="font-heading text-[15px] font-semibold tracking-[0.05em] text-zinc-200">
          {titulo}
        </h2>
        {descripcion ? (
          <p className="mt-0.5 text-[11px] text-zinc-500">{descripcion}</p>
        ) : null}
      </div>
    </div>
  );
}

/** Espera para guardar: varios clics seguidos en el ancho son un solo guardado. */
const ESPERA_DE_GUARDADO_MS = 500;

export default function TableroPersonalizable({
  grupos,
  pestanas = [],
  layoutInicial,
}: {
  grupos: GrupoTablero[];
  /** Vacio para un tablero de una sola pestaña: entonces no se pinta la barra. */
  pestanas?: PestanaTablero[];
  /** Nulo si el administrador nunca lo toco: se usa el orden por defecto. */
  layoutInicial: DashboardLayout | null;
}) {
  const bloques = useMemo(
    () => grupos.flatMap((grupo) => grupo.bloques),
    [grupos],
  );

  const [editando, setEditando] = useState(false);

  /*
   * La pestaña abierta. No se guarda: al entrar al panel siempre interesa lo
   * primero --lo que pide accion hoy-- y no donde se quedo la ultima vez.
   */
  const [pestanaActiva, setPestanaActiva] = useState(pestanas[0]?.id ?? "");
  const [layout, setLayout] = useState<DashboardLayout>(
    layoutInicial ?? {
      orden: bloques.map((bloque) => bloque.id),
      ocultos: [],
    },
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [arrastrando, setArrastrando] = useState<{
    id: string;
    titulo: string;
    ancho: number;
    alto: number;
  } | null>(null);

  const sensors = useSensors(
    // Un umbral corto: sin el, un toque para pulsar un boton de la barra se
    // interpreta como arrastre en pantallas tactiles.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  /** El grupo donde nacio cada bloque: de el salen su ancho por defecto y su pestaña. */
  const grupoOriginal = useMemo(() => {
    const mapa = new Map<string, GrupoTablero>();
    for (const grupo of grupos) {
      for (const bloque of grupo.bloques) mapa.set(bloque.id, grupo);
    }
    return mapa;
  }, [grupos]);

  /*
   * El grupo donde esta cada bloque ahora. Un bloque solo cambia de zona dentro
   * de su pestaña, y una zona guardada que ya no existe se ignora: asi un
   * tablero guardado antes de reorganizar la pagina no pierde ningun bloque.
   */
  const grupoActual = useMemo(() => {
    const pestanaDe = (grupo: GrupoTablero) => grupo.pestana ?? pestanas[0]?.id;
    const porId = new Map(grupos.map((grupo) => [grupo.id, grupo]));
    const mapa = new Map<string, string>();
    for (const [id, origen] of grupoOriginal) {
      const destino = porId.get(layout.zonas?.[id] ?? "");
      mapa.set(
        id,
        destino && pestanaDe(destino) === pestanaDe(origen) ? destino.id : origen.id,
      );
    }
    return mapa;
  }, [grupos, grupoOriginal, layout.zonas, pestanas]);

  /* Cada grupo se ordena por su cuenta, con el orden guardado como referencia. */
  const gruposOrdenados = useMemo(
    () =>
      grupos.map((grupo) => ({
        ...grupo,
        ...ordenarBloques(
          bloques.filter((bloque) => grupoActual.get(bloque.id) === grupo.id),
          layout,
        ),
      })),
    [grupos, bloques, grupoActual, layout],
  );

  /*
   * Los grupos de la pestaña abierta. Un grupo sin pestaña declarada vive en la
   * primera, para que un tablero de una sola pestaña no tenga que repetirla.
   */
  const gruposVisibles = useMemo(
    () =>
      gruposOrdenados.filter(
        (grupo) =>
          pestanas.length === 0 ||
          (grupo.pestana ?? pestanas[0]?.id) === pestanaActiva,
      ),
    [gruposOrdenados, pestanas, pestanaActiva],
  );

  /*
   * La lista de ocultos es la de la pestaña abierta y no la del tablero entero:
   * volver a mostrar desde aqui un bloque que vive en la otra pestaña lo haria
   * reaparecer donde no se esta mirando.
   */
  const ocultos = useMemo(
    () => gruposVisibles.flatMap((grupo) => grupo.ocultos),
    [gruposVisibles],
  );
  const hayVisibles = gruposVisibles.some((grupo) => grupo.visibles.length > 0);
  const descripcionDePestana = pestanas.find(
    (pestana) => pestana.id === pestanaActiva,
  )?.descripcion;

  /* ------------------------------ guardado ------------------------------ */

  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendiente = useRef<DashboardLayout | null>(null);

  const guardarAhora = useCallback(async () => {
    const siguiente = pendiente.current;
    if (!siguiente) return;
    pendiente.current = null;
    setGuardando(true);
    try {
      await saveDashboardLayout(siguiente);
      setError(null);
    } catch {
      setError("No se pudo guardar la disposición. Intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }, []);

  /*
   * La pantalla cambia al instante y el guardado va despues, una sola vez por
   * rafaga de cambios. Antes cada gesto lanzaba su propia peticion y la
   * respuesta de una podia llegar tarde y pisar a la siguiente.
   */
  const persistir = useCallback(
    (siguiente: DashboardLayout) => {
      setLayout(siguiente);
      pendiente.current = siguiente;
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = setTimeout(() => {
        void guardarAhora();
      }, ESPERA_DE_GUARDADO_MS);
    },
    [guardarAhora],
  );

  // Si se sale de la pantalla con un cambio sin guardar, se guarda antes.
  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
      void guardarAhora();
    },
    [guardarAhora],
  );

  /* ------------------------------ arrastre ------------------------------ */

  /*
   * Compiten todos los bloques de la pestaña abierta, de cualquier zona. Antes
   * solo competian los del mismo grupo, y como casi todos los grupos son una
   * columna o una sola fila, el unico movimiento posible era de lado: no habia
   * forma de subir o bajar un bloque a otra zona. El puntero manda cuando esta
   * sobre un bloque; si cae en un hueco entre dos, gana el centro mas cercano.
   */
  const colision: CollisionDetection = useCallback((args) => {
    const bajoElPuntero = pointerWithin(args);
    return bajoElPuntero.length > 0 ? bajoElPuntero : closestCenter(args);
  }, []);

  const alEmpezar = (evento: DragStartEvent) => {
    const id = String(evento.active.id);
    const inicial = evento.active.rect.current.initial;
    setArrastrando({
      id,
      titulo: bloques.find((bloque) => bloque.id === id)?.titulo ?? "",
      ancho: inicial?.width ?? 280,
      alto: Math.min(inicial?.height ?? 120, 120),
    });
  };

  const alSoltar = (evento: DragEndEvent) => {
    setArrastrando(null);
    const { active, over } = evento;
    if (!over || active.id === over.id) return;

    const activo = String(active.id);
    const sobre = String(over.id);
    const origen = gruposOrdenados.find((candidato) =>
      candidato.visibles.some((bloque) => bloque.id === activo),
    );
    const destino = gruposOrdenados.find((candidato) =>
      candidato.visibles.some((bloque) => bloque.id === sobre),
    );
    if (!origen || !destino) return;

    const idsOrigen = origen.visibles.map((bloque) => bloque.id);
    const idsDestino = destino.visibles.map((bloque) => bloque.id);
    const nuevosVisibles = new Map<string, string[]>();

    if (origen.id === destino.id) {
      const desde = idsOrigen.indexOf(activo);
      const hasta = idsOrigen.indexOf(sobre);
      if (desde < 0 || hasta < 0) return;
      nuevosVisibles.set(origen.id, arrayMove(idsOrigen, desde, hasta));
    } else {
      /*
       * Al pasar a otra zona el bloque cae antes del que tiene debajo, salvo que
       * se suelte en su mitad inferior o derecha: entonces cae despues. Sin esa
       * regla no habria manera de dejarlo al final de la zona.
       */
      const arrastrado = active.rect.current.translated;
      let hasta = idsDestino.indexOf(sobre);
      if (arrastrado) {
        const dy = arrastrado.top + arrastrado.height / 2 - (over.rect.top + over.rect.height / 2);
        const dx = arrastrado.left + arrastrado.width / 2 - (over.rect.left + over.rect.width / 2);
        const mismaFila = Math.abs(dy) <= over.rect.height / 2;
        if (mismaFila ? dx > 0 : dy > 0) hasta += 1;
      }
      nuevosVisibles.set(
        origen.id,
        idsOrigen.filter((id) => id !== activo),
      );
      nuevosVisibles.set(destino.id, [
        ...idsDestino.slice(0, hasta),
        activo,
        ...idsDestino.slice(hasta),
      ]);
    }

    /*
     * El orden se guarda como una sola lista, pero solo importa la posicion
     * relativa dentro de cada grupo: los grupos se dibujan por separado y en un
     * orden fijo. Reconstruirla concatenando grupo a grupo evita tener que
     * intercalar posiciones entre listas que nunca se mezclan.
     *
     * Los ocultos de cada grupo van detras de sus visibles, para que al volver
     * a mostrarlos aparezcan al final de su propio grupo y no del tablero.
     */
    const ordenGlobal = gruposOrdenados.flatMap((candidato) => [
      ...(nuevosVisibles.get(candidato.id) ??
        candidato.visibles.map((bloque) => bloque.id)),
      ...candidato.ocultos.map((bloque) => bloque.id),
    ]);

    // Volver a la zona de origen borra el ajuste: queda "sin personalizar".
    const zonas = { ...(layout.zonas ?? {}) };
    if (origen.id !== destino.id) {
      if (grupoOriginal.get(activo)?.id === destino.id) delete zonas[activo];
      else zonas[activo] = destino.id;
    }

    persistir({ ...layout, orden: ordenGlobal, zonas });
  };

  /* ------------------------------ ajustes ------------------------------- */

  const alternarVisibilidad = (id: string) => {
    const oculto = layout.ocultos.includes(id);
    persistir({
      ...layout,
      orden: layout.orden.includes(id) ? layout.orden : [...layout.orden, id],
      ocultos: oculto
        ? layout.ocultos.filter((otro) => otro !== id)
        : [...layout.ocultos, id],
    });
  };

  const cambiarAncho = (id: string, base: Ancho, paso: -1 | 1) => {
    const actual = anchoGuardado(layout, id) ?? base;
    const indice = ANCHOS.indexOf(actual) + paso;
    if (indice < 0 || indice >= ANCHOS.length) return;
    const nuevo = ANCHOS[indice];
    const tamanos = { ...(layout.tamanos ?? {}) };
    // Volver al ancho original borra el ajuste: queda "sin personalizar".
    if (nuevo === base) delete tamanos[id];
    else tamanos[id] = nuevo;
    persistir({ ...layout, tamanos });
  };

  const alternarDetalle = (id: string) => {
    const actual = new Set(layout.resumen ?? []);
    if (actual.has(id)) actual.delete(id);
    else actual.add(id);
    persistir({ ...layout, resumen: [...actual] });
  };

  const restaurar = () => {
    if (temporizador.current) clearTimeout(temporizador.current);
    pendiente.current = null;
    setLayout({ orden: bloques.map((bloque) => bloque.id), ocultos: [] });
    setError(null);
    setGuardando(true);
    resetDashboardLayout()
      .catch(() => setError("No se pudo restaurar el tablero."))
      .finally(() => setGuardando(false));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        {pestanas.length > 1 ? (
          <div role="tablist" className="flex flex-wrap items-center gap-2">
            {pestanas.map((pestana) => {
              const activa = pestana.id === pestanaActiva;
              return (
                <button
                  key={pestana.id}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  onClick={() => setPestanaActiva(pestana.id)}
                  className={`rounded-xl border px-4 py-2 text-[11px] font-bold uppercase tracking-[0.05em] transition-colors ${
                    activa
                      ? "border-[#C5A55A] bg-[#C5A55A]/10 text-[#E8D5A3]"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"
                  }`}
                >
                  {pestana.titulo}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {error ? (
            <span role="alert" className="text-[11px] text-red-400">
              {error}
            </span>
          ) : guardando ? (
            <span className="text-[11px] text-zinc-500">Guardando</span>
          ) : null}

          {editando ? (
            <button
              type="button"
              onClick={restaurar}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.05em] text-zinc-400 transition-colors hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setEditando((actual) => !actual);
              // Al terminar de editar se guarda sin esperar al temporizador.
              if (editando) {
                if (temporizador.current) clearTimeout(temporizador.current);
                void guardarAhora();
              }
            }}
            className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.05em] transition-colors ${
              editando
                ? "border-[#C5A55A] bg-[#C5A55A] text-black"
                : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white"
            }`}
          >
            {editando ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Listo
              </>
            ) : (
              <>
                <LayoutGrid className="h-3.5 w-3.5" />
                Personalizar
              </>
            )}
          </button>
        </div>
      </div>

      {descripcionDePestana ? (
        <p className="-mt-3 text-[12px] text-zinc-500">
          {descripcionDePestana}
        </p>
      ) : null}

      {editando ? (
        <p className="-mt-2 rounded-xl border border-zinc-800 bg-black/40 px-4 py-3 text-[12px] leading-relaxed text-zinc-400">
          Arrastra la barra dorada de cada bloque para moverlo a otro lugar o a
          otra zona, hacia arriba, abajo o a los lados.
          Con los botones más y menos cambias su ancho, y con el último de la
          barra eliges entre mostrar solo el resumen o todo el detalle.
        </p>
      ) : null}

      {editando && ocultos.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800 bg-black/40 px-4 py-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
            Ocultos
          </span>
          {ocultos.map((bloque) => (
            <button
              key={bloque.id}
              type="button"
              onClick={() => alternarVisibilidad(bloque.id)}
              className="flex min-h-9 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1 text-[11px] text-zinc-400 transition-colors hover:border-[#C5A55A]/40 hover:text-[#E8D5A3]"
            >
              <Eye className="h-3 w-3" />
              {bloque.titulo}
            </button>
          ))}
        </div>
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={colision}
        onDragStart={alEmpezar}
        onDragEnd={alSoltar}
        onDragCancel={() => setArrastrando(null)}
      >
        {gruposVisibles.map((grupo) => {
          if (grupo.visibles.length === 0) return null;

          return (
            <div key={grupo.id} className="flex flex-col gap-3">
              {grupo.titulo ? (
                <EncabezadoDeZona
                  titulo={grupo.titulo}
                  descripcion={grupo.descripcion}
                />
              ) : null}

              <SortableContext
                items={grupo.visibles.map((bloque) => bloque.id)}
                strategy={rectSortingStrategy}
              >
                <div
                  className={`grid grid-cols-1 md:grid-cols-12 ${gapDelGrupo(grupo)}`}
                >
                  {grupo.visibles.map((bloque) => {
                    const base = anchoPorDefecto(
                      grupoOriginal.get(bloque.id) ?? grupo,
                      bloque,
                    );
                    return (
                      <BloqueArrastrable
                        key={bloque.id}
                        bloque={bloque}
                        editando={editando}
                        ancho={anchoGuardado(layout, bloque.id) ?? base}
                        anchoBase={base}
                        resumen={layout.resumen?.includes(bloque.id) ?? false}
                        onOcultar={() => alternarVisibilidad(bloque.id)}
                        onAncho={(paso) => cambiarAncho(bloque.id, base, paso)}
                        onDetalle={() => alternarDetalle(bloque.id)}
                      />
                    );
                  })}
                </div>
              </SortableContext>
            </div>
          );
        })}

        {/*
          Lo que acompana al cursor es una ficha ligera y no el bloque entero:
          mover un mapa o una tabla de cientos de filas a cada fotograma es lo
          que hacia el arrastre pesado y entrecortado.
        */}
        <DragOverlay dropAnimation={{ duration: 180, easing: "ease-out" }}>
          {arrastrando ? (
            <div
              style={{ width: arrastrando.ancho, height: arrastrando.alto }}
              className="flex cursor-grabbing items-center gap-2 rounded-2xl border border-[#C5A55A] bg-zinc-950/95 px-4 text-[#E8D5A3] shadow-2xl shadow-black/60"
            >
              <GripVertical className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-heading text-sm font-semibold">
                {arrastrando.titulo}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {!hayVisibles ? (
        <p className="rounded-2xl border border-zinc-800 bg-black/40 px-5 py-10 text-center text-sm text-zinc-500">
          Ocultaste todos los bloques de esta pestaña. Usa Personalizar para
          volver a mostrarlos.
        </p>
      ) : null}
    </div>
  );
}

/** El ancho guardado de un bloque, si es uno de los permitidos. */
function anchoGuardado(layout: DashboardLayout, id: string): Ancho | null {
  const valor = layout.tamanos?.[id];
  return ANCHOS.find((ancho) => ancho === valor) ?? null;
}
