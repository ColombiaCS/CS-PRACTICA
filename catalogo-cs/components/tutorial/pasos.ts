import type { RolConTutorial } from "@/lib/tutorial-portal";

/**
 * Contenido del tutorial de primer uso. Solo datos: el recorrido los dibuja y
 * las pruebas vigilan su forma (5 a 7 pasos, textos cortos, sin emojis).
 *
 * Cada texto describe la ubicacion con palabras ("arriba a la derecha"), porque
 * cuando el elemento no esta en pantalla --no hay servicio en curso, por
 * ejemplo-- el paso se muestra sin foco y la descripcion es lo unico que guia.
 */

/** Lista cerrada de anclas: un `data-tutorial` que no este aqui no se resalta. */
export const ANCLAS_DEL_TUTORIAL = [
  "chofer-ajustes",
  "chofer-jornada",
  "chofer-viaje",
  "chofer-ubicacion",
  "empleada-ajustes",
  "empleada-jornada",
  "empleada-telegram",
  "empleada-servicio",
  "empleada-ubicacion",
  "empleada-solicitar",
  "empleada-canal",
  "jefe-jornada",
  "jefe-secciones",
  "jefe-bandejas",
  "jefe-navegacion",
  "jefe-nav-servicios",
] as const;
export type AnclaDelTutorial = (typeof ANCLAS_DEL_TUTORIAL)[number];

/** Esquema dibujado cuando el paso no tiene un elemento que senalar. */
export type EsquemaDelPaso =
  | "bienvenida"
  | "jornada"
  | "ubicacion"
  | "oferta"
  | "pasos"
  | "dinero"
  | "servicio"
  | "durante"
  | "mensajes"
  | "chats"
  | "autorizar"
  | "transporte"
  | "registros";

export type PasoDelTutorial = {
  id: string;
  titulo: string;
  texto: string;
  /** Se prueba en orden: gana la primera que exista y sea visible. */
  anclas?: AnclaDelTutorial[];
  esquema: EsquemaDelPaso;
};

export const LARGO_MAXIMO_DEL_TEXTO = 260;

export const PASOS_DEL_TUTORIAL: Record<RolConTutorial, PasoDelTutorial[]> = {
  chofer: [
    {
      id: "bienvenida",
      titulo: "Bienvenido a tu portal",
      texto:
        "Aquí recibes los viajes, los marcas paso a paso y ves tus ganancias. Este recorrido dura un minuto. Puedes omitirlo y volver a verlo cuando quieras desde Ajustes.",
      esquema: "bienvenida",
    },
    {
      id: "jornada",
      titulo: "Abre y cierra tu jornada",
      texto:
        "En la pestaña Resumen está el interruptor de jornada. Ábrelo cuando empieces a trabajar y ciérralo al terminar: solo recibes viajes con la jornada abierta y tu jefe ve el cambio.",
      anclas: ["chofer-jornada"],
      esquema: "jornada",
    },
    {
      id: "ubicacion",
      titulo: "Comparte tu ubicación",
      texto:
        "Mientras esta pantalla siga abierta, el equipo te ve en el mapa y el reparto elige al chofer más cercano. Acepta el permiso de ubicación del navegador cuando te lo pida.",
      anclas: ["chofer-ubicacion"],
      esquema: "ubicacion",
    },
    {
      id: "oferta",
      titulo: "Acepta o rechaza un viaje",
      texto:
        "Cuando te toque un viaje aparece arriba, con la recogida y el destino. Tiene tiempo límite: pulsa Aceptar para tomarlo o Rechazar para que pase al siguiente chofer.",
      anclas: ["chofer-viaje"],
      esquema: "oferta",
    },
    {
      id: "pasos",
      titulo: "Marca cada paso del viaje",
      texto:
        "Al llegar pulsa Ya llegué al punto de recogida; cuando suba la modelo, La empleada ya subió; al dejarla en su destino, Finalizar viaje. Cada marca avisa al equipo en el momento.",
      anclas: ["chofer-viaje"],
      esquema: "pasos",
    },
    {
      id: "dinero",
      titulo: "Ganancias, reputación y ajustes",
      texto:
        "Las pestañas Resumen, Ranking, Viajes, Reputación y Retos muestran lo que ganas y cómo vas. En Ajustes, arriba a la derecha, activas los avisos y cambias tu contraseña.",
      anclas: ["chofer-ajustes"],
      esquema: "dinero",
    },
  ],
  empleada: [
    {
      id: "bienvenida",
      titulo: "Bienvenida a tu portal",
      texto:
        "Aquí ves tu servicio, lo vas marcando paso a paso y consultas tu dinero. Este recorrido dura un minuto. Puedes omitirlo y volver a verlo cuando quieras desde Ajustes.",
      esquema: "bienvenida",
    },
    {
      id: "jornada",
      titulo: "Abre y cierra tu jornada",
      texto:
        "En la pestaña Resumen está el interruptor de jornada. Ábrelo al empezar el día y ciérralo al terminar: tu jefe recibe el aviso de cada cambio.",
      anclas: ["empleada-jornada"],
      esquema: "jornada",
    },
    {
      id: "ubicacion",
      titulo: "Comparte tu ubicación",
      texto:
        "Con Telegram, si está disponible, se comparte aunque cierres el portal. Si no, deja esta pantalla abierta y comparte la ubicación desde el navegador. Con cualquiera de las dos el equipo te ve en el mapa.",
      anclas: ["empleada-telegram", "empleada-ubicacion"],
      esquema: "ubicacion",
    },
    {
      id: "servicio",
      titulo: "Tu servicio, paso a paso",
      texto:
        "Tu jefe autoriza cada servicio y a ti te toca confirmar que puedes realizarlo. Después avisas Ya estoy lista, sigues el transporte e inicias el servicio al llegar. Todo aparece arriba.",
      anclas: ["empleada-servicio"],
      esquema: "servicio",
    },
    {
      id: "durante",
      titulo: "Durante el servicio",
      texto:
        "En la pantalla del servicio puedes agregar un extra, extender el tiempo y finalizar para registrar el cobro. El botón de pánico avisa de inmediato si algo no está bien.",
      anclas: ["empleada-servicio"],
      esquema: "durante",
    },
    {
      id: "mensajes",
      titulo: "Solicitar servicio y mensajes",
      texto:
        "Abajo a la derecha, Solicitar servicio registra uno que cuadraste tú. Abajo a la izquierda, Mensajes te comunica con coordinación; el número marca lo que no has leído.",
      anclas: ["empleada-solicitar", "empleada-canal"],
      esquema: "mensajes",
    },
    {
      id: "dinero",
      titulo: "Dinero y ajustes",
      texto:
        "Las pestañas del portal muestran tus ganancias, el ranking, tus servicios, reseñas, fotos y retos. En Ajustes, arriba a la derecha, activas los avisos y cambias tu contraseña.",
      anclas: ["empleada-ajustes"],
      esquema: "dinero",
    },
  ],
  jefe: [
    {
      id: "bienvenida",
      titulo: "Bienvenido a tu panel",
      texto:
        "Desde aquí atiendes a tu equipo: chats, publicaciones, servicios y caja. Este recorrido dura un minuto. Puedes omitirlo y volver a verlo cuando quieras desde Ajustes.",
      esquema: "bienvenida",
    },
    {
      id: "jornada",
      titulo: "Tu jornada",
      texto:
        "Arriba a la izquierda está el interruptor de jornada. Con la jornada cerrada, los servicios de tu equipo pasan a tu jefe secundario o a otro jefe activo; ciérrala solo al terminar.",
      anclas: ["jefe-jornada"],
      esquema: "jornada",
    },
    {
      id: "hoy",
      titulo: "Hoy: chats y publicaciones",
      texto:
        "Hoy reúne las bandejas de chats con tu equipo y de publicaciones por revisar. Cambias entre ellas con este selector. El número junto a Hoy indica cuántas publicaciones esperan tu revisión.",
      anclas: ["jefe-bandejas", "jefe-navegacion"],
      esquema: "chats",
    },
    {
      id: "autorizar",
      titulo: "Autoriza los servicios",
      texto:
        "En Servicios aceptas o rechazas cada solicitud y la envías a la modelo, que solo confirma. Si el punto queda junto a un lugar vetado, marcas que apruebas la ubicación antes de enviarla.",
      anclas: ["jefe-nav-servicios"],
      esquema: "autorizar",
    },
    {
      id: "transporte",
      titulo: "Transporte del servicio",
      texto:
        "El viaje busca un chofer propio por cercanía. Desde la tarjeta del servicio puedes detener esa búsqueda, reanudarla, asignar un chofer a mano o resolverlo con Uber o DiDi.",
      anclas: ["jefe-nav-servicios"],
      esquema: "transporte",
    },
    {
      id: "registros",
      titulo: "Registros, mapa y reportes",
      texto:
        "En la barra de navegación están Mapa, para ver dónde está tu equipo; Reportes, para quejas y conductas; Registros, para servicios que cuadraste por fuera; y Retos.",
      anclas: ["jefe-navegacion"],
      esquema: "registros",
    },
    {
      id: "caja",
      titulo: "Caja, grupos y ajustes",
      texto:
        "En Secciones están Equipo, Caja, Historial y Servicios grupales. La campana, a su lado, abre Ajustes: avisos, contraseña y este tutorial cuando quieras repasarlo.",
      anclas: ["jefe-secciones"],
      esquema: "dinero",
    },
  ],
};
