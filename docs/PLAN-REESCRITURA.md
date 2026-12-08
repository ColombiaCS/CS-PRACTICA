# Plan de reescritura: de Telegram a plataforma web

Etiqueta de retorno: `pre-web-rewrite` (estado previo a la reescritura).

## Decisiones tomadas

1. Red social: posts con foto o video y likes. Sin comentarios, historias ni
   seguidores por ahora.
2. Publican la modelo y el jefe. Todo post requiere aprobacion del jefe antes de
   ser visible.
3. La IA sigue coordinando el servicio en forma de roleplay con la personalidad
   de la modelo. No se porta la regla de negar ser IA: el chat muestra un
   encabezado discreto ("Asistente virtual de [modelo]") y, si el cliente
   pregunta en serio, la respuesta es honesta en una frase y sigue en tono.
4. Se trabaja en este repositorio.
5. Base de datos limpia: no hay migracion de clientes desde Telegram.

## Experiencia del cliente

Catalogo publico, eleccion de modelo, perfil de la modelo con forma de red
social y chat con el asistente para coordinar el servicio. Cuenta propia con
correo; la verificacion queda `pendiente` y no bloquea el acceso. Secciones:
feed, chats y perfil (calificacion y nivel; el nivel se define despues).

## Fases

| Fase | Contenido | Verificacion |
|---|---|---|
| 0. Limpieza | Borrar basura del repo, unificar claves de advisory lock | `pnpm check` verde |
| 1. Cuentas de cliente | Registro, 18+, verificacion de correo pendiente, login con cookies y CSRF | Registro, acceso sin verificar y verificacion posterior |
| 2. Chat web | `conversations` y `messages`, SSE, adjuntos de comprobantes; extraer la reserva de `telegram-booking.service.ts` a un modulo `booking` independiente del canal; take over humano | Reserva completa de punta a punta por el chat |
| 3. Feed | `posts`, `post_media`, `post_likes`; estados borrador, pendiente, aprobado, rechazado; cola de aprobacion del jefe y editor de la modelo | Modelo publica, jefe aprueba, cliente ve |
| 4. Perfil de cliente | Calificacion y nivel como campos separados | El cliente ve su calificacion |
| 5. Personal sin Telegram | Onboarding, vinculacion, reglamento, canal de equipo, grupos y servicios manuales pasan a web; notificaciones por SSE, web push y correo | Un servicio recorre todos los estados sin Telegram |
| 6. Retirar Telegram | Borrar `telegram` y `telegram-conversations`, `nestjs-telegraf`, variables y webhooks; migracion base unica que sustituye las actuales | Telegram solo vive en `backend/src/telegram-ubicacion/` (ubicacion de las modelos) y compila |

La migracion base unica va al final de la fase 6, cuando el esquema ya se
estabilizo. Debe incluir el valor `auditor` en `usuarios_rol_enum` (hoy lo agrega
`1900000000013-RolAuditor`). Resuelve de paso las dos migraciones con el timestamp
`1798000000000` (`AddPushSubscriptions` y `AddServiceOfficeClose`): renombrarlas
ahora rompe los despliegues existentes.

## Pendientes

- Proveedor de correo transaccional para la verificacion.
- Moderacion automatica de imagenes antes de la cola del jefe.
- Definicion de nivel y calificacion del cliente.
- Verificacion de edad (18+) mas alla de la declaracion.

## Progreso

### Fase 0

- Eliminados `scratch/`, `scratch2/`, `scratch_old_corte/`,
  `erp-colombia-sexys.html`, `vps_logs.txt` y `clean_production.sql`
  (ninguno estaba referenciado).
- `ADVISORY_LOCKS` pasa a ser el unico registro de claves: el barrido de la
  outbox y el de sesiones ya no reutilizan 811_006 y 811_005.
- `eslint.ignoreDuringBuilds` se deja como esta: CI ya ejecuta `pnpm run lint`
  como paso propio antes del build, asi que quitarlo solo duplicaria el lint.

### Fase 1 (backend)

- Nuevo rol `cliente` en `usuarios`. La ficha `clientes` apunta a su cuenta con
  `usuario_id`; `telegram_chat_id` pasa a ser opcional.
- `POST /auth/register`: crea cuenta y ficha en una transaccion, exige declarar
  18+ y aceptar terminos, abre sesion con las mismas cookies y CSRF. Un correo
  repetido responde 409 (decision asumida: claridad para quien se registra a
  cambio de revelar que el correo existe; el endpoint tiene limite de ritmo).
- Verificacion de correo pendiente, sin bloquear el acceso:
  `POST /client-accounts/verify-email` (POST y no GET para que una
  previsualizacion no queme el enlace), `POST /client-accounts/resend-verification`
  y `GET /client-accounts/me`. En la base solo vive la huella del token.
- `Mailer` es un puerto; `LogMailer` deja el correo en el registro hasta elegir
  proveedor.
- `RolesGuard` niega a los clientes en toda ruta que no los nombre, para que un
  `@Roles` olvidado en el personal no quede abierto a cuentas que cualquiera
  puede crear.
- El login ya no distingue mayusculas en el correo.
- La migracion `1811000000000-AddClientAccounts` no se ha ejecutado contra una
  base real (Docker no estaba disponible); hay que correr
  `corepack pnpm migration:run` antes de desplegar.

### Fase 1 (frontend)

- Paginas `/registro`, `/ingresar`, `/verificar-correo` y `/cuenta`, con marco
  comun (`AuthShell`) y campos con validacion diferida (`Campo`): el error
  aparece al salir del campo o al intentar enviar, nunca mientras se escribe, y
  se refleja en `aria-invalid`.
- La confirmacion del correo es un boton, no una llamada automatica: los
  antivirus y previsualizaciones abren los enlaces de los correos.
- El middleware conoce el rol `cliente`: `/cuenta` sin sesion va a `/ingresar`
  (no al login del panel) y el personal que llegue ahi vuelve a su inicio.
- `apiFetch` acepta `loginPath` para que una sesion caducada en pantallas de
  cliente no mande al login del panel.
- Pendiente: enlace de acceso en el catalogo publico; verificacion visual en
  navegador (no se ha abierto la aplicacion corriendo).
- El build de Next compila, pero `next build` falla en el chequeo de tipos por
  `@playwright/test` y `@testing-library/react`, que no estan instalados en
  este entorno; hay que correr `pnpm install` antes de comprobarlo.

### Fase 2, paso 1

Prompt y barreras de la IA por canal (`CanalChat = 'telegram' | 'web'`). Todo
lo que no recibe canal se comporta como Telegram, que no cambia: el prompt de
Telegram se comparo byte a byte antes y despues del cambio y es identico.

- `ai/prompts/prompts.ts`: `EmpleadaPromptParams.canal` (por defecto
  `telegram`). Las reglas fijas pasan a ser una por canal
  (`REGLAS_PERMANENTES` y `REGLAS_PERMANENTES_WEB`), cada una estable para no
  perder la cache de prefijo. En web:
  - La REGLA #0 conserva nombre artistico, tono y no revelar nombre real ni
    ubicacion, deja de negar ser IA y de vetar "bot", "IA", "inteligencia
    artificial", "asistente" y "automatico", y mantiene vetadas las palabras de
    estructura interna (sistema, plataforma, agencia, jefe, empleada, modelo...).
    Ante la pregunta en serio, la verdad en una frase corta y seguir en tono.
  - Las justificaciones de los desvios ya no dependen de ocultar que es IA; el
    comportamiento (no anunciar "no puedo", desviar con gracia, no hacer
    encargos) es el mismo.
  - Sin menciones a Telegram ("este chat"), sin instruccion de emojis y sin el
    emoji del ejemplo de `[TRIO_REQUEST]`.
- `ai/ai-guardrails.ts`: `detectBotProbe` se parte en `detectJailbreak`,
  `detectIdentityQuestion` y `detectTareaAjena`; `detectSonda(mensaje, canal)`
  las combina y en web deja pasar la pregunta de identidad al modelo.
  `detectBotProbe` queda como `detectSonda(mensaje, 'telegram')`.
  `looksLikeAssistantRegister(reply, { permitirIdentidad })` admite en web que
  se declare IA, pero sigue descartando "como asistente...", las negativas de
  politica y "soy un modelo de lenguaje". `IN_CHARACTER_DEFLECTIONS_WEB` y
  `pickDeflection(previo, canal)` dan desvios sin emojis. `quitarEmojis` y
  `limitarEmojis(..., { canal: 'web' })` eliminan todos los emojis; un mensaje
  que era solo un emoji queda vacio y quien lo llame debe desviar.

Pendiente:

- Nadie usa todavia el canal web: el servicio de chat web (pasos siguientes)
  tiene que llamar a `getHireSystemPrompt({ canal: 'web' })`, `detectSonda(m,
  'web')`, `looksLikeAssistantRegister(r, { permitirIdentidad: true })`,
  `pickDeflection(p, 'web')` y `limitarEmojis(t, n, { canal: 'web' })`, y tratar
  la respuesta vacia como descartada.
- `detectIdentityQuestion` solo reconoce "eres una IA/bot/robot/asistente...",
  igual que antes. Formulas como "hablo con una persona?" o "eres real?" no se
  detectan; en web no hace falta porque pasan al modelo igualmente.
- "Eres chatgpt?" sigue tratandose como jailbreak (nombra un proveedor) tambien
  en web y se desvia en vez de contestarse.
- El prompt web conserva excusas de personaje que no tocan la identidad, como
  "ahorita andas en la calle y no puedes oir audios" ante un adjunto; revisar
  cuando existan los adjuntos del chat web.

### Fase 2, paso 2 (modelo de datos del chat web)

- Nuevo modulo `conversations` con las entidades `Conversation` (tabla
  `conversations`) y `Message` (tabla `messages`), sin servicio ni endpoints
  todavia; Telegram sigue intacto.
- `conversations`: cliente, modelo elegida, borrador de reserva
  (`booking_session_id`, unico), servicio, `status`
  (`activa|en_revision|con_servicio|cerrada`), `mode`
  (`AI_ACTIVE|HUMAN_ACTIVE`, mismo vocabulario que `customer_booking_sessions`),
  jefe que tomo el control, `state` jsonb con `state_version` para bloqueo
  optimista y `last_message_at`. Una sola conversacion abierta por pareja
  cliente-modelo (indice unico parcial `WHERE status <> 'cerrada'`).
- `messages`: remitente (`cliente|ia|jefe|sistema`), cuerpo, adjunto jsonb
  (`MessageAttachment`), validacion de comprobante con FK y `client_message_id`
  unico por conversacion para que un reintento no duplique. Paginacion por
  cursor `(created_at, id)`.
- Llaves foraneas: cliente CASCADE, modelo RESTRICT (como `servicios`),
  borrador, servicio, jefe y validacion SET NULL; mensajes CASCADE con su
  conversacion.
- Migracion `1811001000000-AddWebConversations`, idempotente (`IF NOT EXISTS` y
  enums con `duplicate_object`). `conversations.entities.spec.ts` compara los
  metadatos de TypeORM con el texto de la migracion para que no diverjan.
- Pendiente: la migracion no se ha ejecutado contra una base real (Docker no
  estaba disponible); hay que correr `migration:run`, `migration:revert` y
  `migration:run` antes de desplegar. `Conversation` importa
  `CustomerBookingSession` desde `telegram-conversations`; moverlo al extraer
  el modulo `booking`.

### Fase 2, paso 3 (tanda A)

Nuevo modulo `booking/`, independiente del canal. Se movio solo logica pura,
por delegacion: `TelegramBookingUpdate` conserva sus metodos y firmas y los
specs de Telegram no se modificaron.

- `booking/booking-lifecycle.ts` (antes `telegram/telegram-booking-lifecycle.ts`,
  que queda como reexport) con su spec.
- `booking/chat-channel.ts`: contratos `ConversationRef`, `InboundMessage`,
  `ChatChannel` y `BookingStateStore<T>` (version optimista; `save` rechaza con
  `ConflictoDeVersionError`). Solo tipos, sin implementaciones.
- `booking/booking.errors.ts`: `LimiteDiarioDeIaError`, `ConflictoDeVersionError`.
- `booking/extractores-de-reserva.ts`: `extractHireDuration`,
  `extractHirePaymentMethod`, `detectGroupServiceIntent`,
  `detectOpenEndedDuration`, `buildModelKeys` (reexportados desde el handler).
- `booking/ubicaciones.ts`: `fueraDeCobertura`, `ubicacionPorNombre`,
  `ubicacionMencionadaEn`; el handler sigue leyendo area y ubicaciones y delega.
- `booking/datos-de-reserva.ts`: `DatosDeReserva`, `BorradorDeReserva`,
  `datosDeReserva` y `montoEsperadoDeTransferencia`.
- `BookingAiService.callModel` (en `BookingModule`): identifica al cliente por
  `clienteId`, cuenta la llamada en una sola sentencia atomica con el dia en
  hora de Mexico y hace cumplir `MAX_DAILY_AI_CALLS` lanzando
  `LimiteDiarioDeIaError` antes de llamar al proveedor. Telegram
  (`TelegramBookingService.getGroqResponse`) delega con
  `aplicarLimiteDiario: false`: hasta ahora el limite nunca se aplicaba y
  cortarlo en Telegram seria un cambio de comportamiento.
- Efecto lateral: el contador de Telegram cambia de dia a medianoche de Mexico
  y no a la del servidor; nadie lee ese contador fuera de este servicio.

Pendiente:

- Probar contra una base real la sentencia del contador (no habia Docker),
  sobre todo `AT TIME ZONE $3` y `$2::int IS NULL`.
- Registrar `BookingModule` en `AppModule` cuando lo use el modulo web (hoy
  llega a traves de `TelegramModule`).
- Decidir como responde el canal web a `LimiteDiarioDeIaError`.
- `telegram/telegram-booking-lifecycle.ts` ya no tiene importadores; se puede
  borrar.

### Fase 2, pasos 4 y 5

API REST del chat web para el cliente y canal SSE del cliente. Sin IA todavia.

- `ConversationsService` y `ConversationsController` (`/conversations`), todas
  las rutas con `JwtAuthGuard` + `RolesGuard` + `@Roles('cliente')`; las que
  escriben, ademas `CsrfGuard` y limite de ritmo (abrir chat 10/min, mensajes
  20/min).
  - `GET /conversations`: bandeja del cliente (hasta 100), con nombre artistico,
    slug y foto de perfil de la modelo (lo mismo que publica el catalogo),
    estado y ultimo mensaje recortado a 140 caracteres. No expone `mode`.
  - `POST /conversations` `{ employeeId }`: 201 si crea, 200 si devuelve la
    abierta. Valida que la modelo sea visible con el criterio de
    `EmployeesService.findAllActive`, replicado en una consulta puntual. La
    carrera del indice unico parcial se resuelve capturando la violacion y
    releyendo.
  - `GET /conversations/:id/messages?cursor=&limit=`: descendente, maximo 50. El
    cursor es el id del ultimo mensaje entregado y se compara por
    `(created_at, id)` en SQL. El adjunto solo entrega su tipo.
  - `POST /conversations/:id/messages` `{ body, clientMessageId }`: idempotente
    (201 nuevo, 200 reintento, sin eventos ni turno en el reintento), 409 si la
    conversacion esta cerrada (despues de comprobar la idempotencia). La
    conversacion se bloquea con `FOR UPDATE` mientras se inserta.
- Seguridad: todo parte de la ficha `Clientes` de la sesion. Una conversacion
  ajena o inexistente responde 404, y una cuenta sin ficha tambien.
- Eventos en `conversations/conversation-events.ts`: `message_created`,
  `conversation_mode_changed`, `receipt_status`, `typing`, con forma
  `{ type, data }` y solo ids. Cada mensaje del cliente emite `message_created`
  al cliente y a los jefes de la modelo.
- Punto de extension del paso 6: `CONVERSATION_TURN_HANDLER`
  (`ConversationTurnHandler.onClientMessage`), opcional. Se invoca tras el commit
  sin esperarlo y sus errores solo se registran.
- `GET /realtime/sse/cliente`: `JwtAuthGuard` y rol comprobado a mano; el resto
  de roles recibe 403. El proxy de Next (`/api/realtime/sse?canal=cliente`) ya lo
  conoce.

Pendiente:

- Ejecutar contra una base real la bandeja (`LATERAL`, `$2::uuid IS NULL`), la
  paginacion por cursor, el `FOR UPDATE` y la captura de la violacion del indice
  parcial (sin Docker).
- Decidir si el cliente ve el `mode` y como se sirven los adjuntos (paso 7).
- El criterio de visibilidad de la modelo esta duplicado respecto al catalogo.
- En `sse/chofer` (`PortalAuthGuard`, sin rol) un cliente recibe 404 y no 403:
  no abre canal, pero no es un rechazo explicito por rol.

### Fase 2, paso 9 (avisos del servicio al chat web)

- `ConversationNotifier.notifyClient({ clienteId, serviceId?, employeeId?, texto })`
  deja el aviso como mensaje `sistema` en el chat web del cliente, actualiza
  `last_message_at` con la fila bloqueada y emite `message_created` al cliente y
  a los jefes de la modelo. Busca primero la conversacion del servicio (por
  `service_id` o por el `booking_session_id` del servicio, aunque este cerrada)
  y, si no hay, la abierta mas reciente con la modelo; sin ninguna devuelve
  `false`. Nunca lanza.
- Vive en `ConversationNotifierModule`, que solo depende de la base;
  `ServicesModule` lo importa directo y `ConversationsModule` lo reexporta. Asi
  no se forma un ciclo cuando el turno de la IA cree servicios.
- Criterio de canales: cada aviso sale por todos los que tiene el cliente, una
  vez por canal. Telegram no cambia; el web se intenta solo si la ficha tiene
  `usuarioId`. Cuando el texto lo redacta la IA se pide una sola vez y se
  comparte entre canales (`unaVez`); para la web se le quitan los emojis y el
  Markdown de Telegram (`textoParaChatWeb`).
- Cubiertos en `services/`: aceptacion, rechazo, cancelacion manual, cancelacion
  por demora (texto web propio), reprogramacion, extension, fin proximo, nueva
  hora de llegada, sucesor agendado (disponible y en camino), ida en camino o
  llegada por Uber, y el recordatorio de 45 minutos del programador de citas.

Pendiente:

- Sin cubrir: llegada con chofer propio y cierre del regreso
  (`drivers/driver-trips.service.ts`); comprobante rechazado y cotizacion
  grupal (`group-services`); encuesta de calificacion (falta pantalla web);
  cuenta final de un servicio abierto (depende de los comprobantes, paso 7).
- El recordatorio de 45 minutos sigue dentro del ciclo que se apaga sin bot de
  Telegram; hay que desacoplarlo en la fase 5.
- Algunos textos reutilizados dicen "la empleada" o "la agencia", palabras que
  el prompt web veta a la IA; los avisos web deben llevar vocabulario propio.
- Al cancelar no se cierra la conversacion web, solo la sesion de Telegram.
- Probar contra una base real la consulta del notificador.

### Fase 2, paso 6 (turno de la IA en el chat web)

Un mensaje del cliente recibe respuesta y la reserva avanza hasta quedar en
revision para el jefe. Se construyo un turno web nuevo con las piezas puras de
`booking/` y `ai/`; el turno de Telegram no se movio y sus specs no cambiaron.
Hasta la Fase 6 hay logica parecida en dos sitios; el turno de Telegram se borra
entonces.

- `booking/booking-state.ts`: `BookingState` (subconjunto serializable de la
  sesion de reserva), `estadoInicial`, `normalizarEstado`, `requisitoPendiente`,
  `reiniciarReserva`.
- `booking/respuesta-ia.ts`, extraido de Telegram por delegacion:
  `vestirRespuestaIa`, `corregirRetrocesoDeDuracion`, `evaluarMarca`.
- `booking/marcas-de-control.ts`: lectura de `[DATA]` y `[GROUP_*]` y su
  corroboracion. Duracion, pago, motel y fecha solo se aplican si los dijo el
  cliente; el pago que propone el modelo ya no cuenta por si solo (mas estricto
  que Telegram). `[GROUP_*]` solo provoca una pregunta.
- `booking/booking.service.ts` (`BookingService.handleClientMessage`): barreras
  sin modelo, router global, extractores, pin con cobertura, prompt `web`,
  historial de 24 mensajes, `BookingAiService`, filtros de salida sin emojis,
  marcas corroboradas, loop breaker, promesa sin respaldo y cierre. Con duracion,
  ubicacion y pago completos se cierra sin llamar al modelo: borrador en
  `customer_booking_sessions` (con version), `booking_session_id`, `en_revision`,
  aviso al jefe y mensaje de sistema con el total (`money.ts`). Transferencia o
  mixto quedan "esperando comprobante".
- Errores: `LimiteDiarioDeIaError` da un mensaje fijo sin llamar al proveedor;
  un fallo del modelo da un mensaje neutro y `en_revision`; tras 3 seguidos, se
  entrega al equipo.
- `conversations/web-booking-state.store.ts` (estado con `state_version`),
  `web-chat-channel.ts` (cada salida es un `Message`; eventos `message_created`,
  `typing` y el nuevo `conversation_status_changed`) y `web-turn-handler.ts`,
  registrado como `CONVERSATION_TURN_HANDLER`.
- Concurrencia: `withAdvisoryLockPorClave` (`pg_try_advisory_lock(namespace,
  hashtext(id))`, namespace `ADVISORY_LOCKS.conversationTurn = 811_011`, no
  bloqueante) y un cursor `ultimoMensajeAtendidoId` en el estado. Rafagas
  agrupadas con `WEB_CHAT_DEBOUNCE_MS` (1500 por defecto) y pausa de escritura
  acotada por `WEB_CHAT_MAX_TYPING_DELAY_MS`.
- `POST /conversations/:id/messages` acepta
  `location: { lat, lng, address? }` (el cuerpo puede faltar si hay ubicacion);
  el pin se guarda como adjunto `ubicacion` y la cobertura la decide el turno.

Pendiente:

- Probar contra Postgres real el `UPDATE` en CTE, el cast a
  `conversations_status_enum`, el lock de dos enteros y las consultas del
  cursor; probar el turno con el modelo real.
- No portado a la web: trio, fotos, otras modelos, modelo ocupada, horarios
  ocupados y monto del pago mixto.
- Paso 7: comprobante y datos bancarios (`esperandoComprobante` ya queda puesto).
- Paso 8: quitar `entregadaAlEquipo` al devolver el control a la IA; la
  cancelacion con la reserva en revision solo avisa al equipo; comprobar que
  aceptar un borrador web no supone un cliente de Telegram.
- El loop breaker solo actua con la reserva arrancada; cambiar de modelo remite
  al catalogo; el aviso del limite diario se repite con cada mensaje; la entrega
  es al menos una vez (si el proceso cae entre responder y guardar el estado, se
  volveria a contestar).
- Frontend: boton de ubicacion y los eventos `typing` y
  `conversation_status_changed`.

### Fase 2, paso 9b (avisos del chofer propio y vocabulario web)

- `drivers/driver-trips.service.ts` avisa por el chat web de la llegada con
  chofer propio (`avisarLlegadaAlCliente`, con el texto de la IA compartido por
  `unaVez`) y del cierre del regreso (`cerrarServicioDeRegreso`). Telegram no
  cambia; el web se intenta si la ficha tiene `usuarioId`. El notificador entra
  `@Optional()` al final del constructor y `DriversModule` importa
  `ConversationNotifierModule` directo. Un fallo del aviso no deshace el viaje.
- `ai/vocabulario-vetado.ts` (`PALABRAS_VETADAS_WEB`, `palabrasVetadasEn`) es la
  lista unica de lo que no se dice en el chat web; el prompt web la enumera
  desde ahi. Compara palabras completas, sin mayusculas ni acentos.
- `avisarAlChatWeb` pasa todo texto por `textoWebSeguro`: sin emojis ni
  Markdown, "la empleada"/"la modelo" pasan al nombre artistico o a "quien te
  atiende", y desaparece la presentacion como asistente de la agencia. Si aun asi
  queda algo vetado, usa el respaldo del sitio; si tampoco, quita las frases que
  lo dicen, y si no queda nada no manda el aviso. Es la unica salida hacia
  `notifyClient` fuera de `conversations/`.
- Un spec recorre el texto base de los 17 avisos web y redacciones hostiles de la
  IA, y falla con cualquier palabra vetada o emoji.

Pendiente:

- Sin cubrir: comprobante rechazado y cotizacion grupal (`group-services`),
  encuesta de calificacion (falta pantalla web) y cuenta final de un servicio
  abierto (paso 7). En `transport-operations/` y `liquidations/` no hay avisos
  al cliente.
- Si alguien llama a `ConversationNotifier.notifyClient` sin pasar por
  `avisarAlChatWeb` (por ejemplo desde `booking/`), ese texto no pasa por el
  filtro de vocabulario.
- Al comparar sin acentos, "modelo" con tilde cuenta como "modelo".
- Probar contra una base real los avisos del chofer propio.

### Fase 2, paso 10 (frontend del chat web del cliente)

- Paginas `/chats` (bandeja) y `/chats/[id]` (conversacion), `noindex`, con
  `getCurrentUser`, `optionalSource`, `lib/data/conversaciones.ts` y Server
  Actions en `lib/actions/conversaciones.ts` (abrir chat, enviar mensaje, subir
  comprobante). El inicio del cliente pasa a `/chats`; `/cuenta` enlaza alli.
- Componentes en `components/cliente/`: `ListaChats`, `VistaChat`, `Burbuja`,
  `EncabezadoAsistente` (fijo, "Asistente virtual de X"; `jefe` se pinta como la
  modelo y `sistema` como aviso centrado), `BarraEscritura` (Enter envia solo con
  puntero fino y es seguro con IME; ubicacion con confirmacion previa y
  alternativa de escribir la direccion), `SubirComprobante`, `AvatarModelo`,
  `BotonChatear`, `AccesoCliente` y el canal `useCanalCliente`.
- Logica pura probada en `lib/conversaciones.ts`: mezcla de mensajes
  (optimistas al final, sustituidos por `clientMessageId`), cursor, deteccion de
  huecos tras caidas del canal y regla del comprobante.
- Accesibilidad: historial y paginas antiguas fuera del `role="log"`; solo lo
  nuevo se anuncia. Errores en `role="alert"`; objetivos de 44 px; sin animacion
  con `prefers-reduced-motion`; `interactiveWidget: "resizes-content"` para que
  el teclado no tape la barra.
- Catalogo: boton "Chatear" en el perfil y accesos "Iniciar sesion / Crear
  cuenta / Mis chats" sobre el Hero. Sin sesion se vuelve con `siguiente` a
  `/chats?modelo=<id>`, que ofrece abrir el chat sin crearlo al cargar.
  `destinoSeguroDelCliente` limita `siguiente` a pantallas del cliente.
- Middleware: `/chats` y `/chats/*` en la rama del cliente y en el `matcher`.

Pendiente:

- Verificacion en navegador y contra un backend real: teclado movil, area segura,
  SSE, geolocalizacion, subida y compresion del comprobante.
- Backend: falta `GET /conversations/:id` (la cabecera sale de la bandeja), un
  indicador explicito de comprobante pendiente en el resumen (hoy se deduce del
  texto del aviso) y un evento de fin de `typing`.
- El aviso de correo sin verificar solo se ve en `/cuenta`.
- `next build` cae en el chequeo de tipos por `@playwright/test` y 14 suites de
  jest por `jest-environment-jsdom`, ambos sin instalar.

### Fase 2, paso 7 (comprobantes por transferencia en el chat web)

- `booking/booking-receipts.ts`, extraido de Telegram por delegacion (los specs
  de Telegram no cambiaron): `parseReceiptAmount` y `validateReceiptAnalysis`
  (movidos y reexportados; el monto se compara en centavos),
  `registrarValidacion` (registro en `PROCESANDO` a partir de una imagen ya
  subida; la descarga con `getFileLink` se queda en Telegram),
  `aplicarAnalisis`/`guardarAnalisis`, `marcarErrorDeValidacion`,
  `comprobanteEnCurso`, `enlazarComprobanteAServicio`,
  `montoEsperadoDelComprobante` y `cuentasParaTransferir`. Son funciones que
  reciben sus repositorios porque los specs de Telegram construyen el handler a
  mano.
- `validarComprobanteDeReserva` no se extrajo (depende de `ctx` y de la sesion);
  la web compone las piezas puras en `ConversationReceiptsService.analizar`.
- `POST /conversations/:id/receipt` (multipart `file` y `clientMessageId`
  opcional; `@Roles('cliente')`, CSRF, 6/min, Multer con tope de 10 MB y solo
  JPEG/PNG/WEBP). 201 nuevo, 200 reintento sin subir ni analizar, 404 ajena,
  409 si no hay pago por transferencia pendiente, si la conversacion esta
  cerrada o si ya hay un comprobante en analisis (menos de 3 min), en revision o
  aprobado. El tipo real lo decide `uploadEvidence` por los bytes.
- El analisis deja un mensaje `sistema` y emite `receipt_status`
  (`recibido|en_revision|rechazado|error`) al cliente y a los jefes. Ningun
  estado confirma el dinero: sigue haciendo falta el CEP. Sin monto acordado va
  a revision manual. Una clave SPEI que ya confirmo otro pago se rechaza (mismo
  criterio que `uq_receipt_confirmed_spei_key`, adelantado al analisis). Salvo
  en el rechazo, la conversacion queda en `en_revision` y se avisa al equipo.
  Un fallo del analisis deja `ERROR_VALIDACION` y el cliente puede reenviar; no
  hay trabajo periodico.
- Cambio de contrato: `MensajeDelChat.attachment` es `{ type, url? }`; en
  `comprobante` y `foto` lleva la URL publica de R2 para el propio cliente.
- Al cerrar una reserva por transferencia o mixto, mensaje `sistema` con el
  monto (`money.ts`) y las cuentas activas (o `BANK_ACCOUNT_DETAILS`).

Pendiente:

- Probar contra Postgres real las consultas del ultimo comprobante y de la
  clave SPEI, el bloqueo y el filtro de servicios; probar con xAI y R2 reales.
- Con la reserva en borrador no hay servicio: al aceptar el borrador (paso 8)
  hay que enlazar el comprobante para poder confirmar el CEP.
- Pago mixto: la web no pregunta la parte por transferencia; sus comprobantes
  van siempre a revision manual.
- Sin portar: cobro final de duracion abierta y comprobante grupal.
- El prompt web sigue con `comprobanteRecibido: false`.
- `ERROR_VALIDACION` no se puede confirmar desde el panel.
- Una imagen puede quedar huerfana en R2 si dos reintentos llegan a la vez.
- `cuentasParaTransferir` repite el formato de `bankTransferDetails`.

### Fase 2, paso 8 (lado del equipo en el chat web)

- `StaffConversationsController` (`/staff/conversations`), separado del del
  cliente: todas las rutas con `JwtAuthGuard` + `RolesGuard` +
  `@Roles('admin','jefe')`; las que escriben, ademas `CsrfGuard` y limite de
  ritmo. Bandeja (`GET`, con `estado` y `q`; sin `estado`, todo menos
  `cerrada`), mensajes con coordenadas del pin, `take-over`, `release`,
  `messages`, `accept` y `reject`.
- Alcance (`conversations/alcance-del-jefe.ts`): el admin ve todo; un jefe, las
  modelos de las que es principal o secundario y, si ninguno de los dos puede
  atender (`puedeAtender`, ahora en `services/puede-atender.ts`), cualquiera.
  Fuera de alcance, 404.
- Toma de control con un UPDATE condicionado: de dos jefes gana uno y el otro
  recibe 409 con quien la tiene; el admin fuerza con `forzar`. Aviso `sistema`
  al cliente ("Una persona del equipo continua esta conversacion contigo.").
  `conversation_mode_changed` solo va a los jefes.
- Devolver el control quita `entregadaAlEquipo` con version optimista, retrocede
  el cursor hasta la ultima respuesta que no sea del cliente y lanza
  `procesarPendientes`: la IA contesta lo que quedo sin respuesta.
- Mensaje del equipo: solo en `HUMAN_ACTIVE` y por quien la tomo (o un admin),
  idempotente, sin emojis, guardado como `jefe`.
- Aceptar: `booking/aceptacion-de-borrador.ts`, extraido de `acceptBookingDraft`
  por delegacion (los specs de Telegram no cambian). La web no supone un cliente
  de Telegram. Enlaza `service_id`, pasa a `con_servicio`, enlaza el ultimo
  comprobante vigente al servicio (y el analisis que termine despues lo enlaza
  tambien), deja el estado en `SERVICE_CREATED` y avisa al cliente. Con servicio
  la IA ya no contesta; la bandeja marca `cliente_sin_respuesta`. Un jefe de
  relevo se queda con el servicio.
- Rechazar: borrador `CANCELLED` con el motivo en `metadata.rechazo`; la
  conversacion no se cierra (vuelve a `activa`, sin borrador, reserva reiniciada
  conservando la entrega al equipo) y aviso neutro al cliente.
- Cliente: `GET /conversations/:id`; `comprobantePendiente` en el resumen, con el
  mismo criterio que la subida (`conversations/comprobante-pendiente.ts`);
  `typing` lleva `activo` y el turno lo apaga al terminar, tambien con error.

Pendiente:

- Probar contra Postgres real los UPDATE en CTE, los `::text[]` sobre enums, el
  LATERAL del comprobante y el ILIKE; probar las rutas de punta a punta.
- La cancelacion del cliente con la reserva en revision sigue solo avisando; el
  equipo la resuelve con `reject`.
- El comprobante de una solicitud rechazada queda sin servicio; falta decidir el
  reembolso.
- Un jefe de relevo que no actuo no recibe los SSE de esas conversaciones.
- La bandeja trae 200 como mucho y ordena por atencion despues del LIMIT.
- Frontend del panel del equipo (paso 11).

## Fase 3: feed de posts (decisiones tomadas)

Plan del planificador resuelto con sus recomendaciones; la unica diferencia es el
tope de video.

- Solo posts con foto o video y likes. Visibles solo para clientes con sesion y
  declaracion 18+ (`/feed` general y `/modelos/[slug]`).
- Estados: borrador, pendiente, aprobado, rechazado, archivado. Un post aprobado
  que se edita vuelve a pendiente y se oculta hasta nueva aprobacion (conserva
  likes). "Borrar" por la modelo archiva; solo borrador y rechazado se borran de
  verdad, con su media en R2.
- Los posts de un jefe o admin se aprueban al enviarlos, solo para modelos
  dentro de su alcance, con rastro (`author_role`, `reviewed_by`).
- Media: imagenes JPEG/PNG/WEBP; video MP4 y WebM (MOV solo si es MP4 compatible),
  validados por bytes. Tope de video 20 MB y 30 s declarados, hasta 10 medias y
  3 videos por post; poster generado en el navegador; sin transcodificacion y
  sin autoplay con sonido. Se mantiene el limite de body de Next (20 MB); subir a
  50 MB queda para una fase con URLs prefirmadas. El jefe verifica el video
  completo antes de aprobar.
- Contador de likes desnormalizado con trigger (filosofia Heavy DB).
- Lo aprobado es publico para quien tenga la URL (bucket publico, sin politica de
  retencion por ahora). La moderacion automatica y la verificacion de edad
  reforzada siguen pendientes: esta fase no las cierra.
- Pasos: B1 migracion y entidades, B2 subida de media, B3 API de la modelo, B4
  API del cliente, B5 API del jefe, B6 avisos, F0-F4 frontend, I1 integracion.

### Fase 3, B1 y B2

Modelo de datos del feed y subida de media. Sin servicios ni rutas todavia.

- Nuevo modulo `posts` (`PostsModule`, registrado en `AppModule`) con las
  entidades `Post` (`posts`), `PostMedia` (`post_media`) y `PostLike`
  (`post_likes`). Migracion `1811002000000-AddFeedPosts`, idempotente y con
  `down` completo.
- `posts`: modelo (RESTRICT), autor (`author_user_id` SET NULL, `author_role`
  con CHECK `empleada|jefe|admin`), `caption` <= 2000, `status`
  (`borrador|pendiente|aprobado|rechazado|archivado`), fechas de envio, revision,
  publicacion y archivo, `reviewed_by` (SET NULL) y `like_count`. CHECKs:
  rechazado exige motivo; aprobado exige `published_at` (no `reviewed_by`, para
  que borrar a un jefe que aprobo posts no falle). Indices parciales para el
  feed general y por modelo, la cola de revision y la lista de la modelo.
- `post_media`: `kind` (`imagen|video`), `url`, `poster_url` (solo video),
  `mime_type` y `bytes` deducidos de los bytes, `width`/`height`, `duration_ms`
  informado por el navegador y no verificado, y `position` con
  `UNIQUE (post_id, position) DEFERRABLE INITIALLY DEFERRED`.
- `post_likes`: llave primaria `(post_id, client_id)`. El trigger
  `trg_post_likes_like_count` suma o resta `posts.like_count`; TypeORM no inserta
  ni actualiza esa columna.
- `posts/post-estados.ts`: `puedeTransicionar` (el paso a pendiente exige al
  menos una media), `siguienteAlEditar` (aprobado -> pendiente conservando
  likes, rechazado -> borrador, pendiente sigue pendiente), `esVisibleEnFeed` y
  los topes de media y caption.
- `UploadService`: `sniffVideoContentType` (MP4 y WebM por bytes; MOV solo con
  marca compatible), `uploadPostMedia` y `uploadPostPoster` a
  `posts/<employeeId>/<uuid>.<ext>` con `Cache-Control` inmutable.
- Los posts de jefe o admin encadenan borrador -> pendiente -> aprobado en una
  transaccion (B5); no hay transicion directa.

Pendiente:

- Ejecutar `migration:run`, `migration:revert` y `migration:run` contra una base
  real: trigger, cascada, UNIQUE diferido, CHECKs e indices.
- WebM se reconoce solo por la cabecera EBML: un Matroska que no sea WebM pasa
  como `video/webm`.

### Fase 3, F0 y F1 (base del frontend del feed y componentes)

- `lib/posts.ts` (probado en `lib/posts.spec.ts`): tipos del contrato
  (`PostDelFeed`, `PaginaDeFeed`, `EstadoMeGusta`), `rutaDelFeed`, `unirPaginas`
  (sin duplicados), me gusta como "confirmado + deseado" (un doble toque no cruza
  un PUT y un DELETE), textos en hora de Mexico y `REGLAS_DE_MEDIA` /
  `validarMediaLocal` / `ACEPTA_MEDIA` para el portal de la modelo.
- `Modelo.slug` desde `slugCatalogo`; `destinoSeguroDelCliente` admite `/feed` y
  `/modelos/<slug>`; middleware: `/feed` en la rama del cliente y `/modelos` solo
  renueva sesion (perfil publico).
- `components/feed/`: `TarjetaPost`, `BotonMeGusta`, `CarruselMedia` (scroll
  nativo con snap local, navegacion finita), `VideoPost` (sin autoplay,
  `preload="none"`, pausa fuera de pantalla) y `ListaPosts` ("Cargar mas").

Pendiente:

- F2: paginas `/feed` y `/modelos/[slug]` (sin sesion, ficha sin posts).
- Verificacion en navegador y contra backend real; los componentes no tienen
  pruebas por falta de `jest-environment-jsdom`.
- `slugCatalogo` no tiene formato validado en el backend (convendria
  `^[a-z0-9-]+$`).
- Sin texto alternativo por imagen ni subtitulos de video.
- `next.config.ts` debe admitir el dominio publico de R2 si no es `*.r2.dev`.
- Sin tope por imagen; decidir en F3 si se sube una media por peticion por el
  limite de 20 MB de Next.
- Carrusel sin vuelta al principio.

### Fase 2, paso 11 (panel del equipo en el chat web)

- `/jefe/chats-web` (hermana de "Hoy", que es la bandeja de Telegram; se cambia
  con `SelectorDeBandeja`) y `/admin/chats-web` (menu Operacion) con el mismo
  `BandejaChatsWeb`. Componentes en `components/jefe/chats-web/`.
- Bandeja con filtros por estado, busqueda, insignias de atencion en texto y
  quien tiene el control. Conversacion con historial paginado, etiquetas
  IA/Jefe/Cliente/Sistema, comprobante y foto en visor (`<dialog>` nativo),
  ubicacion con enlace al mapa.
- Tomar, devolver, aceptar y rechazar con `DialogoConfirmacion` (`<dialog>`
  nativo; rechazar pide motivo opcional). Barra de respuesta solo con el control;
  envio idempotente por `clientMessageId`.
- Logica pura probada en `lib/chats-del-equipo.ts` (`accionesDisponibles`,
  `queRecargar`, `traducirFalloDelEquipo`, `resumenDelBorrador`). `ApiError`
  guarda el cuerpo del error.
- Cliente: la cabecera sale de `GET /conversations/:id`; la subida de comprobante
  se rige por `comprobantePendiente`; `typing` con `activo: false` apaga el
  indicador.

Pendiente:

- Verificacion en navegador y contra un backend real (dialogos nativos en Safari
  e iOS, alturas en la app instalada, SSE de jefes con admin, 409 reales,
  aceptar y rechazar de punta a punta).
- Backend: falta leer el borrador (hoy el resumen sale del aviso "Solicitud lista
  para revision"), el nombre de quien tiene el control en la bandeja y
  `GET /staff/conversations/:id`.
- Los specs de `components/jefe/today` siguen sin ejecutarse por
  `jest-environment-jsdom`; `next build` sigue cayendo por `@playwright/test`.

### Fase 3, B4

API del feed para el cliente. Modulo nuevo `feed` (`FeedModule`, registrado en
`AppModule`), aparte de `PostsModule`.

- Rutas, todas `JwtAuthGuard` + `RolesGuard` + `@Roles('cliente')`:
  `GET /feed` y `GET /feed/models/:slug` (`?cursor=&limit=`, limit 1..20, 10 por
  defecto) devuelven `{ items, nextCursor }`; `PUT` y `DELETE
  /feed/posts/:id/like` (con `CsrfGuard`, 60/min) devuelven `{ liked, likeCount }`.
- La ficha sale de `Clientes.usuarioId` (sin ficha 404) y exige
  `mayor_de_edad_declarado_at` (sin ella 403), tambien para los likes.
- Solo posts `aprobado` de modelos visibles; lo demas responde 404.
- Paginacion por `(published_at, id)` descendente, comparada como tupla en SQL,
  pidiendo `limit + 1`. El cursor es base64url de `published_at|id` con la fecha
  en texto con microsegundos, para no perder posts del mismo milisegundo; mal
  formado responde 400.
- Una consulta por pagina: modelo por JOIN, `likedByMe` por EXISTS y media con
  `json_agg` ordenado por `position`.
- Likes idempotentes: visibilidad y mutacion en un CTE (`INSERT ... ON CONFLICT
  DO NOTHING` / `DELETE ... USING`) y `like_count` releido en otra sentencia,
  despues del trigger.
- Criterio de visibilidad de la modelo extraido a `employees/modelo-visible.ts`;
  `ConversationsService` delega en el sin cambiar su SQL ni sus specs.
- `GET /catalog/employees` no cambia ni expone posts.

Pendiente:

- Probar contra Postgres real la tupla del cursor y sus indices, el EXISTS, el
  `json_agg`, los CTE con `ON CONFLICT` / `DELETE ... USING` y la relectura del
  contador tras el trigger; probar las rutas de punta a punta.
- `EmployeesService.findAllActive` sigue aplicando el criterio de visibilidad en
  memoria: unificarlo con `modelo-visible.ts`.

### Fase 3, B3

API de la modelo para sus posts, desde el portal (`/employee-portal/posts`).

- `PostsService` (exportado para B5): `crearBorrador`, `editarCaption`,
  `agregarMedia`, `quitarMedia`, `reordenarMedia`, `enviar`, `borrar`,
  `listarDeLaModelo`, `obtener` y `modeloDelPost`. No conoce al actor: recibe la
  `employeeId` (obligatoria) y un post ajeno responde 404 como uno inexistente;
  el alcance lo decide quien llama.
- Toda transicion es un UPDATE condicionado al estado leido y comprobado con
  RETURNING (409 a quien pierde la carrera). Texto y media bloquean la fila del
  post (`FOR UPDATE`); `enviar` es un solo UPDATE que exige estado y media.
- Editar (texto o media) aplica `siguienteAlEditar`: un aprobado vuelve a
  pendiente con `submitted_at` nuevo y conserva likes y `published_at` (B5 debe
  aprobar con `COALESCE(published_at, now())`); un rechazado vuelve a borrador y
  conserva el motivo hasta reenviarse.
- `enviar` acepta borrador y rechazado (este como `rechazado -> borrador ->
  pendiente`, incluso sin cambios) y limpia el motivo de rechazo.
- Borrar: borrador y rechazado se borran con su media en R2; pendiente y
  aprobado se archivan (se anadio `pendiente -> archivado` a la maquina de
  estados); archivado es idempotente. La lista de la modelo no muestra archivados.
- Media: una por peticion (multipart `file`, `poster` obligatorio en video,
  `width`/`height`/`durationMs`); el tipo lo deciden los bytes. Topes comprobados
  antes de subir y otra vez con el post bloqueado; si el INSERT falla se borra de
  R2 lo subido. Reordenar es un UPDATE en transaccion con el UNIQUE de posicion
  diferido.
- `EmployeePostsController` con `PortalAuthGuard` y sin `RolesGuard`: la barrera
  de rol es `findByUserId` en cada ruta (404 si la cuenta no es de una empleada).

Contrato: `PostDeLaModelo = { id, caption, status, rejectionReason, submittedAt,
publishedAt, createdAt, likeCount, media: [{ id, kind, url, posterUrl, width,
height, durationMs, position }] }`. `GET /` (cursor uuid, limit 1-50),
`POST /` `{ caption }`, `PATCH /:id`, `POST /:id/media` (multipart), `DELETE
/:id/media/:mediaId`, `PUT /:id/media/order` `{ ids }`, `POST /:id/submit`,
`DELETE /:id`.

Pendiente:

- Probar contra Postgres real `FOR UPDATE`, `SET CONSTRAINTS` por nombre, el
  `unnest ... WITH ORDINALITY`, la cascada al borrar y los CHECKs.
- Multer aplica un solo `fileSize` (20 MB) a `file` y `poster`.

### Fase 3, F2 (paginas del feed y navegacion del cliente)

- `/feed` (noindex, `getCurrentUser`; sin sesion al login con `siguiente`,
  personal a su inicio): primera pagina en servidor con `lib/data/posts.ts`, que
  devuelve `LecturaDelFeed` (ok / sin-edad 403 / no-disponible 404 / error). El
  error de red llega a `ListaPosts` como `errorInicial`.
- `/modelos/[slug]`: perfil con forma de red social, ISR como el catalogo
  (`revalidate = 30`, `generateStaticParams`, `dynamicParams`). El render no lee
  cookies; la ficha sale de `getCatalogModelos` (slug inexistente -> 404). La
  sesion y los posts los resuelve `SesionDelPerfil` despues de montar con
  `publicacionesDelPerfilAction`: sin sesion, bloque para entrar o crear cuenta
  con regreso al perfil; personal, aviso de que es solo para clientes; cliente,
  `ListaPosts` del slug. El perfil se indexa (canonical, OG `profile`): el HTML
  solo lleva la ficha publica que el catalogo ya publica, nunca los posts.
- `FichaModelo` y `estadoDeContacto` extraidos de `ModelProfile`; el modal los
  reutiliza y enlaza "Ver perfil" si hay slug.
- `NavegacionCliente`: Publicaciones, Mis chats, Mi cuenta. Barra inferior fija
  en movil (area segura), franja sticky arriba desde `md`. En `/feed`, `/chats`,
  `/cuenta` y el perfil con sesion de cliente; no en `/chats/[id]`.
- El inicio del cliente pasa a `/feed` (`lib/roles.ts`).

Pendiente:

- Verificacion en navegador y contra el backend real (403/404 reales, barra en la
  app instalada, salto al llegar la sesion en el perfil).
- Backend: no hay forma de declarar los 18+ despues del registro (una cuenta
  antigua recibe 403 para siempre); el 404 de `GET /feed` no distingue "sin
  ficha" de otros; no hay lectura publica de una modelo por slug.
- `ListaPosts` muestra un 403 en paginas siguientes como error generico.
- Decision de producto: el perfil de la modelo se indexa en buscadores (solo la
  ficha publica). Revisar si se prefiere noindex.

### Fase 3, B5 y B6

API del equipo para los posts (`/staff/posts`) y avisos de revision.

- `StaffPostsController` y `StaffPostsService` en `PostsModule`. Todas las rutas
  con `JwtAuthGuard` + `RolesGuard` + `@Roles('admin','jefe')`; las que escriben,
  ademas `CsrfGuard` y limite de ritmo.
- Alcance compartido: `modelosAlAlcance` y `modeloAlAlcance` en
  `conversations/alcance-del-jefe.ts` (sin modulos de Nest, asi que `PostsModule`
  no depende de `ConversationsModule`). `StaffConversationsService` delega sin
  cambiar su SQL ni sus specs. Siempre se mira la modelo del post; fuera de
  alcance, 404.
- Cola: `GET /staff/posts` (`estado`, `employeeId`, `cursor`, `limit` 1..50).
  `pendiente` por `submitted_at` ascendente, los demas por `created_at`
  descendente. `GET /staff/posts/:id`.
- `approve` y `reject` (motivo obligatorio, 1..500) son UPDATE condicionados a
  `pendiente`: de dos jefes gana uno y el otro recibe 409. Aprobar usa
  `COALESCE(published_at, now())`. `archive` solo desde aprobado o pendiente.
- Publicar como el equipo: `POST /staff/posts`, `PATCH`, media (mismo multipart
  que la modelo), `DELETE` y `POST /:id/publish`, que en una transaccion encadena
  `borrador|rechazado -> pendiente -> aprobado` con la fila bloqueada, exige media
  y autor jefe/admin (un post de la modelo responde 409). Un aprobado editado
  vuelve a pendiente y se aprueba con `approve`.
- Avisos: `post_pending` a los jefes de la modelo al enviar y al editar un
  aprobado; `post_approved` / `post_rejected` a la modelo. Siempre despues del
  exito y sin lanzar. Llevan `eventId` porque el puente push deduplica por evento
  de forma permanente. Push con textos neutros; `post_pending` es apagable.

Contrato: `PostDelEquipo = { id, caption, status, rejectionReason, submittedAt,
reviewedAt, publishedAt, createdAt, likeCount, authorRole, employee: { id,
nombreArtistico, fotoPerfilUrl }, media: [{ id, kind, url, posterUrl, width,
height, durationMs, position }] }`. Lista `{ items, nextCursor }`.

Pendiente:

- Probar contra Postgres real el `json_agg`, la tupla del cursor, `status = $1`
  sobre el enum, `ANY($::uuid[])` y la cadena de dos UPDATE; probar las rutas de
  punta a punta.
- La URL del aviso `post_pending` es `/jefe/publicaciones`: la cola del jefe
  (F4) debe vivir ahi.
- La lista del jefe carga todas las modelos para calcular el alcance.

### Fase 3, F3

Portal de la modelo para sus publicaciones (`/empleada/posts`).

- Ruta con sesion propia (como el historial), enlace "Publicaciones" en la barra
  del portal y entrada en el `matcher` del middleware (solo renueva sesion).
- Logica pura probada en `lib/employee-posts.ts`: etiquetas de estado, acciones
  por estado, avisos de edicion de un publicado y de borrado (eliminar frente a
  archivar), traduccion de errores, limites previos a subir, portada y orden.
- Lecturas en `lib/data/employee-posts.ts` y acciones en
  `lib/actions/employee-posts.ts` (archivo propio con `apiFetch`).
- Media: una por Server Action, en serie, con estado por archivo, barra de
  "Subidos N de M", reintentar y descartar. Fotos comprimidas con `comprimirFoto`;
  videos validados en el navegador (duracion del metadato, peso), portada
  capturada en canvas y `width`/`height`/`durationMs` leidos del video. Video y
  portada tienen que caber juntos en 20 MiB.
- `next.config.ts`: `experimental.middlewareClientMaxBodySize: "20mb"`. El
  middleware cortaba en silencio a 10 MB el cuerpo de las rutas de su matcher, y
  la Server Action recibia el multipart truncado. Afecta a todo el matcher: una
  peticion grande puede ocupar hasta 20 MB de memoria.
- Se sube a 30/min el limite de `POST .../media` (modelo y equipo): con 10 por
  minuto, subir diez archivos y reintentar uno daba 429.
- UI en `components/empleada/posts/`: lista con miniaturas, estado, motivo y me
  gusta; el editor sustituye a la lista; orden con botones subir y bajar de 44 px;
  confirmacion previa al primer cambio de un publicado; `DialogoConfirmacion`
  movido a `components/ui` (el del chat web lo reexporta). El borrador se crea
  al guardar el texto o subir el primer archivo.

Pendiente:

- Verificacion en navegador y contra backend real: portada de video en iOS y
  Android, WebM con duracion `Infinity`, videos de 10 a 20 MB de punta a punta,
  413 y error de cuerpo de la Server Action, dialogos en Safari y app instalada.
- Un video de 20 MB exactos no cabe con su portada: el tope practico es de unos
  19,9 MB, hasta las URLs prefirmadas.
- Sin texto alternativo por foto. El dominio publico de R2 en `remotePatterns`
  sigue pendiente.
- Cancelar la confirmacion tras elegir archivos en un publicado no libera sus
  vistas previas hasta recargar.

### Fase 3, F4 (cola de publicaciones del equipo)

- `/jefe/publicaciones` (direccion del aviso `post_pending`) y
  `/admin/publicaciones` (menu Control) con el mismo `ColaDePublicaciones`.
  Componentes en `components/jefe/publicaciones/`.
- Navegacion del jefe: sin septima celda. La cola cuelga de "Hoy" como tercera
  entrada de `SelectorDeBandeja` (Telegram, Chats web, Publicaciones). Insignia
  de pendientes con texto accesible en "Hoy", leida al montar, al navegar (como
  mucho cada 30 s) y al volver a la app.
- Cola con filtros por estado (Por revisar por defecto, del mas antiguo al mas
  nuevo; Rechazadas, Publicadas, Archivadas), por modelo y "Cargar mas".
- Revision con todas las medias a tamano util: fotos ampliables, video con
  controles nativos, sin autoplay y `preload="metadata"` para comparar la
  duracion real con la declarada. Aviso "Edicion de una publicacion ya aprobada;
  conserva sus likes".
- Aprobar no se deshabilita: si falta revisar alguna media, lo dice y lleva el
  foco a ella. Foto revisada = cargada y a la vista (60 %) o abierta; video visto
  = `video.played` cubre el 90 %. Aprobar, rechazar (motivo obligatorio, 1..500)
  y archivar con `DialogoConfirmacion`. 409 y 404 releen la cola con aviso.
- Tiempo real: `post_pending` relee la cola (400 ms), al reconectar y al volver.

Pendiente:

- Verificacion en navegador y contra un backend real.
- Backend: no hay conteo de pendientes (la insignia pide 20 y dice "20+"), ni
  lista de modelos al alcance del jefe, ni `bytes`/`mimeType` en la media (sin
  peso del video), ni evento al equipo cuando otro jefe decide un post.
- Lo revisado de cada post vive en memoria.
- Publicar como jefe (`POST /staff/posts`, media, `/publish`) queda para un paso
  posterior.

## Fase 5: personal sin Telegram (plan y decisiones)

Objetivo: que ningun rol (admin, jefe, empleada, chofer, candidata) necesite
Telegram para entrar, operar ni enterarse de nada. Estrategia: reemplazar la
funcion y despues borrar; no se porta ningun handler de Telegram. Al terminar,
`telegram/` y `telegram-conversations/` quedan sin consumidores fuera de sus
carpetas (salvo columnas y entidades) y la Fase 6 es solo borrar.

### Decisiones tomadas (recomendaciones del planificador)

1. Sin proveedor de correo, el restablecimiento de contrasena lo hace el admin
   (o el jefe sobre su equipo) con contrasena temporal y cambio forzado en el
   primer acceso. El flujo por correo llega cuando haya proveedor.
2. Un solo login para todos los roles: `/ingresar`. `/admin` sin sesion
   redirige ahi.
3. Fotos semanales: al quitar el filtro por `telegramChatId`, todas las modelos
   pasan a estar sujetas a la multa; se da una semana de gracia sin multa.
4. `modo_bot` se retira del reparto de choferes y del aviso a la empleada: todos
   usan la plataforma.
5. Se conservan los dos sistemas de reporte (`conduct_reports` y
   `employee_reports`) y se da entrada web al segundo desde el chat del cliente y
   el portal del chofer.
6. Servicio grupal del cliente web: el jefe elige las modelos en `/jefe/grupos`;
   el cliente conversa, ve la cotizacion y manda el comprobante.
7. Recordatorio del reglamento: push a las 3 h y despues una vez al dia, con
   tope.
8. El reglamento no bloquea nada (solo fija trust score y orden de candidatas).
9. Reparto de choferes: se ignoran ubicaciones con mas de 15 minutos de
   antiguedad y el jefe ve cuando la ubicacion esta vieja.

### No se porta (aprobado por recomendacion)

Comandos de admin sobre clientes de Telegram (`/pausarbot`, `/enviar`,
`/chats`, espia...), grupo del jefe con temas, enrutado de la IA hacia el jefe
por Telegram y su infraestructura (guardia de callbacks, cola de envio),
`/panel`, `/portal` y deep links, fotos exclusivas para clientes (diferidas),
trio y "otras modelos / modelo ocupada", wizards de servicio manual por botones,
alerta de sentimiento (solo si se porta la calificacion del cliente con
comentario), y los schedulers de borrado de mensajes y mantenimiento de sesion.

### Etapas

- Etapa 1 (secuencial): B-acceso (cambio de contrasena propio, restablecimiento
  por admin con contrasena temporal, `debe_cambiar_password`) y F-acceso (un
  solo login, portales sin token redirigen al login, cambio forzado).
- Etapa 2 (carriles en paralelo, archivos disjuntos): B-onboarding (reglamento y
  cuestionario web), B-candidatas (evaluacion publica por token), B-chofer
  (disponibilidad y frescura de ubicacion), B-calificaciones-cliente
  (calificar, reportar y volver a contratar desde el chat; choferes por
  calificar), B-schedulers (weekly-content, challenges, recordatorios sin
  Telegram), B-grupos (G1-G5) y B-emisores (quitar ~55 envios de
  `services.service.ts` y los de `driver-trips`, con su gemelo web).
- Etapa 3 (secuencial): B-portales (`JwtAuthGuard` + roles en lugar de
  `PortalAuthGuard`, borrar `portal-session`, canje de token y
  `Telegram.WebApp`), B-panel-access (borrar pases), limpieza de bandejas de
  Telegram, mover `CustomerBookingSession` a `booking/entities/`, prueba de
  aceptacion con Telegram desactivado.

Metrica de avance (debe bajar a cero fuera de las carpetas de Telegram):
`rg -l "telegram.service|telegram.module|InjectBot|telegram-link-code|telegram-portal-buttons" backend/src --glob '!backend/src/telegram/**' --glob '!backend/src/telegram-conversations/**' --glob '!**/*.spec.ts'`

### Fase 4 (frontend)

- `/cuenta` pasa a ser el perfil del cliente (la ruta no cambia: middleware,
  destinos del login y verificacion del correo ya llevan ahi). La barra
  `NavegacionCliente` y el titulo dicen "Mi perfil".
- Lectura con `lib/data/perfil-cliente.ts` (`GET /client-accounts/me/perfil`)
  envuelta en `optionalSource`: un fallo de red deja aviso y `BotonReintentar`;
  un 401 se reemite y manda a `/ingresar`.
- Secciones: estado (`TarjetaEstado`; restringida en dorado oscuro, con texto
  generico), calificacion (`TarjetaCalificacion`: "4,5" de 5 y "N
  calificaciones"; sin promedio, "Aun sin calificacion suficiente" y nunca una
  estrella vacia ni un cero), nivel (`TarjetaNivel`, sin beneficios ni
  progreso), servicios completados y "Miembro desde" en hora de Mexico.
- `FormNombre` y `FormContrasena` (`current-password` / `new-password`,
  mostrar/ocultar con `aria-pressed`, campos vaciados tras el exito con aviso de
  que se cerraron las otras sesiones). Exito en `role="status"`, error en
  `role="alert"`.

Pendiente:

- Verificacion en navegador y contra el backend real.
- El backend distingue los dos 400 del cambio de contrasena solo por el texto;
  conviene un `code` estable.
- Definir que limita una cuenta `restringida` y a que canal remitir.
- No hay recuperacion de contrasena olvidada (depende del proveedor de correo).

### Fase 4 (backend)

Perfil del cliente, edicion de nombre y cambio de contrasena, en
`ClientAccountsModule`.

- Rutas, todas `JwtAuthGuard` + `RolesGuard` + `@Roles('cliente')`:
  `GET /client-accounts/me/perfil` devuelve `{ nombre, email, correoVerificado,
  miembroDesde, servicios, calificacion: { promedio, cantidad }, nivel: { codigo,
  nombre }, estado: 'activa'|'restringida' }`, lista cerrada copiada campo por
  campo; sin ficha 404. `PATCH /client-accounts/me` (`CsrfGuard`, 10/min)
  recibe `{ nombre }` 1..255 y responde `{ nombre }`. `POST
  /client-accounts/me/password` (`CsrfGuard`, 5/min) recibe `{ actual, nueva }` y
  responde 204; una actual incorrecta (o cuenta inexistente, comparada contra un
  hash de relleno) responde 400 generico; una nueva igual a la actual, 400.
- Calificacion recibida: mismo criterio que `DisciplineService.ratingSummary`
  (`employee_to_client`, sin `pending` ni `overturned`); con menos de
  `MINIMO_DE_CALIFICACIONES = 3` el promedio es `null` y la cantidad se devuelve
  igual. No se expone comentario, quien califico ni ids.
- Estado: `restringida` si hay una suspension o expulsion vigente del cliente,
  leida por SQL directo en `disciplinary_sanctions`. No se inyecta
  `DisciplineService`: cerraria un ciclo de modulos y su `getActiveSanction`
  escribe. Nunca se expone motivo, tipo ni fechas.
- Nivel: `calcularNivel` en `nivel-del-cliente.service.ts`, fija en `inicial`
  hasta que el dueno defina los niveles; es el unico lugar que debe cambiar. No
  usa `LoyaltyTier` ni `ClientMembership`. Sin migracion.
- Cambio de contrasena: hash nuevo y revocacion de las demas `AuthSession` del
  usuario en una transaccion; se conserva la familia de la sesion actual, no solo
  su `sid`, para no revocar la sesion que nace de una renovacion cruzada.
- `@SesionActual()` (`auth/decorators/sesion-actual.decorator.ts`) relee el access
  token con el mismo extractor que `JwtStrategy` (ahora exportado como
  `extraerAccessToken`) y lo decodifica; solo es seguro detras de `JwtAuthGuard`.

Pendiente:

- Probar contra Postgres real las consultas de calificacion, servicios y
  sancion y el UPDATE de revocacion; probar las rutas de punta a punta.
- Definir con el dueno los niveles del cliente y cambiar solo `calcularNivel`.

### Fase 5, B-acceso (backend)

- Migracion `1811003000000-AddMustChangePassword`: `usuarios.debe_cambiar_password
  boolean NOT NULL DEFAULT false` (idempotente, con `down`).
- `CuentaDelPersonalService` con tres rutas en `UsersController`, todas con
  `JwtAuthGuard + RolesGuard + CsrfGuard` y `@Throttle`:
  - `PATCH /users/me/password` (admin, jefe, empleada, chofer; 5/min):
    `{ actual, nueva }`, nueva 8..72 con letra y numero y distinta de la actual;
    204. Quita la marca y revoca las demas sesiones conservando la actual y su
    familia.
  - `PATCH /users/me` (10/min): `{ nombre?, apellido?, telefono? }`, lista
    cerrada (un campo extra da 400). Email, rol y `activo` siguen siendo del
    admin.
  - `POST /users/:id/reset-password` (admin, jefe; 10/min): genera una temporal
    de 14 caracteres (`crypto.randomInt`, sin caracteres ambiguos), guarda solo
    el hash, pone la marca, revoca todas las sesiones del objetivo y devuelve
    `{ passwordTemporal }` una sola vez (nunca en logs). Alcance: admin sobre
    todo el personal salvo si mismo y los clientes; jefe solo sobre modelos con
    `jefeId`/`jefeSecundarioId` = el; jefe sobre jefe o admin 403; jefe sobre
    chofer 404 (no hay relacion chofer-jefe: solo el admin); cuenta desactivada
    409.
- Alta de personal (`UsersService.create`, `EmployeesService.create`,
  `DriversService.create`) marca `debe_cambiar_password = true`; el admin
  sembrado no.
- `GET /auth/me` y `{ user }` de login, refresh, register, panel-access y
  portal-session incluyen `debeCambiarPassword`. La marca es UX: el backend no
  bloquea la API; la proteccion real es que la temporal se entrega una vez y las
  sesiones previas se revocan.
- Cierre de un hueco: `PATCH /users/:id` aceptaba `password` y dejaba a un jefe
  cambiar la clave de cualquier cuenta que no fuera admin sin alcance, sin marca
  y sin revocar sesiones. Ahora solo un admin puede, y marca el cambio forzado
  (salvo sobre su propia cuenta).

Pendiente:

- Migracion sin probar contra Postgres real.
- `PATCH /users/:id` de un admin que cambia la clave de otro no revoca las
  sesiones de esa persona (el restablecimiento si).

### Fase 5, F-acceso (frontend)

- `/ingresar` es el unico login; `LoginForm` de admin se borra y `/admin` sin
  sesion redirige ahi. El middleware y `lib/roles.ts` reparten destinos por rol.
- `/cambiar-contrasena` (cambio forzado) y `SeccionSeguridad` en los ajustes de
  cada rol; `RestablecerContrasena` entrega la temporal una sola vez.
- Acciones en `lib/actions/acceso-personal.ts`.

Pendiente:

- Portales sin token redirigen al login (Etapa 3, B-portales).
- Probar el flujo completo contra backend y Postgres reales.

### Fase 5, B-onboarding

Reglamento y cuestionario del personal (empleada, chofer, jefe) por web, en
`EmployeeOnboardingModule`. No se porta ningun handler de Telegram; el flujo de
Telegram sigue intacto hasta la Fase 6.

- `ReglamentoWebController` (`staff-onboarding/me`), `JwtAuthGuard + RolesGuard +
  CsrfGuard`, `@Roles('empleada', 'chofer', 'jefe')`:
  - `GET /staff-onboarding/me`: `{ reglamento: { titulo, contenido,
    publicadoEn, puntajeMinimo } | null, cuestionario: { estado, esRenovacion,
    intentos, mejorPuntaje, aprobadoEn, pregunta } | null }`. Sin reglamento
    publicado para el rol responde vacio (no 404). Si la persona no tenia
    asignacion se crea aqui (`ensureCurrentAssignmentForUser`).
  - `POST /staff-onboarding/me/questionnaire` (10/min): empieza o retoma el
    intento abierto; devuelve `{ completado: false, pregunta }`.
  - `POST /staff-onboarding/me/questionnaire/answers` (30/min): `{ opcionId }`
    (uuid). Devuelve la siguiente pregunta o `{ completado: true, aprobado,
    puntaje, mejorPuntaje, puntajeMinimo, correctas, total, intentos }`.
  - La pregunta sale como `{ id, texto, numero, total, opciones: [{ id, texto
    }] }`: sin `isCorrect` y sin trust score en ninguna respuesta (el trust
    score ordena candidatas y es para quien asigna).
- La logica de intentos, variantes por casilla, puntaje y trust score sigue en
  `EmployeeOnboardingService`; `ReglamentoWebService` solo decide que se muestra
  (`getNextQuestion` paso a ser publico para eso).
- Recordatorio (decision 7): `ReglamentoRecordatoriosScheduler`, con clave propia
  `ADVISORY_LOCKS.onboardingWebReminders` (811_021; compartir la de Telegram
  haria que uno de los dos ciclos se saltara siempre el turno). Corre sin
  depender del token del bot. En cada ciclo:
  1. Crea la asignacion al personal activo sin asignacion cuyo rol ya tiene
     reglamento (antes nacia al vincular Telegram).
  2. Push a las `ONBOARDING_REMINDER_HOURS` (3 h) de `assigned_at` y despues uno
     cada 24 h mientras no este aprobado (incluye intento a medias y
     reprobado), hasta `MAXIMO_DE_RECORDATORIOS = 7`. Clave de dedupe
     `onboarding:recordatorio:<asignacion>:<n>`; se avisa y despues se cuenta.
     Se cuenta aunque la persona no tenga dispositivos.
  3. El texto del push no lleva contenido ni puntajes. Destino por rol:
     `/empleada/portal`, `/chofer/portal`, `/jefe` (`DESTINO_POR_ROL`).
- No bloquea nada (decision 8): ninguna ruta ni guardia consulta el estado del
  cuestionario.
- Migracion `1811004100000-AddOnboardingWebReminders`:
  `employee_onboardings.web_reminder_count smallint NOT NULL DEFAULT 0` y
  `last_web_reminder_at timestamptz NULL`, idempotente y con `down`. No reutiliza
  `reminder_sent_at` para que los dos canales no se apaguen entre si.

Pendiente:

- Migracion y consultas (`asignarAlPersonalSinReglamento`,
  `recordatoriosPendientes`) sin probar contra Postgres real.
- Confirmar con el dueno el tope de 7 recordatorios y si deben respetar un
  horario (hoy el diario sale a la hora en que se asigno, tambien de madrugada).
- Al desplegar, las asignaciones antiguas sin aprobar empiezan a recibir
  recordatorios web desde el primer ciclo.
- Frontend: vista del reglamento y del cuestionario; cuando exista su ruta,
  cambiar solo `DESTINO_POR_ROL`.
- Los recordatorios no se pueden silenciar desde ajustes (sin `tipo`); si se
  quiere, registrar el tipo en `avisos-catalogo.ts`.
- Fase 6: borrar `telegram-onboarding.*`, `findPendingDeliveries`,
  `findDueReminders`, `markWelcomeSent/RegulationSent/ReminderSent` y las
  columnas `welcome_sent_at`, `regulation_sent_at`, `reminder_sent_at`.

### Fase 5, B-chofer (backend)

Decisiones 4 y 9: `modo_bot` fuera del reparto y del aviso a la empleada, y
ubicaciones de mas de 15 minutos ignoradas en el reparto.

- `drivers/ubicacion-fresca.ts`: `MINUTOS_DE_UBICACION_FRESCA = 15` y
  `sqlUbicacionFresca(alias)`, la condicion unica (`ultima_ubicacion_at` no nula
  y `>= now() - interval '15 minutes'`, con el reloj de PostgreSQL). Una marca
  nula cuenta como vieja: es la posicion tecleada a mano en el alta o la
  edicion, que no actualiza `ultima_ubicacion_at`. La aplican el reparto, su
  diagnostico, `findAvailableDriversOrderByDistance` y la ficha del jefe.
- `ServicesService.dispatchViaje`: quita `chofer.modo_bot = true` y exige
  `sqlUbicacionFresca('chofer')`. Haversine sigue en PostgreSQL
  (`calcular_distancia_haversine`).
- `ServicesService.aceptar`: se borra el conteo previo de choferes con
  `modo_bot` que mandaba el viaje solo a Uber. Ahora siempre se despacha; sin
  chofer elegible, `notifyNoDriversAvailable` avisa al jefe, que decide si lo
  cambia a Uber. El aviso de Telegram a la empleada ya no mira `modoBot`.
- `diagnostico-de-reparto.ts`: deja de contar "con Telegram vinculado" (el
  reparto ya no lo exigia y el diagnostico culpaba a un chat sin vincular) y
  anade el escalon "con ubicacion de los ultimos 15 minutos", con su linea
  propia cuando es ahi donde cae a cero.
- `GET /drivers` y `GET /drivers/:id` devuelven `ubicacionVieja: boolean`
  (campo calculado, no columna, como `sancionada`): true si falta la posicion o
  el reparto la ignora. Lo decide PostgreSQL con la misma condicion. Junto con
  `ultimaUbicacionAt`, que ya salia, es lo que el jefe necesita.
- Sin migracion: `ultima_ubicacion_at` ya existia y `LocationsService` la
  escribe al menos una vez por minuto mientras el portal manda posicion.
- Pruebas: `ubicacion-fresca.spec.ts`, `diagnostico-de-reparto.spec.ts`,
  `drivers.service.ubicacion.spec.ts`, `services.reparto-choferes.spec.ts`; el
  doble de `choferesRepository` en `services.accept-concurrency.spec.ts` queda
  vacio para probar que aceptar ya no consulta choferes.

Pendiente:

- Frontend: mostrar `ubicacionVieja` (y la antiguedad desde
  `ultimaUbicacionAt`) en `/admin/drivers`, el mapa y la ficha; anadir el campo
  a `Driver` en `catalogo-cs/lib/types.ts`. El toggle de `modo_bot`
  (`lib/actions/modo-bot.ts`) ya no tiene efecto en el reparto.
- El expediente del chofer en `god-eye.service.ts` no expone
  `ultima_ubicacion_at` ni la marca; quedo fuera por ser archivo compartido.
- La ubicacion de la empleada (punto de recogida del viaje de ida) no tiene
  limite de antiguedad; la decision 9 habla solo de choferes.
- Probar contra Postgres real la consulta del reparto y la del diagnostico.
- Fase 6: borrar la columna `modo_bot` de `choferes` y `empleadas`, sus campos
  en los DTO de alta y el toggle del panel.

### Fase 5, B-schedulers

Contenido semanal, retos y recordatorio de cita sin Telegram. Los avisos salen
por `NotificationsService.notificar` (push) con `dedupeKey`, asi que un
guardado que falle tras avisar no duplica el aviso en la pasada siguiente. Los
tres ciclos siguen bajo su `withAdvisoryLock` (`weeklyContent`, `challenges`,
`serviceSchedule`); no hizo falta clave nueva.

- Fotos semanales (decision 3): `WeeklyContentScheduler` ya no filtra por
  `telegramChatId`; pide fotos a toda modelo con `catalogoActivo`. Ni el
  scheduler ni el de retos se apagan sin token del bot.
- Semana de gracia: `WeeklyContentService.esSemanaDeGracia` es verdadera cuando
  la modelo no tiene ningun `weekly_content_schedules` anterior al ciclo. Se
  deriva de la historia, sin migracion. Quien ya estaba sujeta (tenia Telegram)
  tiene ciclos previos y no la recibe; quien entra por primera vez, incluida una
  modelo nueva, si. En gracia el recordatorio dice que no hay multa y al agotar
  los avisos el ciclo se cierra en `falta_aplicada` sin multa, sin registro de
  corte y sin reporte de conducta, con un aviso que lo explica.
  `getWeeklyStatusForEmployee` devuelve `semanaDeGracia`.
- Avisos de fotos: pedido del viernes, recordatorios ("N de M") y rechazo con
  motivo (recortado a 120 caracteres) con tipo `fotos_semanales`; la multa con
  tipo `sancion`. Todos llevan a `/empleada/portal?seccion=fotos`. Se retiraron
  `TelegramService`, `PanelAccessService` y `botonesDePortal` del modulo.
- Retos: `ChallengesService` avisa por push al `usuario_id` de cada participante
  (empleada o chofer) al empezar y al terminar (su lugar y el ganador), con
  tipo nuevo `retos` en `avisos-catalogo.ts` (apagable por empleada y chofer).
  `ChallengesModule` importa `NotificationsModule` en lugar de `TelegramModule`.
- Recordatorio de cita (`ServiceScheduleScheduler`, 45 min antes): corre
  siempre; la modelo recibe push hacia `/empleada/servicio` y el jefe hacia
  `/jefe`. Se retiraron el mensaje directo a la modelo y el del grupo del jefe
  con botones `sched_trans` (el grupo con temas no se porta). El texto no lleva
  nombres ni hora.

Pendiente:

- Frontend: mostrar `semanaDeGracia` en la seccion de fotos del portal (hoy
  muestra el importe de la multa aunque esa semana no se cobre).
- `ServiceScheduleScheduler` conserva `@InjectBot` solo para el recordatorio al
  cliente de Telegram (la Fase 5 es del personal); se borra en la Fase 6. Sigue
  contando en la metrica de avance.
- `TelegramAdminUpdate` conserva el handler `sched_trans`, ya sin emisor.
- Los portales de empleada y chofer no tienen seccion de retos: el aviso abre
  el portal sin mas.
- Probar contra Postgres real el `count` con `LessThan` sobre `semana_inicio`
  (`date`) y el ciclo completo de un viernes a un martes.

### Fase 5, B-calificaciones-cliente

Modulo nuevo `ServiceFeedbackModule` (`backend/src/service-feedback/`), sin
migracion. No hay reglas nuevas: cada accion entra por el mismo metodo que el
bot (`createClientRatingIdempotent`, `addClientRatingReason`,
`EmployeeReportsService`), asi que ventana de 24 h, propiedad del servicio,
indice unico de reportes y efectos disciplinarios no pueden divergir.

- Cliente (`ClientServiceFeedbackController`, todo `JwtAuthGuard` + `RolesGuard`
  + `@Roles('cliente')`; las mutaciones con `CsrfGuard` y `@Throttle`):
  - `GET /client-feedback/pending?empleadaId=`: servicios finalizados en las
    ultimas 24 h, agrupados por servicio, con `modelos[{ id, nombreArtistico,
    estrellas|null }]` (en un grupal, cada participante no cancelada) y
    `categoriasReportadas`. Tope de 20 servicios.
  - `POST /client-feedback/services/:serviceId/rating` (10/min): `{ estrellas,
    empleadaId?, motivo?, comentario? }`. 201 si la crea, 200 si ya existia
    (devuelve la primera). Una calificacion baja no exige comentario, como en
    el bot; el motivo se guarda como comentario si no hay uno, y llegado despues
    se anade con `addClientRatingReason` (no en grupales). Copia las estrellas a
    `servicios.calificacion` solo si esta vacia y es la modelo principal.
  - `POST /client-feedback/services/:serviceId/report` (5/min): `{ categoria,
    descripcion }` a `employee_reports` con `origin = 'cliente'` y la misma
    `reporter_key` que el bot. Devuelve solo `{ id, categoria, creadoEn }`.
  - `POST /client-feedback/services/:serviceId/rehire` (10/min): el chat de un
    servicio aceptado queda `con_servicio` y la IA ya no contesta, asi que se
    cierra (solo si sigue colgado de ese servicio) con aviso
    `conversation_status_changed` al cliente, y se abre otro con la misma
    modelo via `openWithEmployee` (201/200, `ResumenDeConversacion`). Si ya
    habia otro chat abierto con ella, se devuelve ese. Servicio ajeno 404, sin
    terminar 409.
- Personal (`PortalServiceFeedbackController`, ya con sesion web y rol, no con
  `PortalAuthGuard`; mismo prefijo que cada portal):
  - `GET /employee-portal/ratings/pending-drivers` (`empleada`): choferes por
    calificar, `DisciplineService.listarChoferesPorCalificar`, viajes
    finalizados de sus servicios en las ultimas 24 h sin calificacion
    `employee_to_driver` suya. Se califica con el `POST
    /employee-portal/ratings` que ya existia.
  - `POST /driver-portal/employee-reports` (`chofer`, CSRF, 5/min): `{ viajeId,
    categoria, descripcion }` a `employee_reports` con `origin = 'chofer'`.
- `EmployeeReportsService`: `createFromClientAccount` (ficha por `usuarioId`) y
  `createFromDriverAccount` (por viaje propio y finalizado); la logica del
  cliente se comparte con la via de Telegram.

Pendiente:

- Frontend: tarjeta de valoracion en `/chats/[id]` (estrellas, motivo,
  reportar, volver a contratar), lista de choferes por calificar en el portal
  de la modelo y formulario de reporte en el portal del chofer. Las rutas de
  portal nuevas piden cookie de sesion: no funcionan con el token por query.
- `ServicesService.sendPostServiceSurvey` sigue mandando la encuesta solo por
  Telegram; falta el aviso web que invite a valorar (carril B-emisores).
- `listarClientesPorCalificar` y `listarEmpleadasPorCalificar` ofrecen 7 dias,
  pero calificar solo se admite 24 h: ofrecen servicios que el servidor
  rechaza. La lista nueva usa 24 h.
- El reporte de un grupal apunta siempre a la modelo principal del servicio.
- Cerrar el chat al volver a contratar no avisa a los jefes por SSE; su
  bandeja lo ve al recargar.
- Probar contra Postgres real la consulta de pendientes (LATERAL con `UNION`,
  `array_agg` de categorias) y el `UPDATE` de cierre de la conversacion.

### Fase 5, B-candidatas

Evaluacion de candidatas por web, sin Telegram ni sesion, sobre el
`CandidateScreeningModule` que ya existia (banco de preguntas, evaluaciones con
token, respuestas y alta en catalogo). Sin migracion: el token aleatorio de
`candidate_screenings` (72 bits, base64url, indice unico) ya era la credencial
del enlace de Telegram y pasa a serlo del enlace web. El flujo de Telegram sigue
intacto hasta la Fase 6.

- `CandidateScreeningPublicController` (`candidate-screening/public`), publico a
  proposito: sin `JwtAuthGuard`, `RolesGuard`, `@Roles` ni `CsrfGuard` (la
  candidata no tiene cuenta y un sitio ajeno no tiene el token). `@Throttle`
  60/min en las dos rutas, holgado porque el trafico anonimo llega por el proxy
  de Next y el throttler lo cuenta casi todo junto.
  - `GET /candidate-screening/public/:token`: `{ nombre, estado, pregunta: { id,
    texto, numero, total, opciones: [{ indice, texto }] } | null }`. Opciones
    vacias = respuesta escrita. Lista cerrada: nunca `isCorrect`, telefono,
    token ni quien la creo. Es lectura pura: no marca inicio, porque la vista
    previa del enlace en mensajeria hace un GET. Completada devuelve `pregunta:
    null` (el enlace no admite mas respuestas: es de un solo uso en ese
    sentido). Token con forma imposible o inexistente: el mismo 404.
  - `POST /candidate-screening/public/:token/answers` (200): `{ preguntaId,
    opcion? | texto? }`. `preguntaId` debe ser la pregunta pendiente; si no, 409
    (un doble envio no se guarda como respuesta de la pregunta siguiente). Con
    opciones exige `opcion` en rango y guarda su texto, como el bot; sin
    opciones exige `texto` de 2 a 4000. La primera respuesta pasa `pendiente` a
    `en_progreso` (condicionado, no pisa el inicio de Telegram). Devuelve `{
    completado: false, pregunta }` o `{ completado: true }`, sin puntaje.
- `registrarRespuesta` es comun a Telegram y web: el indice unico (evaluacion,
  pregunta) resuelve dos envios simultaneos con 409, y el cierre es un `UPDATE
  ... WHERE status <> 'completado'`, de modo que solo quien la cierra avisa.
- Resultado para quien decide: al completarse se mantiene el evento SSE
  `candidate_screening.completed` a `jefes` y se anade push a cada admin activo
  hacia `/admin/candidatas/:id`, sin el nombre de la candidata (pantalla de
  bloqueo), con `dedupeKey` `candidate_screening:completed:<id>`. Solo admins:
  `/admin/candidatas` y el controller de gestion siguen siendo `@Roles('admin')`.
- Decision 8: el reglamento del personal y su trust score no se mezclan con
  esta evaluacion; aqui no hay puntaje ni bloqueo.
- Pruebas: `candidate-screening.service.spec.ts`.

Pendiente:

- Frontend: pagina publica `/candidata/[token]` (o la ruta que se elija) fuera
  de las rutas protegidas del middleware, y en `CandidatasClient` cambiar
  `getCandidateScreeningTelegramUrl` por el enlace web (y el texto "por
  Telegram" del modal y del detalle).
- Confirmar con el dueno: si el jefe debe ver o gestionar candidatas (hoy solo
  admin); si los enlaces deben caducar (no hay columna de expiracion; el texto
  del bot ya dice "o ya expiro" sin que exista); si se quiere un puntaje de
  aciertos en preguntas con opciones (pediria guardar `is_correct` por
  respuesta, porque el banco se puede editar despues).
- `deleteQuestion` borra la pregunta del banco aunque una evaluacion abierta la
  tenga en su lista: `getNextQuestion` responde 404 y la candidata queda
  atascada, por web y por Telegram. Conviene desactivar en lugar de borrar o
  saltar las que falten.
- Con el token en la ruta, queda en los registros de acceso del proxy.
- Alta tras evaluar: `CandidateDetailClient` sigue pasando `telegramChatId` al
  registrar; sin Telegram queda vacio, sin efecto.
- Fase 6: borrar `bindTelegram`, `telegram_chat_id` de `candidate_screenings`,
  `onCandidateScreening*` de `telegram-auth.update.ts` y el payload
  `candidata_` de `telegram-start-payload.ts`.

### Fase 5, B-emisores

Envios de Telegram al personal (jefe, admin, modelo, chofer) fuera de
`services.service.ts` y `drivers/driver-trips.service.ts`. Cada uno se borro y,
si no tenia ya gemelo, se le dio uno por push (`NotificationsService.notificar`,
con `dedupeKey`). Los textos del push no llevan nombres, placas, notas ni
importes: salen en la pantalla de bloqueo. Sin migracion.

Regla aplicada: solo se quitan los envios al personal. Los del cliente que
todavia reserva por Telegram se conservan, igual que en B-schedulers, porque
la Fase 5 es del personal y ese canal se borra en la Fase 6.

- Medida (metrica de avance, `rg -l` de la seccion de la Fase 5): 17 archivos
  antes y 17 despues. Los dos archivos siguen contando porque conservan los
  envios al cliente (`@InjectBot` en `ServicesService`, `TelegramService` en
  `DriverTripsService`). Llamadas a la API de Telegram: `services.service.ts`
  de 61 a 16 (15 al cliente y el `getFileLink` de la captura que el jefe sube
  por el chat); `driver-trips.service.ts` de 8 a 2 (las dos al cliente).
- `ServicesService` ya no inyecta `TelegramService`.
- Gemelo que ya existia (solo se borro el Telegram): servicio pendiente al jefe
  (`notificarJefeServicioPendiente`), asignacion y recordatorio de aceptacion a
  la modelo, aceptacion y cita agendada (`new_service` del puente y
  `avisarEmpleadaDeServicio`), panico, sin choferes, cancelacion a modelo y
  chofer, regreso elegido (`return_transport_selected`), transporte externo
  asignado, aviso de extension, prorroga al chofer, oferta de viaje, captura
  del Uber, calificar al cliente, chofer en camino y chofer llegado.
- Push nuevo:
  - Chofer: racha de rechazos y multa (`tipo: sancion`, clave por viaje o por
    sancion); calificar a la pasajera al terminar un viaje
    (`ratings/pending-employees`).
  - Modelo: cancelacion por demora; servicio encadenado iniciado en el mismo
    sitio (`notifyScheduledServiceStarted`) o listo con transporte; viaje
    cambiado a Uber; Uber en camino y Uber llegado (marcados por el jefe);
    llegada al destino de la ida; monto definitivo; calificar al chofer
    (`ratings/pending-drivers`).
  - Jefe: regreso pendiente a los tres jefes posibles (el del servicio, el
    principal y el secundario de la modelo), con clave por momento
    (`adelantado`, `finalizado`, `recordatorio-N`); pedir el Uber del
    servicio encadenado.
- Corregido de paso: el evento en vivo `uber_en_route` / `uber_arrived` a la
  modelo solo salia si tenia Telegram.
- `no_drivers_available` lleva ahora `motivo` en `data`: antes el motivo solo
  salia en el tema del grupo.
- `saveUberScreenshotFromDashboard` ya no exige que la modelo tenga Telegram
  (devolvia 409) ni le reenvia la foto; responde `{ imageUrl }` (el frontend
  no leia `fileId`).
- Borrado por "No se porta" (grupo del jefe con temas): mensajes al tema,
  `deleteForumTopic` al rechazar y al cerrar, `cerrarTemaDelServicio`,
  `avisarAlJefe` del chofer, `retirarAvisosDeCamino`,
  `cambiarBotonesDeLaEmpleada`. El aviso de tres recordatorios de regreso a
  todos los jefes y admins por Telegram queda en el push al jefe del servicio
  y, para los admins, en el del puente.
- Sin cambios: el reparto de choferes (consulta, frescura, turnos, sanciones),
  `aceptar`/`rechazar` con jefe o admin y el relevo de jefe en `create`.
- Pruebas: `services.avisos-personal.spec.ts` (nueva) y ajustes en las de
  prorroga, cancelacion, empleada lista, transporte, aviso de extension,
  rechazo de oferta y `driver-trips.service.spec.ts`.

Pendiente:

- Envios al cliente de Telegram en estos dos archivos y `TelegramSession` /
  `parseSessionKey` (clientes que esperan a una modelo): Fase 6.
- `ServicesModule` y `DriversModule` siguen importando `TelegramModule` (el
  primero por `@InjectBot`, el segundo por `TelegramService`); se quitan con
  los envios al cliente.
- `saveUberScreenshot(fileId)` y `notifyReturnTransportAhead` solo los llama un
  handler de Telegram; el portal no tiene "no extender" y el regreso se adelanta
  solo desde el chat.
- `requestOpenEndedFinalPayment` (cuenta final de un servicio abierto) solo
  llega al cliente de Telegram; falta el aviso al chat web.
- Frontend: secciones de calificar en los portales y mostrar `motivo` en
  `no_drivers_available`; los push apuntan hoy a `/empleada/portal`,
  `/empleada/servicio`, `/chofer/portal` y `/jefe`.
- Columnas `telegram_empleada_mensaje_id`, `telegram_chofer_msg_oferta_id`,
  `telegram_empleada_msg_chofer_*` y `telegram_uber_file_id` ya no se escriben
  (salvo la ultima por la via del chat): borrarlas en la Fase 6.

Decisiones a confirmar:

- Conservar los envios al cliente de Telegram hasta la Fase 6 (criterio de
  B-schedulers); si se quieren quitar ya, hay que decidir que pasa con los
  clientes que solo usan el bot.
- El aviso de tres recordatorios de regreso iba a todos los jefes y admins;
  ahora va al jefe del servicio y a los admins.
- La cancelacion por demora y la racha de rechazos ahora avisan por push
  (antes solo por Telegram); la racha se puede silenciar con el interruptor de
  sanciones.

### Fase 5, B-grupos (backend)

Decision 6: servicio grupal del cliente web sin Telegram. El plan no detallaba
G1-G5; el implementador los definio asi (confirmar):

- G1, nacimiento: la solicitud nace de una conversacion web y la crea el jefe.
- G2, conversacion: mensajes del jefe, peticion de ubicacion y pin del chat.
- G3, cotizacion: al confirmarla, el cliente la recibe en su chat.
- G4, comprobante: el cliente lo sube por el chat y se cobra contra el saldo.
- G5, avisos: saldo, pago completo, rechazo del comprobante y push de inicio a
  las participantes.

Hecho:

- Migracion `1811005000000-LinkGroupRequestsToConversations`:
  `group_service_requests.conversation_id uuid NULL`, FK
  `fk_group_requests_conversation` a `conversations` con `ON DELETE SET NULL` e
  indice parcial `idx_group_requests_conversation`; idempotente y con `down`.
- `GrupoEnChatWebService` (`group-services/grupo-en-chat-web.service.ts`): todo
  lo del canal web. Depende solo de la base y de `ConversationNotifier`
  (`ConversationNotifierModule`): importar `ConversationsModule` cerraria un
  ciclo con `TelegramModule`.
- `ConversationNotifier.escribir({ conversationId, sender: 'jefe'|'sistema',
  texto })`: escritura dirigida que si lanza (404, y 409 si un `jefe` escribe
  en una cerrada); `notifyClient` no cambia.
- Rutas nuevas en `GroupServicesController` (`admin`, `jefe`):
  - `GET /group-services/chat-requests`: conversaciones no cerradas con
    `state.motivoDeEntrega = 'servicio_grupal'` y sin solicitud viva, con el
    alcance de la bandeja (`modelosAlAlcance`). Tope 50.
  - `POST /group-services/requests/from-conversation` (`{ conversationId }`,
    10/min): 404 fuera de alcance, 409 cerrada o si otro jefe ya organiza un
    grupo del cliente. Si el cliente ya tenia una solicitud viva sin chat web,
    se le engancha esta conversacion. Toma la conversacion para quien la crea
    (`HUMAN_ACTIVE`, solo si estaba con la IA o sin dueno) y avisa al cliente
    con el texto de la bandeja.
  - `POST /group-services/requests/:id/location-from-chat` (10/min): copia a
    la solicitud el ultimo pin `ubicacion` del cliente (y su direccion como
    referencia si no habia); 409 sin pin o si no viene del chat web.
- `CsrfGuard` a nivel de clase en `GroupServicesController` (deja pasar GET).
  Antes ninguna mutacion de grupos lo pedia; el panel ya manda el token.
- Rutas existentes con rama web cuando la solicitud tiene `conversationId`:
  `GET requests/:id/messages` lee los ultimos 200 mensajes de la conversacion
  con la forma `ConversationMessage` que ya pinta el panel (ubicacion como
  `location`, foto y comprobante como `photo`); `POST requests/:id/messages`
  escribe como `jefe` sin emojis; `request-location` deja un aviso; `catalog`
  responde 409 (el cliente web no elige: decision 6).
- Cotizacion: `confirmQuote` engancha el servicio a la conversacion
  (`service_id`, `con_servicio`, sin pisar otro) y deja la cotizacion:
  participantes vivas, duracion, traslado, total, pagado, forma de pago y, en
  transferencia con saldo, saldo y cuentas activas. Importes en centavos con
  `money.ts`, presentados en `es-MX`; los totales los calcula PostgreSQL
  (`calcular_total_servicio`).
- Comprobante: `servicioEsperaComprobante` en `comprobante-pendiente.ts` es el
  criterio unico; un grupal espera comprobante si es por transferencia y tiene
  `pending_balance > 0` (no usa `comprobante_pendiente`). Lo aplican la subida,
  el resumen del cliente y la bandeja (`joinServicioQueEsperaComprobante`). La
  subida registra `tipoCobro: 'grupal'` con el servicio ya enlazado, compara
  contra el saldo y deja como revisor al jefe del servicio, como Telegram. El
  dinero sigue entrando solo con CEP y `registerPayment`.
- Avisos web: saldo tras cualquier cambio que ya lo avisaba por Telegram;
  "pago completo" cuando un pago registrado deja el saldo en cero; rechazo
  manual del comprobante con el motivo pasado por `textoWebSeguro`. Los textos
  fijos no dicen nada de `PALABRAS_VETADAS_WEB` (spec).
- Inicio del grupal: el mensaje de Telegram con botones a cada participante se
  cambio por push (`/empleada/servicio`, `dedupeKey`
  `group_service_started:<servicio>:<modelo>`, sin nombres ni importes).
- Telegram al cliente se conserva en grupos (criterio de B-schedulers y
  B-emisores): mensajes, catalogo, ubicacion, saldo y rechazo siguen saliendo
  al cliente de Telegram; el web sale ademas, una vez por canal.
- Pruebas: `grupo-en-chat-web.service.spec.ts`,
  `group-services.chat-web.spec.ts`, `comprobante-pendiente.spec.ts`,
  `link-group-requests-to-conversations.spec.ts` y casos nuevos en
  `conversation-notifier.spec.ts` y `conversation-receipts.service.spec.ts`.

Pendiente:

- Frontend (no era de este carril): en `/jefe/grupos` listar
  `chat-requests` con boton "Armar grupo" (`from-conversation`), boton "Usar
  ubicacion del chat" y ocultar "Enviar catalogo" en solicitudes con
  `conversationId` (anadir el campo a `GroupServiceRequest` en
  `lib/types.ts`). El chat del grupo ya funciona con la forma actual. En
  `/chats/[id]` del cliente, el boton de comprobante aparece solo porque
  `comprobantePendiente` ya usa el criterio nuevo.
- Migracion y consultas sin probar contra Postgres real: `chat-requests`
  (`state->>`), la toma de control, el pin, el `JOIN` del comprobante con la
  rama grupal y el flujo completo cotizar, subir, confirmar CEP y registrar.
- Cancelar un grupal (`cancelService`, `releaseExpiredHolds`) no avisa al
  cliente por ningun canal, tampoco antes por Telegram.
- `releaseExpiredHolds` corre cada minuto en cada replica sin
  `withAdvisoryLock` (anterior a este carril); con varias replicas puede
  repetir el push de reserva vencida.
- Un grupal pagado en efectivo o tarjeta no se cobra por el chat; el mixto
  grupal tampoco (igual que en Telegram).
- Fase 6: borrar `openCatalog` por botones, `toggleCatalogSelection`,
  `confirmClientCatalog`, `findActiveRequestByClientTelegram`,
  `findRequestByThread`, `setTelegramThread`, `recordRequestConversation`,
  `telegram_thread_id` y los envios al cliente de Telegram.

Decisiones a confirmar:

- La solicitud web la crea el jefe desde el pedido del chat; el turno de la IA
  no la crea solo (en Telegram si). Evita un ciclo de modulos y deja al jefe
  decidir; si se quiere automatica, hace falta un evento entre modulos.
- Crear la solicitud toma la conversacion para quien la crea.
- Un jefe no puede abrir un grupo para un cliente que ya tiene uno con otro
  jefe (409); un admin si, y se queda con el jefe que ya lo organizaba.
- Que el pin del chat no se aplique solo a la solicitud: lo aplica el jefe.
- Texto del push de inicio y destino `/empleada/servicio` para el grupal.

## Fase 5, F-carril A: choferes y modo_bot (frontend)

- Eliminados `components/admin/ToggleModoBot.tsx` y `lib/actions/modo-bot.ts`, y
  el bloque "Modo de operacion" de `app/admin/drivers/[id]` y
  `app/admin/employees/[id]`. `modoBot` ya no aparece en `catalogo-cs`.
- `lib/ubicacion-fresca.ts` (con spec): umbral de 15 min, `ubicacionEstaVieja`
  (manda la bandera del backend; sin ella calcula, y sin marca cuenta como
  vieja) y `antiguedadDeUbicacion`.
- `components/drivers/ubicacion-badge.tsx`: insignia en dorado oscuro, usada por
  `driver-card.tsx` y `ChoferesDashboard.tsx`. Se corrigio el enlace roto de la
  tarjeta a `/admin/drivers/${id}`. `getChoferesAction` mapea
  `ubicacionVieja` y `ultimaUbicacionAt`; el detalle del chofer muestra la
  antiguedad.
- `LiveMap`: el evento `DRIVER_LOCATION_UPDATE` fija la marca a "ahora" y
  `ubicacionVieja = false`; el popup muestra la antiguedad, el marcador se
  atenua si esta vieja y un intervalo de 60 s recalcula.
- `app/jefe/mapa`: el jefe ve a todos los choferes (decision tomada).
- Pendiente: la insignia no tiene prueba de componente (solo logica pura).

### Fase 5, F-carril D (portal del chofer, pasos D1-D2)

Hecho:

- `lib/actions/driver-portal.ts`: `reportarEmpleadaDelViaje({ viajeId,
  categoria, descripcion })` sobre `POST /driver-portal/employee-reports`, solo
  con sesion (cookie y CSRF por `portalHeaders()`, sin token).
- `components/ui/ReportarConducta.tsx`: props opcionales y retrocompatibles
  `etiqueta`, `minimoDescripcion` (15 por defecto) y `revisor` (texto
  "un jefe" por defecto) para reutilizar el formulario sin duplicarlo.
- `components/chofer/DriverPortalView.tsx`, pestana "viajes": dos botones por
  viaje, "Reportar conducta" (lo revisa un jefe, `conduct_reports`) y, solo con
  sesion, "Reportar a administracion" (`employee_reports`), con una linea que
  los distingue. El segundo usa minimo 3 caracteres, el del backend. Enlace a
  `/chofer/reglamento` en la barra, solo con sesion.

Pendiente: D3 (retos); la pagina `/chofer/reglamento` debe existir en otro paso.

### Fase 5, F-carril F

Frontend de la evaluacion publica de candidatas (cierra el pendiente de
frontend de B-candidatas).

- `catalogo-cs/lib/candidata.ts`: `TOKEN_CANDIDATA`, `enlaceDeEvaluacion` y los
  tipos de la respuesta publica (locales, porque `lib/types.ts` es de otro
  carril). Spec en `lib/candidata.spec.ts`.
- `lib/actions/candidata-publica.ts`: `leerEvaluacion` y `responderEvaluacion`
  con `authenticated: false`; 404 devuelve `null`, 409 `{ conflicto: true }` y la
  UI vuelve a leer la pregunta pendiente.
- `app/candidata/[token]/page.tsx` y `components/candidata/EvaluacionCandidata.tsx`:
  pagina sin sesion (token invalido -> `notFound()`, `robots: { index: false }`,
  `referrer: no-referrer`), opciones como botones o textarea de 2 a 4000. No se
  toco `middleware.ts`: `/candidata/*` no esta en el matcher, asi que es publica.
- Admin: `CandidatasClient` genera el enlace web con
  `window.location.origin`; `CandidateDetailClient` pierde el texto de
  vinculacion con Telegram; `getCandidateScreeningTelegramUrl` se elimino de
  `lib/telegram-links.ts`.

Pendiente: `CandidateDetailClient` aun pasa `telegramChatId` al registrar (queda
vacio); sin prueba de componente de `EvaluacionCandidata`.


### Fase 5, F-carril C (portal de la empleada, pasos C1-C3)

- C1: `AvisoFotosSemanales` (`components/empleada/FotosSemanales.tsx`) trata la
  semana de gracia: texto "Esta semana es de gracia..." sin mencionar el
  importe de la multa; si los avisos se agotaron, ambar con "Esta semana no se
  aplico multa".
- C2: `getChoferesPorCalificar` y `calificarChofer` en
  `lib/actions/employee-portal.ts` (sin token, solo cookie). Nuevo
  `components/ui/CalificarPendientes.tsx` generico; `CalificarCliente` pasa a
  usarlo y `components/empleada/CalificarChofer.tsx` se monta en
  `EmployeePortalView` solo con sesion propia (`workShift` no nulo).
  `CalificarEmpleada.tsx` no se toco.
- C3: enlace "Reglamento" a `/empleada/reglamento` en la barra del portal, solo
  con sesion.
- Pendiente: C4 (retos). Sin pruebas de componente (no hay testing-library
  instalado); la pagina `/empleada/reglamento` debe existir en otro carril.

### Fase 5, F-carril R (retos del personal)

Backend: `GET /challenges/mine` (`ChallengesController`, declarado antes de
`:id`, con `@Roles('empleada','chofer')` a nivel de metodo) y
`ChallengesService.misRetos`. Resuelve `empleadas.id` o `choferes.id` por
`usuario_id` y devuelve los retos `active` y los `finished` de los ultimos 30
dias donde la persona participa: `{id, title, metric, status, startsAt, endsAt,
participantes, miPosicion, miValor, gane, top}`. Decision: la participante ve su
posicion y el top 3 con nombre (`top: [{posicion, nombre, valor, esMio}]`), no
los nombres de todas. El `url` de los push de retos es ahora
`/empleada/portal?seccion=retos` y `/chofer/portal?seccion=retos`.

Frontend: `lib/retos-del-personal.ts` (tipos y etiquetas),
`lib/actions/retos-del-personal.ts` (`obtenerMisRetos`, devuelve `[]` ante
fallo) y `components/ui/MisRetos.tsx` (generico, recibe `retos`, estado vacio
"No tienes retos activos").

Pendiente: integrar `MisRetos` en los portales de empleada y chofer con la
seccion `?seccion=retos` (otro paso). No se probo contra Postgres real.

### Fase 5, F-carril B

Valoracion del servicio en el chat del cliente (frontend de B-calificaciones-cliente).

- `lib/valoracion-del-servicio.ts` (+ spec): tipos `ServicioPorValorar` y
  `CalificacionDelCliente`, `MOTIVOS`, `categoriasDisponibles` (todas menos las
  ya reportadas, porque el indice unico del backend rechaza repetir) y
  `pideMotivo` (3 estrellas o menos).
- `lib/actions/valoracion-del-servicio.ts`: `calificarServicioAction`,
  `reportarServicioAction` y `volverAContratarAction`, con la misma traduccion
  de errores que `errorDeChat` (copiada: es privada en `conversaciones.ts`).
- `components/cliente/ValorarServicio.tsx`: una tarjeta por servicio con
  estrellas por modelo (en grupal, una fila por participante con `empleadaId`),
  motivo en chips con 3 estrellas o menos, comentario opcional, reportar un
  problema con select filtrado y "Volver a contratar a {nombre}".
- `VistaChat.tsx`: la tarjeta va junto a `SubirComprobante`, tambien con el chat
  cerrado; se relee lo pendiente en `message_created` y
  `conversation_status_changed` con un contador `recarga`.

Pendiente:

- En un grupal, "Volver a contratar" nombra a la modelo de este chat, pero el
  backend reabre con la principal del servicio; pueden diferir.
- Sin pruebas de componente (no hay testing-library); no se probo en navegador
  ni contra el backend real.
- Lista de choferes por calificar (portal de la modelo) y formulario de reporte
  del chofer siguen sin frontend.

### Fase 5, F-carril G (organizador grupal en el chat web)

- `lib/actions/jefe-panel.ts`: `getGroupChatRequests`,
  `createGroupRequestFromConversation` y `useGroupChatLocation` (esta ultima se
  importa con alias `tomarUbicacionDelChat` para no chocar con la regla de hooks).
- `JefeOperationsSectionPage.tsx` pide los pedidos con `optionalSource` y los
  pasa por `TeamOperations` (prop opcional `initialGroupChatRequests`) hasta
  `GroupServiceOrganizer`.
- `GroupServiceOrganizer.tsx`: bloque "Pedidos del chat" con "Armar grupo"
  (crea la solicitud, la quita del bloque, recarga y la selecciona). Si la
  solicitud tiene `conversationId`: encabezado "Acciones hacia el chat", sin
  "Enviar catalogo" y con "Usar ubicacion del chat" (el 409 se muestra tal cual).
- Backend: `GroupServicesService.findAll` carga `client.usuario` y devuelve
  `clientNombre` (sin exponer la entidad usuario); el frontend lo usa como
  respaldo de `nombreTelegram`. Spec en `group-services.chat-web.spec.ts`.

Pendiente: `clientNombre` no esta en `GroupServiceRequest` (types.ts no se toco),
se lee con una interseccion local; sin prueba de componente ni de navegador.

### Fase 5, F-retos en portales (C4 y D3)

- Pestana "Retos" en `EmployeePortalView.tsx` y `DriverPortalView.tsx`: pinta
  `components/ui/MisRetos.tsx` con la prop `retos`.
- `app/empleada/portal/page.tsx` y `app/chofer/portal/page.tsx` piden
  `obtenerMisRetos()` en paralelo con `getMyWorkShift()`, envuelto en
  `optionalSource`, y solo con sesion: `/challenges/mine` exige cookie y no sirve
  con `?token=` (sin sesion la lista llega vacia y se ve el estado vacio).
- La seccion `retos` se acepta en `?seccion=` de ambos portales; la del chofer
  ahora lee `?seccion=` (antes siempre abria en resumen), que es a donde apunta
  el push de retos.

Pendiente: sin prueba de componente ni de navegador; `tsc` y eslint limpios en
los archivos tocados.

### Fase 5, F-carril E (frontend del reglamento)

- `lib/reglamento.ts` (tipos copiados del backend, `estadoVisible`: aprobado,
  reprobado = `pending` con intentos, en curso, sin empezar) con spec;
  `lib/actions/reglamento.ts` (`getMiReglamento`, `empezarCuestionario`,
  `responderPregunta`).
- `components/reglamento/`: `VistaReglamento` (servidor; contenido como texto con
  `whitespace-pre-line`, nunca HTML), `Cuestionario` (cliente; una pregunta por
  pantalla, resultado con puntaje y mejor puntaje, "Intentar de nuevo", aviso de
  que no bloquea el trabajo) y `PaginaDeReglamento` (marco comun con la lectura
  envuelta en `optionalSource`).
- Rutas `/empleada/reglamento`, `/chofer/reglamento` (sesion propia, rol distinto
  va a `inicioParaRol`) y `/jefe/reglamento` (el admin ve "El administrador no
  tiene reglamento propio" sin llamar al backend, que le responde 403). Enlace
  desde `/jefe/ajustes`, no desde la barra. Las dos primeras entran al
  `matcher` del middleware para renovar el acceso, con caso en `middleware.spec.ts`.
- Backend: `DESTINO_POR_ROL` de `reglamento-web.service.ts` apunta a las tres
  rutas nuevas (el recordatorio ya no cae en el inicio).
- Pendiente: sin prueba de componentes ni navegador real (la suite del frontend
  no tiene testing-library instalada); `/jefe/reglamento` depende del middleware
  de `/jefe/:path*`, que ya exige jefe o admin.

## Fase 5, E3-1d

- Backend: `customer-booking-session.entity.ts` se movio con `git mv` de
  `telegram-conversations/entities/` a `booking/entities/`, donde vive el dueno
  de la sesion de reserva. Se reescribieron los 11 imports (booking,
  conversations, telegram-conversations y `telegram.module.ts`).
- Sin migracion: `data-source` carga `dist/**/*.entity.js` y ninguna migracion
  importa la entidad.
- Pendiente: nada propio de este paso.

### Fase 5, E3-1a (portales del backend a sesion web)

- `EmployeePortalController`, `EmployeePostsController` (`@Roles('empleada')`) y
  `DriverPortalController` (`@Roles('chofer')`) pasan de `PortalAuthGuard` a
  `@UseGuards(JwtAuthGuard, RolesGuard)`; `@PortalUser()` se sustituye por
  `@GetUser('id')`. `JwtAuthGuard` ya aplica CSRF.
- `GET /realtime/sse/chofer` usa `JwtAuthGuard` y responde 403 si el rol no es
  `chofer`, como los demas canales; `ApiSseTokenDocs` ya no declara `?token`.
- Eliminado `auth/decorators/portal-user.decorator.ts`. Comentarios de
  `posts.module.ts` y `portal-service-feedback.controller.ts` actualizados.
- Specs: `employee-posts.controller.spec` (guards de clase y rol),
  `employee-posts.media-http.spec` (override de `JwtAuthGuard` con
  `request.user`), `realtime.controller.spec` (chofer con user y 403 a rol ajeno).
- Pendiente (paso 2): borrar `PortalAuthGuard`, su spec y la parte de
  `auth.module`/`auth.controller`/`auth.service` que solo servia al portal.

### Fase 5, E3-1c: handlers de Telegram sin pases ni Mini App

- `telegram-portal-buttons.ts`: nueva `enlaceDelPanel(webUrl, ruta)` (pura) y
  `botonesDePortal` ofrece solo `Markup.button.url`; se elimina el boton webApp.
- `telegram-auth.update.ts`, `telegram-driver.update.ts` y
  `telegram-booking.update.ts` ya no inyectan `PanelAccessService`: mandan un
  enlace normal a `WEB_URL` + ruta (sin credencial) con el texto "Entra con tu
  correo y contrasena". Auth y driver inyectan `ConfigService`; se borra el
  calculo de minutos y el texto "sirve una sola vez". `/panel` sin destino cae
  en `/admin` o `/jefe` segun el rol.
- Specs: `telegram-portal-buttons.spec.ts` reescrito y `telegram-auth.update.spec.ts`
  sin `panelAccessService`.
- Pendiente (paso 2): borrar `PanelAccessService` y sus piezas; quitarlo de
  `telegram.module.ts` si aplicara.

### Fase 5, E3-1b (frontend: portales solo con sesion web)

- `middleware.ts`: fuera `canjearTokenDePortal` y el canje de `?token=`. La rama
  de `/empleada|chofer/portal` y `/servicio` solo renueva la sesion; se actualizo
  el comentario del matcher. `middleware.spec.ts` gana un bloque de portales (un
  `?token=` sin cookie no llama al backend y deja pasar; con el acceso caducado
  renueva con el refresh).
- `lib/actions/employee-portal.ts` y `driver-portal.ts`: ninguna funcion recibe
  `token`; `portalHeaders` ya no manda `Authorization` y `portalUrl` no agrega
  `?token=`.
- Paginas `empleada/portal`, `empleada/servicio`, `chofer/portal`,
  `chofer/servicio`: no leen `searchParams.token`; sin sesion van a `/ingresar`
  y con otro rol a `inicioParaRol(rol)`. La jornada y los retos se piden siempre,
  en paralelo con los datos del portal.
- Componentes de `components/empleada`, `components/chofer` y los cuatro de
  `components/ui` sin la prop `token`. `EmployeePortalView` y `DriverPortalView`
  sin el `useEffect` de `Telegram.WebApp`; los enlaces, `CompartirUbicacion`,
  `CalificarChofer`, `SolicitarServicio` y el reporte a administracion ya no
  dependen de `workShift`. `workShift` solo condiciona el interruptor de jornada,
  que necesita el valor inicial (llega `null` si la lectura fallo).
- Verificado: `tsc --noEmit` sin errores fuera de specs con testing-library, e2e
  y playwright; `jest middleware` 68 pruebas; eslint sin errores en los archivos
  tocados; el `rg` de control da 0.
- Pendiente: quedan menciones de Telegram en comentarios y textos de varios
  componentes (p. ej. `AccionesDelViaje`, `ServicioAhora`, `AgregarExtra`,
  `CompartirUbicacion`) que son de la limpieza de vinculacion; `app/acceso` y
  `app/ingresar` son del paso 3. Sin prueba de navegador.

### Fase 5, E3-1e (avisos y vinculacion de Telegram del personal)

- Backend: `discipline.service` sin `avisarPorChat` ni `TelegramService` (el push
  de `avisar()` ya cubria calificacion baja y reporte; el aviso de reporte pasa a
  `requireInteraction` por no ser silenciable). `driver-shifts.service`: asignar
  ya no manda chat; retirar manda push `turno-retirado-<turno>` a `/chofer/portal`
  con `dedupeKey` por asignacion y sin datos del turno en el texto.
  `team-channel.service`: fuera los dos envios por Telegram (jefe y modelo).
  `work-shift-status.service`: el aviso al jefe (principal y secundario, sin
  duplicar) es push a `/jefe/equipo`, sin nombre de la modelo ni motivo en el
  texto, con `dedupeKey` por cambio; se pierde el boton "Preguntar la razon" del
  aviso. `users.service`/`users.controller`: fuera `generateTelegramOtp`,
  `unlinkTelegram` y sus dos rutas. `TelegramModule` salio de los modulos
  discipline, driver-shifts, team-channel y users (este ultimo importa
  `NotificationsModule`); sin `forwardRef` sobrante.
- Frontend: borrados `estado-de-telegram.tsx` y `telegram-otp-button.tsx` y
  `generateTelegramOtpAction`; fuera su uso en `JefesDashboard`,
  `ChoferesDashboard` (con su columna), `ModelosDashboard` (no estaba en el
  encargo pero tambien lo importaba) y `expediente-modelo`; fuera el aviso
  `sinTelegram` de `asuntos-pendientes.ts` y la marca " · Sin Telegram" de
  `TeamOperations.tsx`.
- Specs ajustados: team-channel, work-shift-status, driver-shifts.candidates,
  version-del-reportado.
- Metrica: el `rg` da 8 archivos, todos del grupo A (app.module,
  services.module/service, service-schedule.scheduler, drivers.module,
  driver-trips.service, group-services.module/service).
- Pendiente: `asuntos-pendientes.ts` conserva los parametros `empleadas` y
  `choferes` sin uso (quitarlos toca a sus llamadores); los campos
  `telegramChatId` de los tipos del frontend y las columnas se quedan hasta la
  Fase 6.

## Fase 5, E3-3

- Frontend: borrado `app/acceso/[token]/route.ts` (canje de pases); en `app/ingresar/page.tsx` fuera `AVISO_DEL_PASE`, el parametro `acceso` y su aviso; comentario de `lib/roles.ts` ya no menciona el pase de Telegram.
- Verificado: tsc sin errores, jest middleware y roles (79 pruebas), eslint limpio y `rg "/acceso/|panel-access|AVISO_DEL_PASE"` sin coincidencias en catalogo-cs.

### Fase 5, E3-2 (cierre de auth, backend)

- Borrados `PanelAccessService`, `PortalAuthGuard`, la entidad
  `PanelAccessToken`, los DTO `panel-access` y `portal-session` y los specs
  `panel-access.service`, `portal-token` y `portal-auth-csrf`. Fuera las rutas
  `POST /auth/panel-access` y `POST /auth/portal-session`, y de `AuthService`
  `issueSessionFromPortalToken` y `verifyPortalToken` (`issueSessionFor` se
  queda: lo usa el login).
- `AuthModule` sin esos providers, exports ni `PanelAccessToken` en `forFeature`.
  `AuthCleanupScheduler` solo purga `auth_sessions` bajo
  `ADVISORY_LOCKS.authCleanup`; spec ajustado, y `debe-cambiar-password.spec`
  pierde el argumento sobrante del constructor del controller.
- `CLAUDE.md`: fuera `PortalAuthGuard`, `PanelAccessService` y la ruta
  `/acceso/[token]`; los portales se describen con sesion web.
- Sin migracion: la tabla `panel_access_tokens` queda huerfana hasta la base
  unica de la Fase 6 (decision P5). `PANEL_BASE_URL` no estaba en el esquema
  Joi ni en plantillas de entorno; solo la leia el servicio borrado (con
  respaldo en `WEB_URL`/`FRONTEND_URL`), asi que no sobra nada en config.
- Verificacion: tsc sin errores, jest completo 217 suites / 2221 tests verdes,
  el `rg` de simbolos sin coincidencias, eslint sin errores (7 warnings
  previos de `any` en el scheduler).

### Fase 5, E3-4 (e2e del servicio sin Telegram)

- Nuevo `backend/test/servicio-sin-telegram.e2e-spec.ts`, con el mismo arranque
  que `app.e2e-spec.ts` pero sin sustituir el bot: se espia
  `bot.telegram.callApi` (instancia de `getBotToken()`). Datos: jefe, empleada y
  chofer con `telegram_chat_id` nulo y un cliente web (`clientes.usuario_id`,
  sin chat). Recorrido por HTTP con cookie firmada y `x-csrf-token`: jefe
  `aceptar`, empleada `accept`, jefe `internal-transport`, chofer
  `accept/arrived/picked-up/finished` de ida, empleada `start` y `finish`,
  `internal-transport` de regreso y el viaje de regreso del chofer hasta
  `finalizado`; asevera `callApi` 0 veces. Cierre de accesos: `?token=<jwt>`
  sin cookie da 401, `POST /auth/portal-session` y `/auth/panel-access` dan 404
  y una sesion de jefe en `/employee-portal/me` da 403.
- Nuevo `backend/test/LISTA-MANUAL-SIN-TELEGRAM.md` con la lista de navegador.
- Verificado: compila (`tsc` con un tsconfig temporal que incluye el spec),
  prettier aplicado y eslint sin errores (7 warnings de tipos `any` de
  supertest, como en el e2e existente).
- PENDIENTE: el e2e NO se ejecuto, porque esta maquina no tiene Docker. Correr
  con Docker `corepack pnpm --filter backend run test:e2e` y ajustar si algun
  estado intermedio asumido (p. ej. `empleada_en_camino`, `empleada_de_regreso`)
  o algun codigo HTTP difiere. La lista manual tampoco se ha recorrido.

### Fase 6, spec de prompt web

- Nuevo `backend/src/ai/prompts/prompt-web-snapshot.spec.ts` con su snapshot
  versionado en `backend/src/ai/prompts/__snapshots__/`. Fija, con
  `fechaHoraActual` fija y `Math.random` simulado, el prompt de sistema del
  canal `web` en 19 variantes (sin datos, ficha completa, duracion/pago/
  ubicacion pactados, indefinida, comprobante, servicio aceptado, trio
  confirmado y en consulta, los tres `faltaPorCerrar`, fuera de cobertura,
  cliente inseguro o en fuga, aperturas y extras cotizados, sin fotos
  exclusivas, politicas de besos, speech de parejas), ademas de
  `REGLAS_PERMANENTES_WEB` y `PALABRAS_VETADAS_WEB`.
- Tambien fija las salidas de los filtros web: desvios `IN_CHARACTER_DEFLECTIONS_WEB`,
  `pickDeflection`, `detectSonda` (en web la pregunta de identidad pasa al
  modelo), `limitarEmojis`/`quitarEmojis` (todo emoji fuera, sin cadencia),
  `looksLikeAssistantRegister` con `permitirIdentidad`, `vestirRespuestaIa`
  (enlaces, telefonos, arrobas, mostrador, tono, sustitucion) y
  `palabrasVetadasEn`.
- Uso: al retirar Telegram de la IA, `jest prompt-web-snapshot --ci` debe seguir
  verde sin tocar el `.snap`; si falla, el texto web cambio.

### Fase 6, 0.3: cuenta final del servicio abierto en el chat web

- `ServicesService.requestOpenEndedFinalPayment` (`backend/src/services/services.service.ts`)
  ya no corta si el cliente no tiene `telegramChatId`: sale si no hay ni
  Telegram ni cuenta web. Arma la cuenta una sola vez (total con
  `Intl.NumberFormat(APP_LOCALE, MXN)`, horas y tiempo real) y la manda por cada
  canal que el cliente tenga: Telegram como antes (con `recordAgencyMessage`) y
  el chat web con `avisarClienteWeb`, que ya pasa por `textoWebSeguro` (sin
  emojis, sin Markdown, sin `PALABRAS_VETADAS_WEB`).
- El caller (`finalizar`) pasa el servicio releido (con el total del trigger)
  mezclado con `cliente` y `empleada` del original; el relectura no los traia y
  sin `cliente.usuarioId` el aviso web no se habria enviado.
- Transferencia: se marca `cobroFinalPendiente` siempre (antes solo corria con
  el envio a Telegram en el mismo bloque); esa marca es la que hace que
  `servicioEsperaComprobante`/`admiteComprobante` dejen subir el comprobante en
  el chat web, sin tocar `conversation-receipts.service.ts`. Las cuentas son las
  de `bankTransferDetails()`. Si una cuenta trae una palabra vetada, el texto web
  cae a un respaldo sin cuentas ("te paso los datos").
- Pruebas: bloque nuevo en `services.avisos-chat-web.spec.ts` (7 casos: total y
  cuentas en web, marca de cobro pendiente sin Telegram, efectivo, Telegram sin
  web, fallo de Telegram, palabra vetada, sin canal).
- Pendiente: la parte de Telegram sigue intacta y se borra despues. El
  `montoEsperado` del comprobante de un servicio abierto sale del borrador de la
  reserva (puede ser `null` si no tiene duracion pactada); no se valida contra
  `totalFinal`. Es una decision de producto si el chat web debe validar contra
  la cuenta final.

## Fase 6, D1-K configuracion y docs

- Retirada la variable `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` de `catalogo-cs/Dockerfile`, `docker-compose.yml`, `.env.example` y `catalogo-cs/.env.example`.
- `backend/.env.example`: eliminado el bloque Telegram (`TELEGRAM_BOT_TOKEN`, `ADMIN_SPY_CHAT_ID`, `TELEGRAM_WEBHOOK_BASE_URL`, `APP_INSTANCE_COUNT`, `TELEGRAM_PROVIDER_TOKEN`).
- `deploy/nginx/colombia-sexys.conf.template`: eliminado el bloque comentado del webhook de Telegram.
- Docs actualizadas: `CLAUDE.md` (sin seccion Telegram, `/jefe` como bandeja de chats web), `README.md`, `catalogo-cs/ARCHITECTURE.md`, `backend/Docs.md`, `docs/QA_LOCAL_OPERATIONS.md`, `docs/RELEASE_READINESS_OPERATIONS.md`, y reglas de `backend/.agents/rules/` (se quitaron las secciones 11 a 18 de backend-rules y la de IDs de chat de heavydb-rules).
- Pendiente: `backend/.env` (no versionado) contiene un `TELEGRAM_BOT_TOKEN` real y un `TELEGRAM_PROVIDER_TOKEN`; deben revocarse y retirarse a mano. Si el backend aun valida `APP_INSTANCE_COUNT` con Joi, quitar esa validacion en el carril de codigo.

## Fase 6, D1-E entidades y recibos

- `services/entities/service.entity.ts`: fuera `telegramResumenDefinitivoId`,
  `telegramClienteMensajeId`, `telegramEmpleadaMensajeId`, `clienteTelegramId`,
  `telegramThreadId` y la relacion `conversacionesTelegrams` (con su import).
- `trips/entities/trip.entity.ts`: fuera `telegramUberFileId`,
  `telegramEmpleadaMsgChoferCaminoId`, `telegramEmpleadaMsgChoferLlegadoId` y
  `telegramChoferMsgOfertaId`.
- `services/entities/payment-receipt-validation.entity.ts`: fuera `chatId` y
  `telegramFileId`; `clienteTelegram` pasa a `clienteNombre` conservando la
  columna `cliente_telegram` (temporal: la migracion D2 la renombra y borra
  `chat_id`, `telegram_file_id` y las columnas de las otras entidades).
- `booking/booking-receipts.ts` (`NuevaValidacion` sin `chatId`/`telegramFileId`),
  `booking/aceptacion-de-borrador.ts` (fuera la opcion `clienteTelegramId`),
  `conversations/staff-conversations.service.ts` (deja de leer el chat de
  Telegram del cliente; `clientesRepository` queda sin uso en ese servicio) y
  los specs correspondientes.
- Pendiente: errores de uso en `services/*.ts`, `drivers`, `group-services` y
  `god-eye.service.ts` (`telegram_uber_file_id`) son de otros carriles. Los
  comentarios y el tipo `CanalDeReserva = 'telegram' | 'web'` de `booking/`
  son del carril F (IA/canal).
- Verificacion: tsc y jest no corren completos mientras
  `clients/entities/client.entity.ts:80` (otro carril) tenga un caracter
  invalido; de mis archivos no hay errores propios.

### Fase 6, D1-B drivers

- `backend/src/drivers/` ya no referencia Telegram, `modoBot` ni `modo_bot`
  (comentarios incluidos; `rg -i "telegram|modoBot|modo_bot"` sin coincidencias).
- `drivers.module.ts`: fuera `TelegramModule`. `driver-trips.service.ts`: fuera
  `TelegramService` y los envios al cliente por Telegram; la llegada y el cierre
  del regreso salen solo por `avisarAlChatWeb`. No lee ni escribe columnas
  `telegram_*` de viaje.
- `drivers.service.ts` y `dto/create-driver.dto.ts`: fuera `telegramChatId`
  (alta, edicion y el select de choferes cercanos) y `modoBot`.
  `entities/driver.entity.ts`: fuera `modoBot`.
- Specs: reescritos `driver-trips.service.spec.ts` y
  `driver-trips.avisos-chat-web.spec.ts` (el caso "cliente Telegram" se cambio
  por "cliente sin cuenta web"); `diagnostico-de-reparto.spec.ts` pierde el caso
  que verificaba la ausencia de Telegram.
- Pendiente: la columna `modo_bot` de `choferes` requiere una migracion de
  `DROP COLUMN IF EXISTS` (no creada aqui). Las suites de `drivers` que importan
  `ServicesService` no corren hasta que el carril de services termine.

## Fase 6, D1-C group-services

- `group-services.module.ts`: fuera `TelegramModule`.
- `group-services.service.ts`: fuera `@InjectBot`, los envios a Telegram, las lecturas de `ConversacionesTelegram`, `clienteTelegramId` y `notifyPendingTransferTelegram`. Borrados los metodos sin llamadas: `createFromDetectedIntent`, `setLocationFromClient`, `confirmClientCatalog`, `toggleCatalogSelection`, `findActiveRequestByClientTelegram`, `findRequestByThread`, `setTelegramThread`, `recordRequestConversation`, `participantAccess`, `finishByResponsible` y los auxiliares `compactUuid`/`expandUuid`. Se conserva `finishByResponsibleUser` (lo usa el portal de la empleada).
- Todo grupo nace del chat web: `requestMessages`, `sendRequestMessage` y `requestClientLocation` responden 409 si la solicitud no tiene conversacion; `openCatalog` responde siempre 409 (el jefe elige las modelos desde el panel).
- `entities/group-service-request.entity.ts`: fuera `telegramThreadId` (la columna `telegram_thread_id` queda para la migracion D2).
- `grupo-en-chat-web.service.ts`: comentarios sin Telegram. El SQL crudo conserva `cl.nombre_telegram` hasta la migracion D2 (la columna aun existe); el alias de salida sigue siendo `client_nombre`.
- Pruebas: `group-services.chat-web.spec.ts` sin bot; casos nuevos de 409 sin conversacion.
- Pendiente: `bookingSessionId` se conserva (lo usa el chat web). Los 3 suites que importan `services.service.ts` no cargan hasta que el carril de services quite su import de `telegram-conversations`; tsc no reporta errores en `src/group-services/`. Tambien hay un error de sintaxis en `clients/entities/client.entity.ts:80` (otro carril) que rompia la carga antes.

## Fase 6, D1-D personas y clientes

- `users`: `Usuarios` pierde `telegramChatId` (y su indice unico `usuarios_telegram_chat_id_key`), `grupoTelegramId`, `telegramVerificationCode` y `telegramVerificationExpiresAt`; `create-user.dto.ts` pierde `telegramChatId`.
- `employees`: `Empleadas` pierde `modoBot`; `create-employee.dto.ts` pierde `telegramChatId` y `modoBot`; `employees.service.ts` ya no guarda el chat al crear.
- `clients`: `Clientes` pierde `telegramChatId`, `adminTopicId`, `conversacionesTelegrams` y el indice `clientes_telegram_chat_id_key`. La propiedad `nombreTelegram` ahora es `nombre` sobre la columna `nombre_telegram` (temporal hasta D2). `CreateClientDto` solo lleva `nombre`; el buscador filtra por nombre; la ficha (`client-dossier`) expone `nombre` y ya no `telegramChatId`.
- `client-accounts`: al registrarse, `clientes.nombre` se rellena desde `usuarios.nombre`.
- `discipline`: fuera `createClientRating` (queda `createClientRatingIdempotent`); su spec se conserva, renombrado el `describe`. Los SQL siguen con `c.nombre_telegram` y alias `clienteNombre`.
- `conversations/staff-conversations.service.ts`: sin cambios mios (otro carril ya habia quitado el uso de `telegramChatId`); el SQL conserva `cl.nombre_telegram` con alias `client_nombre`.
- `locations`: fuera `registrarPorTelegram` y `sujetoPorTelegram`, con sus casos en el spec.
- `employee-reports`: fuera `createFromClient`, `createFromDriver`, `CreateTelegramReportDto`, `report-callback.ts` y `report-callback.spec.ts` (el callback solo servia a los botones del bot).
- `candidate-screening`: fuera `bindTelegram`, `getScreeningByToken` y la columna `telegramChatId` de la entidad.
- `employee-onboarding`: fuera `findPendingDeliveries`, `findDueReminders`, `markWelcomeSent/RegulationSent/ReminderSent` y las columnas `welcomeSentAt`, `regulationSentAt`, `reminderSentAt` (se conservan `web_reminder_count` y `last_web_reminder_at`).
- Migracion D2 pendiente (`IF EXISTS`): `DROP COLUMN` en `usuarios` (`telegram_chat_id`, `grupo_telegram_id`, `telegram_verification_code`, `telegram_verification_expires_at`), `empleadas.modo_bot`, `clientes` (`telegram_chat_id`, `admin_topic_id`), `candidate_screenings.telegram_chat_id`, `employee_onboarding` (`welcome_sent_at`, `regulation_sent_at`, `reminder_sent_at`), con sus indices unicos; y renombrar `clientes.nombre_telegram` a `nombre` (luego actualizar el `name` de la columna y los SQL crudos de discipline, conversations, group-services y services).
- Pendiente: `employee-onboarding.controller.ts` (fuera de mi lista) conserva los endpoints `requeueDelivery`/`requeueUserDelivery`, que ahora solo limpian `lastDeliveryError`; conviene retirarlos. El resto de carriles aun usa `nombreTelegram`/`telegramChatId` de `Clientes` en `services`, `drivers` y `group-services` (specs y `service-history.service.ts`).

### Fase 6, D1-J: frontend admin y catalogo

- Borrados: `app/admin/chat-monitor`, `app/admin/bitacora-chat`,
  `components/erp/chat-monitor-*`, `components/admin/dev/ConversationLogViewer.tsx`,
  `lib/actions/telegram-conversations.ts`, `lib/actions/dev-chat-log.ts`,
  `lib/telegram-links.ts`, `components/layout/telegram-float.tsx`. Los paneles de
  admin sobre Telegram no tienen sustituto (decision del dueno).
- God Eye: fuera pausar/reanudar IA y el interceptor de chat
  (`lib/actions/god-eye.ts`, `GodEyeDashboard`); la fila de servicios queda a
  ancho completo. Detalle de servicio: fuera la pestana de chat y sus acciones
  (`lib/data/services.ts`, `service-detail-dialog.tsx`).
- Catalogo publico: `modelos-mapper`, `types/index.ts`, `ModelProfile`,
  `ModelModal`, `FichaModelo` sin `contactLink` ni `telegramChatId`; el perfil
  solo ofrece el chat web. `Hero` ofrece "Pidelo en el chat con la modelo", que
  lleva al catalogo (el chat detecta `servicio_grupal`). `contactLabel` se
  conserva porque el backend aun lo guarda.
- Tipos: `lib/types.ts` sin `telegramChatId`, `telegramFileId`,
  `telegramUberFileId`, `telegramThreadId`, `telegramId`, `clienteTelegramId`;
  `nombreTelegram` pasa a `nombre` y `clienteTelegram` a `clienteNombre` en
  todos los consumidores. `ClienteResumen` y `ClientDossier` traen `telefono`
  opcional; el listado y la ficha de clientes muestran telefono en lugar del ID
  de Telegram (confirmar que la API lo devuelva). El formulario de servicio
  manual manda solo `clienteId`.
- Actions: `registro.ts`, `jefes.ts`, `choferes.ts` y `CandidateDetailClient` ya
  no mandan ni leen `telegramChatId`. `asuntosPendientes` pierde los parametros
  `empleadas` y `choferes` (ya no se usaban).
- Textos y comentarios sin Telegram en `components/empleada`, `chofer`, `ui`,
  `erp`, `lib` y `app/admin`. E2E: fuera el caso de la foto de la bandeja del
  jefe y sus fixtures en `e2e/`.
- Verificacion: `tsc --noEmit` solo falla en `.next/types` (rutas borradas, se
  regenera al compilar), specs con testing-library, e2e y `app/jefe|components/jefe`
  (carril I: `getServiceMessages`/`sendServiceMessage` y la pestana `chats`).
  eslint sin errores; jest `chats-del-equipo` 26 pruebas verdes.
- Pendiente en carril I: `TeamOperations.tsx` aun usa `nombreTelegram` del tipo
  `Client` (ahora `nombre`) y los respaldos de `GroupServiceOrganizer`.

### Fase 6, D1-F IA (canal unico web)

- `ai/prompts/prompts.ts`: `CanalChat` queda en `'web'`; se borran la cabecera,
  la regla de emojis y las ramas de Telegram, y `REGLAS_PERMANENTES` (solo queda
  `REGLAS_PERMANENTES_WEB`). El texto web no cambia. `canal` sigue siendo un
  campo opcional de `EmpleadaPromptParams` porque el snapshot lo pasa.
- `ai/ai-guardrails.ts`: fuera `detectBotProbe`, `detectIdentityQuestion`, el
  catalogo `IN_CHARACTER_DEFLECTIONS` con emojis y la cadencia
  (`MENSAJES_ENTRE_EMOJIS`). `detectSonda`, `pickDeflection` y `limitarEmojis`
  conservan un parametro de canal ignorado solo para no romper
  `prompt-web-snapshot.spec.ts`. `looksLikeAssistantRegister` sigue estricto por
  defecto y el chat web pasa `permitirIdentidad`.
- `booking/`: `CanalDeReserva` queda en `'web'`; `vestirRespuestaIa` siempre
  aplica el comportamiento web; `booking.service.ts` ya no pasa `'web'` a
  `detectSonda`/`pickDeflection`; comentarios de Telegram retirados en
  `chat-channel`, `booking-ai.service`, `booking-state` y `booking.module`.
  `aplicarLimiteDiario` se conserva como opcion generica.
- Specs: sin casos de Telegram en `prompts.spec.ts`, `ai-guardrails.spec.ts` y
  `respuesta-ia.spec.ts`. `jest ai/ booking/ prompt-web-snapshot --ci`: 19
  suites, 327 pruebas, 28 snapshots sin tocar el `.snap`.
- Pendiente (fuera del carril): menciones en comentarios de
  `booking-lifecycle`, `booking.errors`, `datos-de-reserva`, `marcas-de-control`,
  `extractores-de-reserva(.spec)`, `entities/customer-booking-session.entity` y
  `booking-receipts` (carril E).

### Fase 6, D1-G/H (resto del backend, scripts y e2e)

- G: se quitaron las menciones a Telegram en comentarios y textos de `common/*`
  (el guard y el filtro ahora hablan de "contexto que no es HTTP"; sus specs
  usan `rpc` en vez de `telegraf`), `notifications`, `upload`, `employee-photos`,
  `challenges`, `weekly-content` (+specs, sin `telegramChatId` en los dobles),
  `service-feedback`, `manual-services`, `team-channel`, `reglamento-*` y
  `conversations/{alcance-del-jefe,comprobante-pendiente,conversation-notifier,web-turn-handler}`.
- H: `limpiar-base-datos.ts` ya no toca `conversaciones_telegram`,
  `telegram_link_attempts`, `employee_telegram_bots` ni `telegram_sessions`.
  `sembrar-datos-demo.ts` sin columnas de Telegram en usuarios, clientes,
  servicios, viajes, comprobantes, solicitudes grupales y screenings; se quito
  el guion de `conversaciones_telegram` (la tabla desaparece) y los
  `welcome/regulation/reminder_sent_at` de onboardings (ahora
  `web_reminder_count` y `last_web_reminder_at`). `sembrar-dominios.spec.ts` sin
  indices unicos de Telegram.
- e2e: `servicio-sin-telegram.e2e-spec.ts` pasa a `servicio-completo.e2e-spec.ts`
  (sin espia de `callApi`); `LISTA-MANUAL-SIN-TELEGRAM.md` pasa a
  `LISTA-MANUAL-SERVICIO.md`. `app.e2e-spec.ts` sin bot, `TelegramService` ni
  `telegram_sessions`, y se eliminaron los tres tests que dependian de
  `TelegramBookingUpdate` y `telegram-conversations` (pre-service, acceso cruzado
  y dos servicios del mismo cliente); su cobertura equivalente del chat web
  queda pendiente de escribir sobre `conversations`.
- Pendiente: las columnas `clientes.nombre_telegram` y
  `payment_receipt_validations.cliente_telegram` siguen con ese nombre fisico
  (el seed y el e2e las usan); renombrarlas es de D3. `upload.service.ts` conserva
  `EVIDENCE_SOURCE_HOSTS = ['api.telegram.org']` porque
  `ServicesService` (servicios.service.ts ~6143) aun llama a
  `uploadEvidenceFromUrl`; al retirar ese caller, borrar el metodo y la lista.
  `drivers/diagnostico-de-reparto.spec.ts` conserva dos aserciones negativas
  sobre `telegram_chat_id` y 'Telegram' (carril B). `limpiar-base-datos.ts` no
  lista las tablas `conversations` y `messages` (aparecen como "no contempladas").

### Fase 6, D1-I frontend jefe

- `/jefe` ("Hoy") pasa a ser la bandeja de chats web: `app/jefe/page.tsx` monta `TodayHeader` (interruptor de jornada y "Crear servicio") y `BandejaChatsWeb`. `TodayHeader` ahora lleva el dialogo de alta y recibe `employees`. `app/jefe/chats-web/page.tsx` es `redirect("/jefe")`. `SelectorDeBandeja` queda con "Chats" y "Publicaciones"; `JefeLayoutClient` ya solo trata `/jefe` como bandeja de Hoy.
- `components/jefe/today/` queda en `TodayHeader`, `today-model.ts` (solo estado operacional: `operationStateForService`, `canBossAuthorizeService`, `canAssignTransport`, `presentServiceState`) y `transport-assignment-model.ts`. Borrados 22 archivos (bandeja de Telegram, inspector, specs). Specs ajustados: `today-model.spec.ts` y `transport-assignment.spec.tsx` (sin `ServiceInspector` ni `shouldRefreshTodayWorkspace`).
- `lib/actions/jefe-panel.ts`: fuera `getJefeTodaySnapshot`, las acciones de conversacion/borrador de `/telegram-conversations/*`, `getServiceMessages` y `sendServiceMessage`. Borrado `jefe-panel.read.spec.ts` (su unica prueba era el snapshot).
- `TeamOperations.tsx` sin chat del servicio ni botones "Chat"; usa `cliente.nombre` y ya no lee `telegramUberFileId`. `GroupServiceOrganizer.tsx` usa `client.nombre` con respaldo `clientNombre`.
- Pendiente: `transport-assignment.spec.tsx` no corre aqui porque falta `jest-environment-jsdom` y `@testing-library/react` (heredado). Sin prueba de navegador; la altura de la bandeja bajo el encabezado (`13rem` movil / `6rem` escritorio) es estimada.

### Fase 6, D1-A services

- `services.module.ts`: fuera `TelegramModule` (y el `forwardRef`), `TelegramSession` y `ConversacionesTelegram`.
- `services.service.ts`: fuera `@InjectBot`, `conversationsRepository`, `telegramSessionRepository`, `clientesRepository` (quedo sin uso), `TELEGRAM_MESSAGE_RETENTION_MS` y todos los envios por bot. Borrados `sendPostServiceSurvey` (la encuesta era solo Telegram; sus dos llamadas en `finishByEmployee` y `sendFinalReceiptAndAward` salen), `notifyClientsWaitingForEmployee`, `cerrarConversacionDelCliente`, `recordAgencyMessage`, `changePaymentMethodByClient`, `dispatchScheduledTrip` y `saveUberScreenshot`. `avisarDeLaReprogramacion`, `notifyServiceCancelled`, `aceptar`, `extendByEmployee`, `rechazar`, `recalculateScheduledSuccessor`, `activateScheduledSuccessor`, `sweepServicesEndingSoon`, `cancelarServicioPorDemora`, `requestOpenEndedFinalPayment` y `updateUberStatus` conservan solo el gemelo web (`avisarClienteWeb`) y el push. La oferta de "otras modelos" de `cancelarServicioPorDemora` era solo tarjetas de Telegram y se fue con ellas: al cliente web se le remite al catalogo (`textoAvisoCancelacionPorDemora`). `requestOpenEndedFinalPayment` ya no recibe `clienteChatId` y sale si el cliente no tiene cuenta web; `finishByEmployee` deja de devolver `clienteChatId` (`clienteNombre` sigue). Ya no se lee ni escribe `telegramResumenDefinitivoId`, `telegramChoferMsgOfertaId`, `telegramUberFileId` (solo `uberScreenshotUrl`), `clienteTelegramId`, `usuario.telegramChatId` ni los ids de mensaje/tema. `cliente.nombreTelegram` pasa a `cliente.nombre` y `receipt.clienteTelegram` a `receipt.clienteNombre`.
- `service-schedule.scheduler.ts`: fuera `@InjectBot`, `ConfigService`, la lectura de `TELEGRAM_BOT_TOKEN` y el recordatorio al cliente de Telegram (queda push al personal y chat web al cliente).
- `god-eye.service.ts`: fuera `telegram_chat_id`, `grupo_telegram_id`, `telegram_uber_file_id` y los alias `clienteTelegramChatId`, `clienteTelefono`, `jefeTelegram`, `telegramChatId`, `grupoTelegramId`. El historial de chat del diagnostico (`conversaciones_telegram`) ahora sale de `messages` unido a `conversations` por `service_id`, con los mismos alias (`emisor`, `mensaje`, `iaActiva` fijo en false, `enviadoAt`).
- `admin-service-lifecycle.service.ts`: fuera el UPDATE y el conteo sobre `conversaciones_telegram` (y `conversationsPreserved` del resultado de auditoria).
- `dto/create-service.dto.ts` sin `clienteTelegramId`; comentarios de `aviso-al-cliente-web.ts`, `service-duration.ts` y `dto/reschedule-service.dto.ts` sin Telegram. `service-history.service.ts` usa `cliente.nombre`.
- Specs: borrados `services.post-service.spec.ts` y `cancelacion-cierra-la-conversacion.spec.ts`; el resto sin dobles de bot/sesion y con las expectativas de Telegram sustituidas por las del gemelo web (`conversationNotifier.notifyClient`) en cancelacion, reprogramacion, cierre por la empleada, aceptacion (fin proximo) y el scheduler; `services.avisos-chat-web.spec.ts` sin los casos "cliente de Telegram".
- Pendiente: la columna `clientes.nombre_telegram` sigue en el SQL de `god-eye.service.ts` (alias de salida ya `clienteNombre`) hasta D2/D3. Con `saveUberScreenshot` borrado, `UploadService.uploadEvidenceFromUrl` y `EVIDENCE_SOURCE_HOSTS` (`api.telegram.org`) quedan sin llamadores: borrarlos en el carril de upload. El frontend (`GodEyeDashboard.tsx`, `lib/types.ts`) aun puede leer los alias eliminados de god-eye (`clienteTelefono`, `jefeTelegram`, `telegramUberFileId`).

## Fase 6, limpieza final D1

- `upload/upload.service.ts`: borrados `uploadEvidenceFromUrl`, `assertAllowedSource`, `EVIDENCE_SOURCE_HOSTS` y `EVIDENCE_FETCH_TIMEOUT_MS` (sin llamadores desde que `saveUberScreenshot` desaparecio). No tenian spec propio.
- `employee-onboarding`: retiradas las rutas `POST employees/:employeeId/resend` y `POST staff/:userId/resend` junto con `requeueDelivery` y `requeueUserDelivery` (solo limpiaban `lastDeliveryError`; el frontend no las llamaba).
- `conversations/staff-conversations.service.ts`: fuera `clientesRepository` (constructor y spec). `Clientes` sigue en el `forFeature` de `conversations.module.ts`.
- IA: `detectSonda`, `pickDeflection` y `limitarEmojis` ya no reciben canal; fuera `CanalChat` y `EmpleadaPromptParams.canal`; `vestirRespuestaIa` ya no acepta `canal`. `prompt-web-snapshot.spec.ts` sin la clave `telegram:`; el `.snap` solo pierde las cuatro claves `"telegram"` de `looksLikeAssistantRegister` (ningun texto de prompt ni salida de filtro web cambio; `--ci` verde, 28 snapshots). Borradas las aserciones "no menciona Telegram" de `prompts.spec.ts` y `booking.service.spec.ts`.
- Comentarios y aserciones negativas sobre Telegram reescritos en `booking/*`, `conversations/*` y `services/admin-service-lifecycle.service.spec.ts`. `rg -i telegra(m|f)` en `backend/src`, `backend/test` y `catalogo-cs` (sin migraciones) solo deja lineas con `nombre_telegram` / `cliente_telegram`.
- Frontend: `GodEyeDashboard` dejaba de usar `clienteTelefono` (el backend ya no lo devuelve; se quito). El API de clientes (listado y ficha) NO devuelve `telefono`, asi que se quito la columna Telefono del listado de clientes y `telefono` de `ClienteResumen` y `ClientDossier` (la busqueda ya era solo por nombre).
- Cobertura e2e por escribir sobre `conversations` (necesitan Postgres): conversacion pre-servicio, acceso cruzado entre clientes y dos servicios del mismo cliente (los tres tests borrados de `backend/test/app.e2e-spec.ts`).
- Pendiente para D2: renombrar `clientes.nombre_telegram` y `payment_receipt_validations.cliente_telegram` (entidades `name:` y SQL crudo en `god-eye.service.ts`, `discipline.service.ts`, `grupo-en-chat-web.service.ts`, `staff-conversations.service.ts`, `sembrar-datos-demo.ts` y los e2e).
- Verificacion: tsc backend limpio; jest backend 175 de 176 suites (solo falla `employee-posts.media-http`, preexistente por multer); `prompt-web-snapshot --ci` verde; eslint sin errores (solo warnings); tsc frontend sin errores fuera de `.next`; jest frontend 32 suites verdes.

## Fase 6, D2 migracion RetirarTelegram

Archivo: `backend/src/migrations/1812000000000-RetirarTelegram.ts` (spec al lado: `retirar-telegram.spec.ts`). No se ejecuto contra ninguna base; solo se probo con un `queryRunner` simulado.

Que hace `up` (todo idempotente, en este orden):

- Renombra con guarda (existe el origen y no existe el destino) `clientes.nombre_telegram` a `nombre` y `payment_receipt_validations.cliente_telegram` a `cliente_nombre`. Conserva los datos. `clientes.nombre` no existia en ninguna migracion.
- `DROP TABLE IF EXISTS ... CASCADE`: `conversaciones_telegram`, `telegram_sessions`, `telegram_link_attempts`, `panel_access_tokens`, `employee_telegram_bots`. Despues `DROP TYPE IF EXISTS conversaciones_telegram_emisor_enum` (el unico enum de esas tablas).
- `ALTER TABLE IF EXISTS ... DROP COLUMN IF EXISTS` en `usuarios`, `clientes`, `empleadas`, `choferes`, `servicios`, `viajes`, `group_service_requests`, `candidate_screenings`, `employee_onboardings` y `payment_receipt_validations` (lista exacta en la constante `COLUMNAS`). La tabla de onboarding se llama `employee_onboardings` (plural), no como decia la nota de D1-D.
- No hay `DROP INDEX` explicito: `usuarios_telegram_chat_id_key`, `clientes_telegram_chat_id_key` y `uq_usuarios_telegram_verification_code` caen con su columna, y un `DROP INDEX` fallaria si el indice respalda una restriccion.
- `viajes.telegram_uber_file_id` se borra sin copiar nada: el codigo solo usa `uber_screenshot_url`.

`down` recrea columnas anulables y tablas vacias SOLO como esquema, sin datos, y revierte los renombrados. No contiene ningun `DROP`. Las columnas recreadas no llevan `NOT NULL` (`modo_bot` queda `boolean DEFAULT true` anulable). No restaura claves foraneas ni indices. Sirve para que una version vieja del codigo arranque, no para recuperar informacion.

Codigo alineado: `client.entity.ts` mapea `nombre` a la columna `nombre`; `payment-receipt-validation.entity.ts` mapea `clienteNombre` a `cliente_nombre`. El SQL crudo de `god-eye.service.ts`, `discipline.service.ts`, `grupo-en-chat-web.service.ts`, `staff-conversations.service.ts` (y su spec), `scripts/sembrar-datos-demo.ts` y los dos e2e usa ya los nombres nuevos. `scripts/limpiar-base-datos.ts` deja de listar `panel_access_tokens`.

Orden de despliegue (el codigo nuevo ya no usa nada de lo borrado, pero el codigo viejo si usa las columnas renombradas, asi que no debe haber backend viejo corriendo):

1. Backup verificado: `scripts/backup-postgres.sh` y comprobar el dump con `scripts/restore-postgres.sh` sobre una base de prueba, o al menos listar su contenido con `pg_restore --list`.
2. Parar el backend (y cualquier replica). Nunca `docker compose down -v`.
3. Correr la migracion a mano: `cd backend && corepack pnpm migration:run` (compila y ejecuta desde `dist/`; la migracion corre en su propia transaccion).
4. Levantar el backend con el codigo nuevo y revisar `health/ready`.

Rollback: restaurar el dump del paso 1 con `scripts/restore-postgres.sh` y volver a la imagen anterior. `migration:revert` solo devuelve el esquema vacio y no recupera datos.

Verificacion despues de correr (no deben devolver filas, salvo la primera que debe devolver 2):

```sql
-- Los dos renombrados existen (esperado: 2 filas).
SELECT table_name, column_name FROM information_schema.columns
 WHERE table_schema = 'public'
   AND ((table_name = 'clientes' AND column_name = 'nombre')
     OR (table_name = 'payment_receipt_validations' AND column_name = 'cliente_nombre'));

-- Ninguna columna de Telegram ni del bot (esperado: 0 filas).
SELECT table_name, column_name FROM information_schema.columns
 WHERE table_schema = 'public'
   AND (column_name ILIKE '%telegram%' OR column_name IN ('modo_bot', 'admin_topic_id',
        'welcome_sent_at', 'regulation_sent_at', 'reminder_sent_at')
        OR (table_name = 'payment_receipt_validations' AND column_name IN ('chat_id'))) ;

-- Ninguna tabla ni tipo de Telegram (esperado: 0 filas en cada una).
SELECT table_name FROM information_schema.tables
 WHERE table_schema = 'public'
   AND (table_name ILIKE '%telegram%' OR table_name = 'panel_access_tokens');
SELECT typname FROM pg_type WHERE typname ILIKE '%telegram%';

-- La migracion quedo registrada.
SELECT name FROM migrations WHERE name = 'RetirarTelegram1812000000000';
```

Verificacion de codigo: tsc backend sin errores; jest backend 176 de 177 suites (solo falla `employee-posts.media-http`, preexistente); `rg -il "telegra(m|f)"` sobre backend/src, backend/test y catalogo-cs fuera de `migrations/` devuelve vacio.

## Fase 6, e2e de conversaciones web

Al retirar Telegram se borraron tres e2e de `backend/test/app.e2e-spec.ts` que dependian de `TelegramBookingUpdate` y de `telegram-conversations`. Se reescribieron sobre el chat web en `backend/test/conversaciones-web.e2e-spec.ts`, con HTTP real (cookie firmada y `x-csrf-token`) y el arranque copiado de `servicio-completo.e2e-spec.ts`. Solo se sustituyen los bordes externos: `NotificationsService`, `AiMessageService`, `BookingAiService.callModel` (el modelo), `RealtimeBus` y `RealtimeEventsService`. El turno de reserva, los extractores, el pin y la aceptacion del borrador son los reales. Se fijan `WEB_CHAT_DEBOUNCE_MS` y `WEB_CHAT_MAX_TYPING_DELAY_MS` en 0 para que el turno corra al instante, y el test espera al cursor `ultimoMensajeAtendidoId`.

Escenarios cubiertos:

- Conversacion pre-servicio con ownership: el cliente abre el chat (201, y 200 al reabrirlo), conversa hasta que horas y pago salen del texto y la ubicacion de un pin en Queretaro, el borrador queda `READY` y la conversacion `en_revision`. La bandeja del jefe de la modelo la marca para atencion y la del jefe sin relacion no la ve; ese jefe recibe 404 al leer, tomar, escribir, aceptar y rechazar. El jefe asignado la toma (un admin sin `forzar` recibe 409), responde con idempotencia por `clientMessageId`, la IA no contesta mientras esta tomada, y acepta: nace el servicio (jefe, modelo, cliente, pago, duracion, `esperando_aceptacion_empleada`), el borrador pasa a `SERVICE_CREATED`, aceptar de nuevo es idempotente y rechazar da 409.
- Acceso cruzado: un cliente no ve, no lee ni escribe en el chat de otro (404) y solo lista el suyo; empleada y cliente reciben 403 en las rutas del equipo, el personal 403 en las del cliente y sin sesion 401; cada jefe ve solo el chat de su equipo, el admin ve ambos; el jefe ajeno recibe 404 en todas las operaciones y la conversacion y sus mensajes quedan intactos.
- Dos servicios del mismo cliente: dos conversaciones con modelos de equipos distintos producen dos borradores y dos servicios independientes (cada uno con su jefe, pago y duracion), cada chat conserva solo su historial, el cliente lista ambos como `con_servicio`, reabrir el chat devuelve el mismo, y aceptar otra vez no crea un tercer servicio.

Fuera de alcance, por no poder expresarse sin tocar codigo de produccion o por no existir en el chat web: la rama de `attachAndReplayDraftConversation` (el replay de un borrador a un servicio ya existente por grupo de Telegram) no tiene equivalente; el chat web enlaza al aceptar. El ownership entre dos jefes que ambos alcanzan la modelo (relevo por jefe inactivo) y la toma forzada de un admin con `forzar: true` no se prueban aqui; el relevo lo cubre `alcance-del-jefe.spec.ts`.

NO se ejecuto: no hay Docker ni PostgreSQL en este entorno. Solo se verifico que compila (tsconfig temporal que incluye `backend/test`, ya borrado), que pasa prettier y eslint (solo warnings `no-unsafe` de supertest) y `tsc --noEmit` del backend. Pendiente correrlo con `corepack pnpm --filter backend run test:e2e`; los puntos mas probables de ajuste son el seed (columnas de `empleadas` y `clientes`) y el texto de los mensajes frente a los detectores de intencion de `booking-lifecycle.ts`.

## Rol auditor (solo lectura de cortes, dinero y deudas)

Rol nuevo `auditor` con area propia `/auditor/*` (cortes, dinero, cuenta); el admin tambien entra para previsualizarla. La solo lectura la impone el backend en tres capas: (1) `RolesGuard` solo deja pasar a `cliente` y `auditor` donde la ruta los nombra (`ROLES_SOLO_DONDE_SE_NOMBRAN`); (2) `JwtAuthGuard` aplica `SoloLecturaDelAuditor`, que responde 403 a cualquier metodo que no sea GET/HEAD/OPTIONS salvo en rutas con `@EscrituraPermitidaAlAuditor()` (solo `PATCH users/me/password` y `PATCH users/me`); (3) las mutaciones de `LiquidationsService` rechazan al auditor aunque llegaran hasta alli. `auth/auditor-solo-lectura.spec.ts` recorre todos los controllers y exige GET o la marca en cada ruta que nombre a `auditor`. La UI solo oculta controles (`soloLectura`).

Lecturas abiertas: `liquidations` money-overview, employees/:id/money, employees, report, weekly-summary, debts (cartera completa, para el panel de deudas) y employees/:id/debts; `transport-operations` driver-settlements/active-drivers y /report. Fuera: comprobantes de transferencia, conciliacion y `driver-settlements` (devuelve viajes completos). Alcance en `liquidations/alcance.ts` (`veTodoElDinero`). Para el auditor el reporte de corte recorta los registros a `{id, nombre}` de persona y jefes (sin email, telefono, ubicacion ni nombre real) y `realName` sale en null en el panel de dinero y en la cartera. Alta, edicion y ascenso a `auditor` solo para admin. Migracion `1900000000013-RolAuditor`; la migracion base unica de la fase 6 debe incluir `auditor` en `usuarios_rol_enum`.

Pendiente: `cashObligations` y `cashPayments` de la ficha de dinero llegan completos (sin PII conocida; revisar si se agregan columnas). `GET users?rol=auditor` lo puede listar un jefe (email del auditor). Verificado contra PostgreSQL real solo la migracion y el enum (`backend/test/auditor.e2e-spec.ts`); el flujo HTTP del auditor no tiene e2e.


## Cierre de defectos W1 a W6 del QA en navegador (2 de diciembre de 2026)

Reproducidos contra PostgreSQL real (e2e `backend/test/*.e2e-spec.ts`) antes de corregir:

- Deshacer el corte con deudas: `save(deuda)` con la relacion `payments` cargada borraba los abonos recien insertados; la deuda quedaba `paid` sin abonos y las pantallas que filtran por `status` la ocultaban. Ahora el estado se escribe con UPDATE (`marcarEstadoDeuda`) y la migracion `1900000000014` reabre las deudas danadas.
- Ganancia del portal frente al corte: la diferencia (350) eran la multa de 500 y el reembolso de Uber de 150, que el portal no contaba. El portal usa `calculateCut` sobre los registros; el reparto usa `percentOfCents` de `money.ts`.
- GRP-03 (participantes `activa` en un grupo agendado y horas absolutas), CHO-16 (ventana de 24 h, tambien en la lista de clientes de la empleada), CHO-08 (409), SRV-09, UI-10 (404 desde el middleware porque `loading.tsx` hace que `notFound()` salga con 200), Toasters (`ToasterDelPanel`, abajo con margen), rol auditor (perfil de solo lectura, nace fuera de jornada, sin nombres de jefes ni ids de cuentas, jefes no listan auditores), e2e golden path (el chofer avanza el viaje interno), REG-10 y REG-15 (mensaje propio del limite).

Pendiente de decision de producto: ninguno bloqueante. Valor conservador aplicado en SRV-09 (cliente, nombre libre o notas) y en el limite de codigos (texto "en poco tiempo", no "hoy").

## Cierre de la verificacion final del QA (Z4, 3 de diciembre de 2026)

Reproducidos contra PostgreSQL real (`backend/test/cierre-qa-final.e2e-spec.ts`) antes de corregir:

- Deuda remanente de /admin/liquidations y /auditor/cortes: la tarjeta sumaba `remainingCashDebt` de las filas del corte (efectivo sin entregar tras confirmar) y decia 0 con 2,600 de deuda. Una sola cuenta ahora: `liquidations/debt-balance.ts#deudaVivaPorEmpleada`, usada por /admin/dinero y por `GET liquidations/debt-summary` (alcance de la cartera: admin y auditor todo, jefe lo suyo). La tarjeta se llama "Deuda pendiente"; la columna por fila pasa a "Efectivo por entregar" porque eso es lo que midia. El bloque "Cierre semanal" del tablero usa la misma cifra.
- Efectivo en calle del tablero (1,022,519.12 frente a 100): el SQL del tablero sumaba las obligaciones provisionales. Ahora usa `resumirEfectivoPendiente`; lo provisional sale aparte como `cashInStreetProvisional`.
- Toast sobre el boton del dialogo: `ToasterDelPanel` observa el DOM y, con un dialogo modal abierto (`dialog[open]`, `role=dialog aria-modal`, `alertdialog`), sube el aviso a arriba al centro. Cubre todos los paneles; no se probo a 390 px en navegador.
- Auditor con `en_jornada` true: el login no toca la jornada; era `WorkShiftResetScheduler`, que a cada arranque y cada dia devolvia a true a todos los usuarios activos con false. Ahora solo a admin, jefe, empleada y chofer.
- `GET /users/me` caia en `users/:id` (uuid "me"): ruta real que devuelve el perfil propio, tambien al auditor.
- FIN-05: las acciones de /admin/dinero devuelven el fallo como valor (`{ falloDeAccion }`, `lib/fallo-de-accion.ts`) y la interfaz lo muestra en espanol; antes Next ocultaba el mensaje. FIN-18 queda cubierto por el punto del efectivo en calle.
- DIS-10: `/admin/reports` monta ahora `ReportsDashboard` (los reportes de `employee_reports`, del cliente y del chofer), que existia sin ninguna ruta.
- MAN-03: el motivo vacio muestra el aviso junto al campo, ademas del toast. JEF-08: `NotaTruncada` recorta las notas de servicio a 600 caracteres con "Ver completa".

Pendiente de decision de producto:

- Grupo, base y total que no suman: es un defecto del calculo, no de presentacion. `calcular_total_servicio` (redefinida en 1810000900000 y 1900000000004) recalcula `total_base` como horas por la tarifa de la responsable en todos los servicios y pisa la suma de participantes que escribe `actualizar_total_participantes`; un grupo de 5 h con participantes de 12,500 y 15,000 queda con base 15,000. Reproducido en e2e (base 12,500 tras cambiar duracion). No se corrigio: restituir la rama grupal del trigger deja al descubierto que 7 sitios de `GroupServicesService` guardan `Servicios` con totales obsoletos tras mutar participantes (el trigger actual lo enmascara), y habria que recargar totales en cada uno mas reparar importes de grupos abiertos. Propuesta: migracion que restituya la rama grupal y pending_balance, y recarga de totales antes de cada `save(Servicios)`.
- PERM-18: aceptar una oferta ajena responde 409 (perdida de carrera, indistinguible de "no era tuya"); rechazar sigue en 200 idempotente a proposito. No se cambio a 403.
- REGL-04: retomar directo en la pregunta es el comportamiento actual; mostrar "Tienes un intento a medias." antes de continuar es decision de UX.
- Notas libres de abonos y descripciones de deuda pueden contener nombres propios de jefes escritos por una persona; no se filtran para el auditor.

## Cierre de la ronda de QA N1 a N7 (2 de diciembre de 2026)

Corregido y probado (jest, e2e contra PostgreSQL efimero `backend/test/ronda-qa-n.e2e-spec.ts`):

- JEF-08 (/jefe/historial, /admin/servicios, /empleada/historial): la causa real es que `WeeklyServiceHistory` pintaba `observations` entera y el payload la traia entera. Ahora el backend manda un extracto de 600 caracteres con `observationsTruncated` (`LARGO_OBSERVACION_HISTORIAL`) y el texto completo se pide al pulsar "Ver completa" con `GET service-history/:id/observations` (mismo alcance que `weekly`; fuera de el, 404). `NotaTruncada` admite `recortada` y `cargarCompleta`. Tambien se aplico a notas y textos libres de `servicio-detalle`, `GodEyeDashboard`, `MarcarLista`, comprobantes, expediente de la modelo y motivo de rechazo de fotos (ahi el recorte es solo de DOM: el texto ya viaja en la pagina). Topes de entrada que faltaban: descripcion de empleada y de apartamento (2000), nombre y direccion de apartamento. Los demas puntos de notas ya tenian tope.
- /jefe/caja: `SettlementsService.cashSummary` sumaba todas las obligaciones; ahora usa `resumirEfectivoPendiente` (`total` = exigible, `provisionalTotal` aparte). El panel se extrajo a `components/jefe/CashDeliveryPanel.tsx`: el titulo y cada empleada muestran lo exigible, lo provisional va aparte y "Abonar" solo se habilita con exigible (antes un provisional bloqueaba el abono de lo ya calculado). `lib/efectivo-pendiente.ts` es el espejo en centavos del helper del backend. FIN-18 queda cubierto.
- Validacion en español: `common/validation/mensajes-de-validacion.ts` (`opcionesDeValidacion`, `exceptionFactoryEnEspanol`) traduce por codigo de restriccion solo los mensajes de fabrica de class-validator; los personalizados de los DTO se respetan. No incluye valores recibidos ni el patron de un `@Matches`. Lo usan `main.ts`, los cinco e2e que construyen el pipe, los cuatro pipes de controlador y las specs que replican el pipe de `main.ts`.
- UI-02 / ADM-33: `/admin/sentiment-alerts` ya estaba en español; lo unico en ingles que quedaba en la UI era el widget del asistente ("AI Assistant", "Online"), traducido. No se encontro mas ingles visible en un barrido de cadenas.
- PWA-07: `CarruselMedia` pasa de `snap-mandatory` a `snap-proximity` y conserva botones y puntos. El `snap-x snap-mandatory` de la fila del hero que cita el informe no existe en el codigo actual (solo estaba en este componente).

Pendiente de decision de producto:

- UI-04: `app/layout.tsx` carga solo Cinzel (400 a 700) y Montserrat (300 a 700) con `next/font`; Cormorant Garamond aparece unicamente como fallback de `--font-heading` (no se carga, asi que cae a la serif del sistema) e Inter no se carga en ningun sitio. Casi todo pasa por los tokens `font-heading` (90 archivos) y `font-body` (8): cambiar de familia es un cambio de dos lineas en `layout.tsx` y `globals.css`, sin tocar componentes; hay ademas 11 archivos con `font-serif` y 5 con `font-sans` que usan la pila por defecto de Tailwind. Recomendacion: dejar Cinzel y Montserrat (es lo que ve el producto hoy y lo que carga el catalogo) y actualizar `catalogo-cs/AGENTS.md` para que la regla diga lo real; si se prefiere cumplir la regla escrita, cargar Cormorant Garamond e Inter en `layout.tsx` y apuntar los dos tokens, y revisar los 16 usos de `font-serif`/`font-sans`.
- REGL-04: sigue como decision de UX (ver el cierre anterior). Retomar directo en la pregunta es lo implementado; no se cambio.
- CHO-14 (aviso en pantalla del jefe cuando falta ubicacion del cliente) y el reintento de SSE de una pestaña de chofer con otra sesion abierta: fuera de esta ronda.

## Cierre de la ronda final del QA (R1 a R6, 3 de diciembre de 2026)

Decisiones de producto tomadas con la recomendacion indicada: UI-04 se queda con Cinzel y Montserrat, REGL-04 muestra el aviso antes de continuar y el total grupal se arregla en la base.

Total grupal (pendiente de decision en el cierre Z4):

- Migracion `1900000000015-TotalGrupalPorParticipantes`: `calcular_total_servicio` conserva `total_base` en los servicios `grupal` (lo escribe `actualizar_total_participantes` como suma de `confirmed_subtotal`) y recalcula `pending_balance` como `total_final - total_paid`; el individual sigue igual y con saldo 0. El descuento del cliente y el snapshot del importe pactado se conservan. La misma migracion repara los grupos abiertos (`pendiente`, `agendado`, `en_curso`) reescribiendo la base con la suma viva de participantes; lo finalizado o cancelado no se toca. Antes de esto el saldo de un grupo nunca bajaba al registrar un pago, porque la redefinicion de 1810000900000 dejo de calcularlo.
- `GroupServicesService.guardarServicio` sustituye los 9 `manager.save(Servicios, service)` posteriores a mutar participantes: relee `total_base`, `total_extras`, `total_final`, `total_paid` y `pending_balance` antes de guardar para que TypeORM no devuelva la copia vieja a la fila. Consecuencia buscada: un grupo por transferencia con saldo pendiente ahora si lo bloquea (cambiar horas, iniciar), como ya decia el codigo.
- Pruebas: `backend/test/total-grupal.e2e-spec.ts` (base como suma, cambio de duracion, pago aprobado baja el saldo, individual intacto) contra Postgres real; `group-services.guardar-servicio.spec.ts`.

P3 de la ronda final:

- Destino del servicio manual: `ServicesService.create` completa `locationNameSnapshot` y `locationAddressSnapshot` con el motel del sistema elegido; los paneles dejan de decir "Ubicacion compartida por el cliente".
- Aviso nativo en ingles: `ExternalTransportSheet` usa `noValidate`; validan los mensajes en español de `submit`.
- Tildes: barrido sobre literales visibles de `catalogo-cs` (acciones, ubicacion, validacion, etc. mas una lista de palabras frecuentes) con un script de una sola vez; no toca identificadores, claves, rutas ni clases. Quedan textos sin tilde que el barrido no reconoce (palabras fuera de su lista).
- Validacion: `mensajes-de-validacion.ts` traduce nombres de campo frecuentes (reason a motivo, amount a monto, email a correo, etc.) y, si falla el tipo del valor, no arrastra los mensajes de largo ni de formato.
- Monto de `/jefe/caja`: se limpia tras un abono exitoso y se conserva si falla.
- Peso del HTML: `JefeOperationsSectionPage` solo pide lo que pinta cada seccion (caja y equipo ya no cargan los 200 servicios) y `lib/aligerar-servicios.ts` quita de cada servicio lo que ningun componente lee (ficha completa de la empleada, pasajeros, contadores del chofer, JSON de la IA de los comprobantes). Medido contra la pila local en `next dev`: `/jefe/caja` 347 KB a 99 KB, `/jefe/equipo` 342 KB a 92 KB, `/jefe/servicios` 724 KB a 699 KB. En servicios pesa sobre todo la nota sintetica de 100 KB del QA (sale mas de una vez en el HTML); con notas dentro del tope de entrada (2000) no aplica. No se recorto la nota porque el dialogo de edicion de un pendiente la reescribe.
- Reparto sin choferes: `1900000000016-ReintentoDeRepartoDeViajes` agrega `reparto_reintentos` y `reparto_ultimo_intento_at` a `viajes`. `dispatchViaje` cuenta cada intento sin chofer; `sweepUnassignedDispatches` (cada 60 s bajo `withAdvisoryLock` con `ADVISORY_LOCKS.tripDispatchRetry`) reintenta los viajes `notificado` sin chofer cada 2 minutos hasta 5 intentos. El primer fallo avisa al jefe como antes; los intermedios son silenciosos; al agotar los 5 llega el aviso propio "Viaje sin chofer" (push y evento `no_drivers_available`). Al ofrecer el viaje a un chofer la cuenta vuelve a cero. Prueba: `backend/test/reparto-reintentos.e2e-spec.ts`. No se reintentan los viajes sin ubicacion de empleada o cliente (no se arreglan solos).

UI-04: `catalogo-cs/AGENTS.md` y `CLAUDE.md` dicen ahora Cinzel (`font-heading`) y Montserrat (`font-body`). No se toco el codigo.

REGL-04: `Cuestionario` ya no abre directo en la pregunta cuando hay un intento en curso: muestra "Tienes un intento a medias." con "Continuar", que retoma la pregunta pendiente sin otra peticion. Prueba: `components/reglamento/Cuestionario.spec.tsx`.

Pendiente:

- Repetir en navegador los casos tocados (REGL-04, motel del sistema en un servicio manual, formulario del Uber, `/jefe/caja`, peso del HTML en el build de produccion). Las cifras de HTML son de `next dev`, no de produccion.
- CHO-14 (aviso en pantalla del jefe por falta de ubicacion del cliente) sigue fuera.
- ADM-33 y UI-02: los marcadores de `/admin/alerts` y `/admin/catalog` y el titulo del panel ya llevan tilde; falta confirmarlo en navegador.

Cierre de dos pendientes de la verificacion del ultimo cierre (sin migracion nueva):

- Reparto agotado visible: la entidad `Viajes` deriva `sinChoferDisponible` al cargarse (`repartoAgotado` en `backend/src/trips/reparto.constants.ts`: interno, `notificado`, sin chofer y `reparto_reintentos >= REPARTO_MAX_INTENTOS`); el tope se movio a ese archivo para que lo compartan servicio y entidad. `TripCard` del jefe muestra "Sin chofer disponible" con "Reintentar búsqueda" (`POST /services/trips/:tripId/retry-dispatch`, `ServicesService.retryDispatch`, mismo alcance que gestionar el servicio) y "Uber / DiDi" (la hoja de transporte externo que ya existia). `changeTripTransport` y `assignInternalTransport` reinician el contador. La asignacion manual de un chofer concreto sigue siendo solo de admin (`reasignarChofer`); el jefe no la tiene.
- Nota fuera del HTML: `aligerarServicio` recorta `notas` y `notasJefe` a 600 caracteres y marca `notasRecortada` / `notasJefeRecortada`; el texto entero se pide a `GET /services/:id/notas` (`findNotesForActor`, alcance de `findOneForActor`) por la accion `getServiceFullNotes`. `NotaTruncada` lo usa para las notas internas y `EditPendingServiceDialog` carga el texto completo al abrir (campo y guardado cerrados mientras tanto; si falla, no envia `notas`). Los refrescos por Server Action traen el servicio entero, no recortado.
- Sin verificar en navegador ni contra la pila local: solo pruebas unitarias, e2e y tipos.

## Rediseño del dinero del admin, primera mitad (4 de diciembre de 2026)

Origen: `docs/PROPUESTA-REDISENO-ADMIN.md`. Decisiones de producto tomadas: se aceptan las recomendaciones P1 a P8 de la seccion 7. Cuando algo era ambiguo se eligio la opcion mas conservadora y queda anotado aqui. Sin migraciones.

Cambios de cifra visible (avisar en la nota del despliegue):

- Saldo de la ficha (`/admin/dinero/[id]`, `balance.total`): ahora es `se le paga - deuda - efectivo por entregar`, la misma formula que la fila del listado (`calcularSaldo` en `backend/src/liquidations/cuenta-de-dinero.ts`). Antes la ficha restaba solo la deuda. Una persona con efectivo sin compensar salia "A favor" en la ficha y "Debe" en el listado.
- Efectivo por entregar de una semana ya liquidada: se lee el efectivo exigible vivo y no el `remaining_cash_debt` guardado (`efectivoPorEntregar`). Verificado con e2e (`backend/test/dinero-saldo-unico.e2e-spec.ts`): antes de la correccion, tras liquidar con 400 por entregar y entregarlos en mano, el listado seguia diciendo 400 y saldo -400; ahora 0. Afecta a `money-overview`, `employees/:id/money`, `report` y `weekly-summary`. La columna guardada sigue existiendo y sigue siendo el valor al liquidar.
- Columnas del listado `/admin/dinero`: ahora Su ganancia, Se le paga, Efectivo por entregar, Deuda y Saldo. "Efectivo" ya no pinta el efectivo exigible antes de compensar y "Deuda" ya no suma el efectivo que no se compensó: cada cifra vive en una columna y `Se le paga - Efectivo por entregar - Deuda = Saldo` en cada fila y en el pie. La tarjeta "Efectivo por entregar" suma esa misma columna. El efectivo provisional sale como nota (no cuenta).
- Rotulos: "Deuda remanente" (era efectivo) pasa a "Efectivo por entregar"; "Bruto de la empleada", "Efectivo retenido", "Neto a pagar", "Pago bruto semanal", "Pago neto" y "Efectivo pendiente posterior" pasan a "Su ganancia", "Efectivo compensado" y "Se le paga"; "Payout" pasa a "Se le paga" o "Pago al chofer".
- Centro de Mando: se quita "Efectivo por recaudar" del Cierre semanal (queda una sola cifra de efectivo, "Efectivo en calle") y el subtitulo `liquidaciones_semanales - estado del corte` ahora explica el bloque. "Facturado en la semana" pasa a "Generado en la semana" y sale de los registros del corte (`calculateCut().totalCollected`, misma fuente que el listado) en vez de sumar `total_final` de los servicios; "Facturado hoy" se queda con su SQL. Puede diferir de la cifra anterior: el corte incluye extras, transporte cobrado y membresias, y excluye lo que no tiene registro de liquidacion. El id del bloque sigue siendo `kpi-facturado-semana` para no perder disposiciones guardadas.
- Bloque nuevo "A quién atender" en el Centro de Mando (`lib/a-quien-atender.ts`): hasta cinco personas, primero quien tiene saldo en contra y luego a quien ya se le puede pagar y sigue sin liquidar, con enlace a su ficha.

Defectos cerrados:

- Marcar como pagada desde la ficha ahora ofrece el selector de abono a deuda (`DeudaEnElCorte`) y envia `porcentajeADeuda` (`marcarComoPagada` lo acepta; solo lo manda si es mayor que cero). El auditor sigue sin selector ni boton.
- `/admin/driver-settlements`: solo admin (el backend ya lo limitaba) y la llamada va envuelta en `optionalSource`. Un jefe es redirigido al Centro de Mando en vez de ver la pantalla de error. Decision conservadora: no se le abre al jefe un endpoint de dinero de choferes.

Datos de backend (D1 a D7):

- D1 saldo unico (arriba). `balance` de la ficha anade `remainingCashDebt` y `cashProvisional`.
- D2 `CutResult` anade `employeeServiceShare`, `servicesBase`, `uncoveredFines` y `promotionHouseShare` (P2: la multa que supera lo generado se expone como "Multa no cubierta"; no se convierte en deuda automaticamente; `employeeGrossPay` sigue acotado en 0). P7: `promotionHouseShare` es (100 - %) de cada promocion y se presenta como "de la casa".
- D3 `cashProvisional` por persona en el listado y en `balance` de la ficha (no entra en el saldo).
- D4 `jefes: {id, nombre}[]` en cada fila del listado; al auditor le llega el id con `nombre: null` (P6).
- D5 bloque `cuenta` en la ficha (secciones A a E, `armarCuenta`): subtotales calculados en el servidor y probados contra el corte en centavos. El porcentaje de abono usa lo guardado (0 en una semana sin liquidar); la simulacion con el porcentaje elegido sigue en el cliente (`DeudaEnElCorte`).
- D6 `porcentajeADeuda` desde la ficha (arriba).
- D7 `GET transport-operations/driver-settlements/overview` (admin y auditor): una fila por chofer (ida, regreso, viajes, multas, se le paga, estado) y totales, armada sobre `getDriverReport` para que lista y detalle no discrepen. Aun no hay UI que lo consuma.

Pruebas: `cuenta-de-dinero.spec.ts`, `employee-money.service.spec.ts` (saldo unico entre listado y ficha, jefes, provisional, cuenta), `liquidation-calculator.spec.ts`, `driver-overview.spec.ts`, `god-eye.service.spec.ts`, e2e `dinero-saldo-unico.e2e-spec.ts`; en frontend `dinero-ficha.spec.tsx`, `dinero-listado.spec.tsx`, `semana-en-curso.spec.tsx`, `a-quien-atender.spec.ts`, `app/admin/dinero/actions.spec.ts` y `app/admin/driver-settlements/page.spec.tsx`.

Observacion (resuelta en la segunda mitad, ver abajo): `overview` y `getWeeklySummary` calculaban el corte con todos los registros del periodo, mientras la ficha usa solo los de oficina (`finalCut = officeCut`). Si una empleada tambien registra servicios (`sourceRole = empleada`) el listado los sumaria aparte. No se cambio para no mover cifras sin decision de producto; conviene revisarlo antes de la segunda mitad.

Queda para la segunda mitad (UI nueva y pasos 3 a 9 del documento):

- Paso 3: `CuentaLineal` (con spec de cuadre), `SelectorDeSemana` y `ListaDePersonas` (tarjetas en movil, `ErpTable` desde `md`, pie de totales).
- Paso 4: reescribir `dinero-ficha.tsx` con `CuentaLineal` usando el bloque `cuenta`, selector de semana, secciones Servicios (con `CutComparison` y comprobantes), Efectivo, Deudas y Rendimiento; la ficha de hoy solo tiene el selector de porcentaje y los rotulos corregidos.
- Paso 5: redirecciones de `/admin/liquidations/[id]` y `/auditor/cortes/[id]` a la ficha (`seccion=servicios`), `rutas-de-dinero.ts#corte`, enlace de `expediente-modelo.tsx`, y borrar `liquidacion-empleada.tsx`.
- Paso 6: listado unico (fusion de la hoja de corte y el dinero del personal), pestana Equipos con los `jefes` de cada fila (auditor: "Equipo 1", "Equipo 2"), filtro por jefe, menu con una sola entrada, retiro de `corte-semanal.tsx` y de `LiquidationsClient`.
- Paso 7: pestana Choferes sobre `driver-settlements/overview` y la ficha del chofer dentro de `/admin/drivers/[id]` (P5); quitar el modo chofer de `LiquidationsClient` y el `Payout` restante.
- Paso 8 (resto): cifras canonicas "Generado, Por pagar, Por cobrar, Cierre x de y" como una sola fila del Centro de Mando.
- P4 (jefe: su equipo mas servicios aceptados y rechazados) y P8 (exportar) siguen sin implementar.
- Sin verificar en navegador ni contra la pila local: solo pruebas unitarias, e2e contra Postgres desechable y tipos.

## Rediseño del dinero del admin, segunda mitad (4 de diciembre de 2026)

Pasos 3 a 7 de `docs/PROPUESTA-REDISENO-ADMIN.md` y la cuestion pendiente de la primera mitad. Sin migraciones. Decisiones conservadoras anotadas junto a cada cambio.

Fuente unica del corte (cuestion pendiente de la primera mitad):

- El documento justifica `finalCut = officeCut`: los registros con `sourceRole = empleada` son la version de la propia empleada del mismo servicio y existen para compararla con la de la oficina (`serviceDiscrepancies`, "oficina frente a empleada"). Sumarlos a los de oficina cuenta cada servicio dos veces. Nuevo `calculateOfficialCut` / `registrosDeOficina` en `liquidation-calculator.ts`; lo usan ahora `overview`, la tendencia, el periodo anterior y el rendimiento de la ficha, `getWeeklySummary`, `confirmWeeklySettlement`, `ConciliacionService` (tres sitios), el portal de la empleada (`employees.service`) y el "Generado en la semana" del Centro de Mando (`god-eye`). `buildCutReport` reutiliza `registrosDeOficina`.
- Hallazgo mas grave que el reportado: `confirmWeeklySettlement` guardaba la ganancia calculada con TODOS los registros, mientras la ficha previsualizaba solo los de oficina. Con servicios por cuenta de la empleada, lo liquidado podia superar lo mostrado. Ahora liquidar guarda exactamente lo que se ve.
- Cifras visibles que cambian: solo para quien tiene registros propios de la empleada (`sourceRole = empleada`). Dejan de sumarse en servicios, generado, ganancia, se le paga y saldo del listado, del resumen semanal, de la ficha, del portal y del tablero. Quien solo tiene registros propios (sin los de oficina) ya no sale por actividad en el listado; sigue saliendo si tiene deuda o efectivo.
- Prueba contra Postgres real: `backend/test/dinero-saldo-unico.e2e-spec.ts`, caso "una empleada con servicios por su cuenta" (listado, resumen, ficha y liquidacion dan 600 con un servicio de oficina y dos propios). Unitarias: `liquidation-calculator.spec.ts`; `liquidations.debt-offset.spec.ts` y `god-eye.service.spec.ts` ajustados al helper.

Componentes genericos (paso 3), en `catalogo-cs/components/erp/`:

- `cuenta-lineal.tsx`: filas con signo y subtotal "=" ya calculado por el servidor; una fila en cero no aparece, el subtotal siempre; la fila puede abrir una seccion (`onAbrir`) o un enlace. `cuenta-lineal.spec.tsx` incluye el cuadre de una cuenta completa (cada subtotal es la suma con signo de sus filas, en centavos).
- `selector-de-semana.tsx`: enlaces con `?start&end` sobre `shiftOperationalWeek`; no ofrece semanas futuras; "Esta semana" fuera de la actual.
- `lista-de-personas.tsx`: tarjetas por debajo de `md` (o `lg` con `desde="lg"`), `ErpTable` desde ahi, pie de totales comun. Lo usan Empleadas (tabla desde `lg`: son diez columnas), Equipos y Choferes.
- `lib/dinero-totales.ts` (totales del listado y equipos, en centavos) y `lib/rutas-de-dinero.ts` reescrito (listado con pestana y jefe, ficha con seccion, chofer).

Listado unico (paso 6):

- `/admin/dinero` y `/auditor/dinero` con pestanas Empleadas, Choferes y Equipos (la pestana viaja en `?tab=`; cada una pide solo su fuente). Resumen arriba: Por pagar, Por cobrar (suma de los saldos a favor de la casa), Deuda viva y Cierre x de y con barra. Columnas en el orden de la formula: Generado, Su ganancia, Compensado, Se le paga, Efectivo por entregar, Deuda, Saldo.
- Equipos: una fila por jefe con modelos, generado, comision de la casa, se le paga, por cobrar y liquidadas; abre el listado filtrado por ese jefe (`?jefe=`; tambien hay un select). Una persona con dos jefes cuenta en los dos equipos y la suma puede superar el total (se avisa en pantalla). Sin jefe va en su propio grupo. Para el auditor, "Equipo 1", "Equipo 2" (por orden de id).
- Un jefe no ve la pestana Choferes (el backend la limita a admin y auditor); si la pide por URL cae en Empleadas.
- Retirados: `corte-semanal.tsx`, `liquidacion-empleada.tsx`, `liquidations-client.tsx` y sus piezas (`liquidation-summary`, `liquidation-breakdown`, `week-selector`, `debt-manager`, `driver-settlement-panel`) y `driver-settlements-client.tsx`. Specs: la de carrera de peticiones de `liquidations-client` ya no aplica (la ficha se resuelve en servidor por URL); "la tarjeta de deuda usa la deuda pendiente" se sustituye por el resumen del listado (`dinero-listado.spec.tsx`); el modo lectura de `DebtManager` queda cubierto por `PanelDeudas` (`dinero/modo-lectura.spec.tsx`) y el de `DriverSettlementPanel` por `dinero-chofer.spec.tsx`; la semana operativa unica de choferes y empleadas la cubre `selector-de-semana.spec.tsx`.
- Menu: una sola entrada "Dinero del personal" en Uso diario; salen "Hoja de corte" y "Cortes de Choferes". El auditor queda con Dinero y Cuenta.
- Redirecciones (enlaces guardados): `/admin/liquidations` a `/admin/dinero`; `/admin/liquidations/[id]` a la ficha con `seccion=servicios` conservando `start` y `end` (las fechas invalidas se descartan); `/admin/driver-settlements` a `/admin/dinero?tab=choferes` (solo admin; un jefe vuelve al Centro de Mando); `/auditor`, `/auditor/cortes` y `/auditor/cortes/[id]` al dinero del auditor.

Ficha de empleada (paso 4), `dinero-ficha.tsx`:

- Arriba el saldo (grande, rojo si es en contra) con "Abono a deuda" (`DeudaEnElCorte`) y la accion; a su lado "Pendiente después del corte" (efectivo por entregar, deuda viva, provisional). En movil el saldo va primero; en escritorio, a la derecha.
- Cuenta de la semana con `CuentaLineal` y el bloque `cuenta` del servidor: A Generado, B Su ganancia, C El corte, D Saldo. La seccion "pendiente" de la propuesta vive solo junto al saldo para no repetirla. Notas: como se cobro, multa no cubierta (P2) y diferencia con lo liquidado.
- Secciones Cuenta, Servicios, Efectivo, Deudas y Rendimiento (`?seccion=`): Servicios lleva el simulador de porcentaje de empresa (`CorteSimulacion`, solo admin), `CutComparison`, los comprobantes (no para el auditor) y la conciliacion; Rendimiento, los indicadores sin repetir efectivo ni deuda, la tendencia y "como se cobro".
- La ficha trae el reporte del corte (`EmployeeMoneyDetail extends LiquidationReport`), asi que Servicios no pide otra fuente. El selector de semana conserva la seccion.
- El enlace "Ver liquidación" de `expediente-modelo.tsx` apunta a la ficha. No se toco su tabla de deudas (3.6 de la propuesta queda pendiente).

Choferes (paso 7):

- Pestana Choferes sobre `GET transport-operations/driver-settlements/overview`; la ficha del chofer es una seccion de `/admin/drivers/[id]` (P5), solo para admin, con `getDriverReport` y la fila del overview (`dinero-chofer.tsx`: se le paga, cuenta ida/regreso/multas, viajes, marcar pagado y reabrir con motivo en un campo, ya no `window.prompt`). El auditor la ve sin botones en `/auditor/dinero/chofer/[id]`.
- Decision conservadora: marcar pagado y reabrir se hacen en la ficha, ya no en cada fila de la lista.
- `payDriverSettlement` y `undoDriverSettlement` revalidan tambien `/admin/dinero`, el perfil del chofer y el area del auditor; las acciones de dinero y de registros revalidan la ficha nueva.

Pendiente:

- Sin verificar en navegador ni contra la pila local: hace falta mirar a 390 px el listado (tarjetas), la ficha (saldo primero, pestanas) y la pestana Equipos, y el recorrido de un auditor.
- Paso 8 (cifras canonicas Generado/Por pagar/Por cobrar/Cierre como una sola fila del Centro de Mando), P4 (jefe: aceptados y rechazados), P8 (exportar) y 3.6 (tarjeta "Dinero de la semana" en el expediente) siguen sin implementar.
- `CutComparison` y `CorteSimulacion` conservan `font-serif` y su estilo previo; no se migraron a los tokens.
- `getWeeklySummary` queda solo para el bloque "Cierre semanal" del Centro de Mando; `getLiquidationEmployees`, `getActiveDrivers`, `confirmWeeklySettlement`, `getEmployeeRankingPositions` y `getDriverRankingPositions` de `app/admin/liquidations/actions.ts` ya no tienen consumidor y se pueden retirar.

Correcciones tras la verificacion en navegador del dinero (4 de diciembre de 2026):

- D1: `/admin/drivers/[id]` vuelve a renderizar `DineroChofer` bajo el perfil, solo para admin (un jefe ni pide las cifras); lee `?start&end` y cada fuente degrada con `optionalSource`. Prueba: `app/admin/drivers/[id]/page.spec.tsx`.
- D2: la verificacion `corte-semanal-empleada` de la conciliacion compara contra bruto menos compensacion menos `debt_offset`. Pruebas: `conciliacion.verificaciones.spec.ts` y dos casos contra Postgres en `test/conciliacion.e2e-spec.ts`.
- Efectivo: no se unifico la fuente porque miden cosas distintas. Centro de Mando rotula "Efectivo exigible en calle" (todas las semanas, antes de compensar con la paga); el listado rotula "Por cobrar" como efectivo y deuda de la semana despues de compensar.
- P3: fechas de semana con `formatearRangoDeFechas` (`lib/locale.ts`); el listado pasa de 10 a 8 columnas (Servicios va en la linea bajo el nombre y el estado bajo el saldo) y gana "Abono a deuda" solo si alguna fila lo tiene (el backend expone `debtOffset` en `money-overview`); "mas"/"menos" con tilde para lectores de pantalla; sin el punto doble tras "a.m."; los auditores y clientes ya no salen en "fuera de jornada" (`listOffDuty` filtra por rol de personal).
- Legibilidad, decisiones conservadoras: (1) la tarjeta movil suma Generado, Compensado y Abono a deuda; (2) el provisional baja a una nota atenuada "Provisional (no cuenta)"; (3) el saldo en contra ya no lleva "A favor de la casa" junto al signo negativo, se queda el signo y la frase "Saldo en contra"; (4) el deslizador de deuda queda plegado en un `details` hasta que se liquida, y "Pendiente despues del corte" se reduce a la nota del efectivo provisional porque efectivo y deuda ya estan en la cuenta D; (5) la pestana Servicios pierde el contador y el enlace de la cuenta conserva "Servicios (n)".
- Sin verificar en navegador: ninguno de estos cambios se miro en pantalla (listado a 1400 y 390 px, ficha con el `details`, ficha del chofer).

Correcciones de la segunda verificacion del dinero (4 de diciembre de 2026):

- E1: el listado de empleadas pasa de nueve columnas a cinco (Persona, Saldo con su estado, Se le paga, Efectivo por entregar, Deuda). Generado, Su ganancia, Compensado y Abono a deuda (solo si lo hay) van en una linea bajo el nombre y sus totales en el pie, bajo el titulo (`pieExtra` de `ListaDePersonas`, que tambien los suma al pie de las tarjetas). Saldo queda segundo, a la vista sin desplazarse. La tabla se muestra desde `xl` (`desde="xl"`); debajo, tarjetas. Calculo de anchos: Persona ~340, Saldo ~130, Se le paga ~110, Efectivo ~200 (titulo sin cortes), Deuda ~90, unos 870 px contra ~960 utiles a 1280 px. Pruebas en `dinero-listado.spec.tsx` fijan columnas y clases `hidden xl:block` / `xl:hidden`.
- E2: en `panel-efectivo.tsx` "Dar por entregada", "Deshacer", "Confirmar" y "Cancelar" salen de la cuarta columna y van dentro de la celda de su fila, en un contenedor `flex-wrap`; las dos tablas quedan en tres columnas.
- E3: `dinero-ficha.tsx` no pinta el desplegable "Destinar parte de su paga a la deuda" si `balance.debtOutstanding` es 0.
- E4: el eje de "Ganancia por semana" usa `rotuloDelEje` (valor real: 1.5k, 3k, 4.5k) en vez de redondear a miles enteros.
- E5: `CorteSimulacion` y `CutComparison` pasan a `font-heading` (Cinzel); las etiquetas "n SERVICIOS" no se encogen (`shrink-0 whitespace-nowrap`) y las cabeceras envuelven.
- E6: `codigoServicio` solo devuelve "SR-??????" cuando el id es nulo; con un id valido formatea los ultimos seis caracteres. Se atribuye al dato sembrado (obligaciones sin `serviceId`); sin cambio de codigo.
- Pendiente: no se miro en navegador (1280, 1400 y 390 px); los anchos son estimados, no medidos. Quedan otros `font-serif` fuera de este flujo (retos, KPIs, candidatas, `StatCard`).

## Cierre de los P3 de la tercera verificacion del dinero (4 de diciembre de 2026)

- F2: `Panel` (`components/erp/primitives.tsx`) envuelve su cabecera desde `sm` (`sm:flex-wrap`) y la accion tiene `sm:max-w-full`: si la barra de filtros (~700 px) no cabe junto al titulo, baja a su propia linea en vez de dejar el titulo en 0 px entre 1024 y 1279. Afecta a todos los paneles con accion, solo cuando no caben.
- F5: la pestana Servicios de la ficha (`dinero-ficha.tsx`) y la nota del KPI "Neto de la semana" (`expediente-modelo.tsx`) usan `formatearRangoDeFechas`.
- F4: `BotonResincronizar` repite `router.refresh()` dentro de una transicion nueva (tras el `await` se salia de la transicion y el boton se liberaba antes de llegar la pagina) y la accion revalida tambien `/admin` (layout). Spec nueva `boton-resincronizar.spec.tsx`.
- F6: en "Entregas registradas" (`panel-efectivo.tsx`) el origen deja de ser tercera columna y va como etiqueta bajo la fecha; la tabla pasa a dos columnas. `modo-lectura.spec.tsx` fija 3 y 2 columnas y que no exista "Origen".
- F3: la fuente (`settlements.service.ts`, `closeCashObligation`) ya estaba corregida; se anade spec en `settlements.cash-payment.spec.ts`. Revision de otros sitios que interpolan `serviceId`/`servicioId` nulo en textos (backend y frontend): el resto son logs con id no nulo, el aviso del notificador ya usa `?? 'sin servicio'`, y los enlaces y rotulos del frontend (`CashDeliveryPanel`, disciplina, transferencias, comprobantes, `codigoServicio`) ya estan protegidos. Sin cambios adicionales.
- `font-serif` restantes migrados a `font-heading`: `StatCard`, `kpi-pyramid`, `kpi-dashboard`, `challenges-client`, `CandidatasClient`. Ninguna spec dependia de la clase (la unica mencion es `cut-comparison.spec.tsx`, que afirma su ausencia). Spec nueva `stat-card.spec.tsx`.
- Sin verificar en navegador: ancho del titulo entre 1024 y 1279 px, la tabla de entregas a 1280 px, la cabecera tras "Regenerar registro" y el aspecto de Cinzel en cifras de KPIs y StatCard (mas ancha que el serif anterior; si algun KPI desborda a 390 px hay que bajar el tamano).

## Reparto de viajes a choferes: cercania y reclamo atomico (6 de diciembre de 2026)

- Orden: gana siempre el chofer elegible mas cercano. Se elimina `DRIVER_DISPATCH_RANKING_BAND_KM`. El orden y el `LIMIT 1` van en SQL (`reclamarOferta` en `services.service.ts`): tramo de 300 m (`FLOOR(distancia / 0.3)`), luego score descendente, luego distancia y por ultimo `chofer.id`. El score solo desempata dentro del mismo tramo.
- Reclamo atomico: transaccion con `pg_advisory_xact_lock` (`ADVISORY_LOCKS.tripOfferClaim`, 811_026), exclusion de choferes con otra oferta viva (`viajes.estado = 'notificado'` y `chofer_id` suyo) y un solo `UPDATE ... WHERE id AND estado = 'notificado' AND chofer_id IS NULL` que escribe chofer, `oferta_expira_en`, `choferes_notificados`, `hora_notificacion` y los contadores. SSE, push y temporizador salen despues del commit. Dos viajes repartidos con `Promise.all` quedan con choferes distintos (cubierto en `test/reparto-cercania.e2e-spec.ts`). El diagnostico (`diagnostico-de-reparto.ts`) cuenta ahora el escalon "sin otra oferta viva".
- Duracion de la oferta: `DRIVER_OFFER_TTL_SECONDS` (Joi, 15 a 600, por defecto 90) sustituye a la constante de 120 s; documentada en `backend/.env.example`.
- Ubicacion de la modelo: si falta o su `ultima_ubicacion_at` es nula o de hace mas de 15 minutos, no se reparte. Se registra el intento (el barrido reintenta cada 2 min, tope de 5), se avisa al jefe en el primero y se manda push a la modelo para abrir su portal (`dedupeKey employee:compartir_ubicacion:<viaje>`). En el regreso el cliente no tiene marca de tiempo (es un dato del servicio): solo se exige que exista. La ubicacion tecleada a mano al crear o editar una empleada (`employees.service.ts`) ahora estampa `ultima_ubicacion_at`; sigue valiendo solo 15 minutos.
- Coherencia de `disponible`: `rechazarOferta` usa `reconciliarDisponibilidad`; `reasignarChofer` deja ocupado al nuevo, libera al anterior (`liberarChoferesDe`), limpia `oferta_expira_en` y el temporizador y emite `trip_offer_released` si venia ofertado; `rechazarOfertaManual` solo apaga el temporizador si la oferta es del chofer; `changeTripTransport` emite `trip_offer_released` y limpia el vencimiento. `retryDispatch` vacia `choferes_notificados` (puede reofrecer a quien ya vencio o rechazo).
- Indice: migracion no transaccional `1900000000030-IndiceDeCalificacionesPorChofer` (`interaction_ratings (driver_id, direction)`, CONCURRENTLY). Se elimina `findAvailableDriversOrderByDistance` (sin consumidores) y su envoltorio de diagnostico; `locations.service.ts` usa `common/geo.ts`.
- Pendiente: si la modelo comparte su ubicacion despues de agotados los 5 intentos (unos 10 minutos), el jefe debe pulsar "volver a buscar". No se probo en navegador ni con varias replicas reales.

## El admin corrige todo el dinero: fase A (6 de diciembre de 2026)

Principio: una semana ya liquidada no se reescribe. Lo que se corrija despues entra como un ajuste visible en la primera semana abierta (mismo patron que la reversa de multas de `discipline.service.ts` y que `fechaDeCorteAbierto`). Toda correccion lleva motivo (10 caracteres o mas) y deja asiento.

- Migraciones (con `IF [NOT] EXISTS`, reversibles, probadas con `down` y `up` dos veces): `1900000000021` (`liquidation_audit_log.motivo`), `1900000000022` (`liquidation_records.adjustment_amount`, `adjusts_record_id`, `company_percentage_override`) y `1900000000023` (`driver_adjustments`). Se numeraron arriba de la `018` que otro implementador ocupo con el indice de calificaciones.
- Asiento: `liquidations/asiento.ts#asentar(manager, ...)` escribe en `liquidation_audit_log` con el manager de la transaccion. Lo usan liquidaciones, transporte (abonos de efectivo, `settleDriver`, `undoDriverSettlement`) y disciplina. `entityType` gana `adjustment`, `driver_settlement` y `driver_adjustment`.
- Paso 1: `deletePayment` responde 409 si el abono tiene `settlementId`; `deleteDebt` responde 409 si tiene abonos vivos del corte. Ambas rutas DELETE reciben `{ reason }` en el cuerpo (`AdminServiceReasonDto`).
- Paso 2: motivo obligatorio en `UndoSettlementDto`, `RevertCashPaymentDto`, `UpdateLiquidationRecordDto` y los DELETE. Frontend: `components/erp/confirmar-con-motivo.tsx` (formulario con motivo, error solo tras intentar confirmar) usado en `dinero-ficha`, `dinero-chofer`, `panel-deudas`, `panel-efectivo`, `liquidation-record-editor`, `corte-simulacion` y `WeeklyServiceHistory` (sin `window.prompt` ni `confirm`). `components/erp/ajuste-manual.tsx` es el formulario de ajuste con signo, para modelo y chofer.
- Paso 3: un ajuste es un registro con `adjustment_amount` distinto de cero o con `adjusts_record_id` (`esAjuste`). El calculador solo le suma `adjustment_amount` (`adjustmentsTotal`; un ajuste en contra que supera lo ganado queda en `uncoveredFines`); no cuenta como servicio. Los ajustes nacidos de un servicio guardan ademas la diferencia por campo (`liquidations/ajustes.ts`), y la conciliacion (`registro-base`, `registro-extras`, `registro-transporte-cliente`, `registro-efectivo-debido`) compara el servicio contra registro mas ajustes. `calcularAjuste` es idempotente: repetir la sincronizacion no apila ajustes. `syncOfficeRecord` respeta `company_percentage_override` y, si el registro vive en una semana cerrada, anota el ajuste en vez de reescribir. `updateRecord` en semana cerrada hace lo mismo. Ruta nueva `POST liquidations/employees/:id/adjustments` (solo admin). `Conciliacion.resincronizar` ya no se niega con semana cerrada: genera el ajuste.
- Paso 4: si el pago deja de ser efectivo la obligacion se marca `administratively_excluded` y lo ya entregado vuelve como ajuste a favor (marca `Devolucion de efectivo cobrado de mas`, idempotente). Si el importe de una obligacion pagada sube, la misma obligacion se reabre por la diferencia; si baja, el sobrante entregado se devuelve como ajuste y `obligacion-estado` lo acepta.
- Paso 8: `driver_adjustments` (importe con signo, motivo, enlace opcional a la multa que devuelve). `corteDelChofer` suma los a favor siempre y descuenta los en contra como las multas (mientras quepan). `POST transport-operations/driver-settlements/:driverId/adjustments` (solo admin). `revokeSanction` de una multa de chofer llama a `SettlementsService.devolverMultaRevocada`: si un corte pagado ya la descontó, anota un ajuste a favor (una sola vez por multa). La conciliacion `corte-chofer` cuenta los ajustes.
- Paso 10: `PATCH liquidations/employees/:id/debts/:debtId` (solo admin): importe (nunca menor que lo abonado) y descripcion con motivo; el estado se recalcula con `marcarEstadoDeuda`. UI en `panel-deudas.tsx`.
- Pendiente para la fase B: pasos 5, 6, 7 y 9 del informe; el bloqueo de `services.service.ts` (~6218-6225) para servicios con Uber; y el editor de la hoja de corte de la modelo aun no lista los ajustes con su motivo (solo suman al total y a la cuenta, fila "Ajustes"). Limitaciones conocidas: si una semana se deshace despues de existir ajustes enlazados a sus registros, la resincronizacion reescribe el registro base y esos ajustes pueden contar doble hasta revisarlos; corregir sobre un servicio con extras de tarjeta ya ajustado no arrastra los `cardExtraItems` del ajuste anterior.
- No se probo en navegador.

## El admin corrige todo: fase B, parte 1 (6 de diciembre de 2026)

Sin migraciones: `service_admin_audit.action` es `varchar(40)` sin CHECK. Toda correccion pide motivo (10 caracteres o mas, `AdminServiceReasonDto`) y deja asiento con el antes en `financial_snapshot` y el despues en `result`.

- Paso 5, correccion de servicio (`AdminServiceLifecycleService`, rutas `admin/service-control/:id/...`, solo admin y `CsrfGuard`): `POST correct` (duracion pactada en multiplos de 0.25, precio por hora, metodo de pago, descuento %, cargo de transporte, hora de inicio y de fin, duracion real), `PATCH|DELETE extras/:extraId` y `PATCH|DELETE extensions/:extensionId`. Transaccion con `pessimistic_write`; los triggers recalculan totales; la base de la modelo (`service_base_amount_snapshot`) se rehace sobre las horas que no son de extension; la comision de un extra se rehace con `calculateCardExtraSnapshot`. Despues, fuera de la transaccion: `syncOfficeRecord` (en una semana liquidada la fase A anota el ajuste) y `service_total_updated`, ambos en try/catch (un fallo del sync devuelve `sincronizado: false`). Un grupal solo admite horas reales; un servicio anulado o en la papelera no se corrige. Acciones nuevas del asiento: `corrected`, `extra_updated`, `extra_removed`, `extension_updated`, `extension_removed`, `final_state_changed`, `trip_corrected`.
- Paso 6a: `POST change-final-state`. Finalizado a cancelado reutiliza `administrativelyCancel` (asiento `voided`). Cancelado a finalizado pide hora de inicio y fin, quita la anulacion (`administrative_void_*`, `cancelado_*`), baja `excluded_from_cut` y `administratively_excluded` y deja `estado` y `estado_operativo` en finalizado; los viajes siguen cancelados. Nunca reabre a pendiente, agendado ni en curso.
- Paso 7, viajes (`corregirEstadoDeViaje`, `POST services/trips/:id/corregir-estado`): admite cualquier estado abierto, `finalizado` y `cancelado`, mas `driverPayout` y `horaFinViaje`. Un viaje cerrado solo pasa entre finalizado y cancelado; el pago y la hora solo en finalizado; el transporte externo se rechaza (tiene su camino). CHO-13: `estado-operativo-de-viaje.ts` mueve el `estado_operativo` del servicio dentro de la franja del tramo (aceptado, en camino o llegado dejan `transporte_*_asignado`; en curso deja `empleada_en_camino` o `empleada_de_regreso`) y registra `TRIP_STATE_CORRECTED`. Un viaje en un corte de chofer pagado conserva su `driver_payout` (el corte se concilia contra la suma de sus viajes) y la diferencia contra lo ya reconocido (pagado mas ajustes previos del mismo viaje, marcados `Correccion del viaje (<id>)`) va como `driver_adjustments` via `SettlementsService.createDriverAdjustment`. Si no esta pagado, se recalcula el corte pendiente con `syncDriverSettlement`.
- Paso 9: `POST group-services/services/:serviceId/payments/:paymentId/void` (solo admin): pago a `rechazado` (el trigger rehace pagado y saldo), huella liberada (el indice unico incluye rechazados), comprobante de `PAGO_REGISTRADO` a `APROBADO` con evento, asiento `pago_anulado` en `service_group_audit`. El mensaje de `markReceipt` ya no manda a una ruta inexistente.
- Expediente: `eventos.ts` describe `voided` y las acciones nuevas; el expediente del servicio devuelve el `id` de cada extra y extension.
- Interfaz: pestana "Corregir" en la ficha del servicio solo para admin (`corregir-servicio.tsx`, reutiliza `ConfirmarConMotivo`), `corregir-estado-viaje.tsx` ampliado (estados finales, pago, hora de fin) y `anular-pago-grupal.tsx` en el detalle grupal. Acciones en `lib/actions/correcciones-del-servicio.ts`.
- Pruebas: specs junto a cada archivo y `test/correcciones-admin.e2e-spec.ts` (PostgreSQL real: triggers, estados finales, extras, extensiones y pago grupal).
- Pendiente: finalizado a cancelado de un viaje que aun no esta en un corte no recalcula el corte pendiente del chofer (`recalcularCorteAbierto` es privado y `syncDriverSettlement` ignora viajes no finalizados); hace falta un metodo publico en `SettlementsService`. El pago de un grupal anulado no vuelve a poner el servicio en pendiente si ya habia arrancado. Parte 2: quitar el bloqueo de tarifa de Uber (`services.service.ts`). No se probo en navegador.

## Telegram solo para que las modelos compartan su ubicacion (7 de diciembre de 2026)

Decisiones del usuario: avisar durante toda la jornada (`usuarios.en_jornada`), no solo con viaje activo; guardar siempre las ubicaciones que llegan, tambien fuera de jornada (solo el aviso distingue la jornada); aviso por push, SSE y, como segundo canal, por el propio bot con el boton "Enviar ubicacion actual"; Telegram no es obligatorio (el reparto sigue con la ubicacion del navegador); solo empleadas, el admin desvincula desde la ficha.

- Modulo `backend/src/telegram-ubicacion/`: cliente de la Bot API con `fetch` (`TelegramApi` abstracta; http, desactivada y falsa para pruebas; nunca se registra la URL, que lleva el token), parser puro de updates, `estadoDeUbicacionTelegram` (sin_vincular, bloqueado, compartiendo, sin_compartir con motivo detenida, vencida, sin_noticias o nunca; no usa coordenadas identicas), vinculacion por codigo de un solo uso (sha256, 10 min), webhook publico con `TelegramWebhookGuard` (secreto con `timingSafeEqual`, responde 200 a todo update con secreto correcto), modo polling bajo advisory lock para local, limite de 30 updates por minuto y chat.
- Migracion `1900000000031-VinculosTelegramUbicacion`: tabla `vinculos_telegram` (una fila por empleada, `ON DELETE CASCADE`, indices unicos parciales de `chat_id` y `codigo_hash`). No guarda nombre, usuario ni telefono de Telegram.
- Rutas: `GET|DELETE employee-portal/telegram`, `POST employee-portal/telegram/codigo` (5 por minuto), `DELETE employees/:id/telegram` (admin), `POST telegram/webhook` (publica). `EmployeesService.findOne` devuelve `ubicacionTelegram`.
- Ubicacion: `LocationsService.registrarEmpleadaPorTelegram` reutiliza `registrarSujeto` (clave `tg:<chat>`): misma espera de 60 s o 50 m, mismo evento al mapa y misma marca `ultima_ubicacion_at`. El reparto no cambia (15 minutos); solo se actualizo el comentario de `ubicacion-fresca.ts`. Cada UPDATE lleva guarda de orden por `ultima_marca_telegram`: una edicion vieja que llega tarde se descarta.
- Aviso: `TelegramAvisoScheduler` (cada 60 s, advisory lock `telegramUbicacionAviso` 811_027; `telegramPolling` es 811_028). Candidata = vinculada, bot no bloqueado, usuario activo y en jornada, con `ultima_ubicacion_at` nula o mas vieja que `TELEGRAM_UBICACION_SILENCIO_MIN`. El reclamo es un UPDATE atomico que respeta el reaviso y el maximo de 3 por episodio; el episodio se reinicia cuando llega una ubicacion por cualquier via despues del ultimo aviso. Salidas: push nivel 1 (tag `ubicacion-modelo`), SSE a la modelo, SSE al jefe solo en el primer aviso (`EMPLOYEE_TELEGRAM_UBICACION`) y mensaje del bot con boton de ubicacion. El aviso del reparto (`esperarUbicacionDeLaModelo`) usa el mismo tag y su motivo dice cuando la modelo dejo de compartir en Telegram.
- Interfaz: `UbicacionPorTelegram` (cuatro estados) antes de `ServicioAhora` en el portal y en `/empleada/servicio`; `CompartirUbicacion` del navegador queda debajo como alternativa; desvincular en `/empleada/ajustes`; dato "Ubicacion por Telegram" y boton de desvincular (solo admin) en el expediente de la modelo.
- Variables: `TELEGRAM_MODO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_UBICACION_SILENCIO_MIN` (3 a 14, por defecto 10) y `TELEGRAM_UBICACION_REAVISO_MIN` (por defecto 10); en `app.module.ts` y `backend/.env.example`.
- Aprendido: `dataSource.query` con `UPDATE` o `DELETE` ... `RETURNING` devuelve `[filas, cantidad]`, no la lista (los mocks de los specs lo ocultaron hasta el e2e); se normaliza con `filasDeEscritura`.
- Pruebas: specs junto a cada archivo y `test/telegram-ubicacion.e2e-spec.ts` (PostgreSQL real, Bot API falsa: vinculacion por /start, ubicacion en vivo por HTTP con secreto que actualiza `ultima_ubicacion_at` y el reparto la usa, chat no vinculado sin efecto, edicion vieja descartada, avisos en jornada y ninguno fuera, enfriamiento, maximo y reinicio de episodio).
- Pendiente (nada se probo con un bot real): confirmar el formato real de los updates de una ubicacion en vivo, en especial que la edicion final al detenerla llega sin `live_period` (si no, `detenida` nunca se detecta y solo queda `vencida` o `sin_noticias`); calibrar silencio y reaviso; una modelo parada con la ubicacion en vivo puede dejar de mandar ediciones y recibir el aviso aunque siga compartiendo (el boton "Enviar ubicacion actual" es el remedio).


## Moteles y hoteles: cargo de transporte y veto

- Migracion `1900000000032-VetoYCargoEnLugares`: `preset_service_locations` gana `transport_charge` (numeric 12,2, default 0), `vetoed`, `vetoed_reason` y `vetoed_at`, con indice parcial de vetados. El default conserva el comportamiento anterior (sin cargo).
- `TransportOperationsService`: `activeLocations()` excluye vetados; `lugarElegible(id)` lee de base y responde 400 claro si el lugar esta vetado, inactivo o no existe; `vetarLugar` y `quitarVetoDeLugar` (admin, motivo de 10 a 240 caracteres) invalidan el cache. No hay bitacora de configuracion: el motivo y la fecha quedan en la fila y el actor en el log.
- Servicios: `create` toma el cargo del lugar si no llega `customerTransportCharge`; `reserveNext` (por donde pasa el chat de reserva) valida el lugar; `cambiarUbicacion` aplica el cargo del lugar nuevo; el servicio grupal cobra el cargo del lugar por vehiculo y rechaza vetados. El pago del chofer sigue en 60 para lugares predefinidos.
- Chat de reserva: el prompt lista cada lugar con su cargo y `fijarMotel` fija ese cargo.
- Panel: `components/admin/lugares-preestablecidos.tsx` (cargo, insignia, filtro, vetar/quitar con `ConfirmarConMotivo`); el cargo se edita en el modal de la ubicacion.
- Carga: `backend/src/scripts/sembrar-moteles.ts` (`pnpm db:moteles -- --archivo=... [--dry-run]`), formato en el propio archivo y ejemplo en `src/scripts/datos/moteles.ejemplo.json`.
- Pendiente: `manual-services` guarda la ubicacion como texto libre, sin id de lugar, por lo que no puede validar el veto (solo la lista que sugiere ya excluye vetados).

## Auditor: reportes, quejas y calificaciones (solo lectura)

El auditor ve ahora, ademas de dinero y cuenta, todo lo de reportes, quejas y calificaciones del sistema. Sigue siendo solo lectura en las tres capas de la decision del rol (`RolesGuard`, `SoloLecturaDelAuditor`, servicios).

- Backend, lecturas abiertas al auditor: `employee-reports` (listado, `dashboard-summary`, `tolerance`, `:id`, `:id/history`); `discipline` (`reports`, `dossiers/:tipo/:id`, `sanctions`, `appeals`, `cases/:servicioId`, `ratings/employee/:id` y `/history`). Nuevas, para admin y auditor: `GET discipline/ratings` (todas las calificaciones de los cuatro sentidos, con nombre de quien califica y quien recibe, filtros por sentido, persona, estado de apelacion y estrellas, paginado) y `GET discipline/ratings/overview` (promedio por persona y sentido, con las mismas exclusiones del expediente: apelaciones pendientes y anuladas no pesan).
- Ninguna escritura nombra al auditor: tomar, asignar, prioridad, notas, resolver, descartar, cerrar reporte, sancionar, revocar y resolver apelacion siguen `@Roles('admin')` o `admin, jefe`. `auth/auditor-solo-lectura.spec.ts` fija por nombre las lecturas abiertas, exige que ninguna otra ruta de esos dos controllers lo nombre y comprueba que `RolesGuard` lo niega en cada escritura.
- Datos que NO recibe: los reportes de modelos salen recortados (`employee-reports/vista-del-auditor.ts`): solo `{id, nombre}` de cliente y chofer, `{id, nombreArtistico}` de la modelo, servicio reducido a estado, calificacion y prorrogas, sin cuenta del admin responsable ni correo de quien actuo en el historial (solo su rol). El caso de servicio no lleva `jefeEmail`. Los reportes de conducta, sanciones y el expediente llevan el nombre resuelto de la persona (empleada por nombre artistico) y nunca el de jefes/admin (`boss` queda sin nombre). No se abre el filtro por jefe del listado de reportes.
- GET con efectos secundarios: `listSanctions` caduca suspensiones (devuelve la disponibilidad a la persona). Para el auditor no se ejecuta; el estado "vencida" se deduce de la fecha al responder, sin escribir.
- Fuera, a proposito: interceptor y chats (contenido privado de clientes), alertas de sentimiento (la tabla `alertas_clientes` no tiene lector ni escritor desde que salio Telegram y la pantalla del admin es un esqueleto: la pestana del auditor lo dice), incidencias (no existe una entidad propia; el mapa en vivo es operacion).
- Frontend: `/auditor` es ahora una portada con cuatro accesos; `/auditor/reportes` (+ `caso/[servicioId]`), `/auditor/quejas` (pestanas clientes, sanciones, apelaciones, alertas), `/auditor/calificaciones` (+ `[tipo]/[id]`, expediente). Menu de 5 entradas (barra inferior movil en 5 columnas). Se reutilizan `ReportsDashboard` (rol `auditor`, `initialFilters`, `title`) y `CasoDelServicioPanel` (`soloLectura`); las listas nuevas (`components/auditor/listas-de-auditoria.tsx`, `expediente-de-lectura.tsx`) usan enlace estirado hacia rutas del auditor. `DisciplinaClient` no se reutiliza: mezcla veinte acciones con sus enlaces al admin y se prefirio no bifurcarlo.
- Pruebas: specs de backend (`discipline/lectura-del-auditor.spec.ts`, `employee-reports/vista-del-auditor.spec.ts`, invariante ampliado), specs de componentes (listas, caso, dashboard, portada con barrido que prohibe `/admin/` en lo nuevo), `middleware.spec.ts` y e2e contra Postgres real `test/auditor-lecturas.e2e-spec.ts` (llama a los servicios con un actor auditor; no pasa por HTTP).
- Pendiente: la fila de `ReportsDashboard` abre una hoja lateral (no una ruta); `DisciplinaClient` y la ficha del admin no se tocaron; sin verificar en navegador ni a 390 px; sin e2e HTTP del auditor (login y cookies).


## Cobro de transporte por cercania a un lugar registrado

- Regla: un pin normal del cliente que cae dentro del radio de un lugar registrado se cobra como ese lugar (su `transport_charge`). Radio por lugar (`radius_m`, 0 a 2000, default 200; 0 lo apaga). Prioridad: lugar cercano, luego zona con precio, luego cargo fijo externo. Con varios en rango gana el mas cercano (desempate por id). Solo cuentan lugares activos y no vetados.
- Migracion `1900000000033-CobroPorCercaniaALugares` (reversible, probada up/down/up): `radius_m` con CHECK; en `servicios`, snapshots nullable `cobrado_como_lugar_id/nombre/distancia_m` y `cerca_de_vetado_id/nombre/distancia_m/aprobado_at/aprobado_por` (sin llave foranea: el expediente sigue diciendo "Cobrado como: Motel X (a N m)" aunque el lugar cambie); funcion `lugares_cercanos(lat, lng)` (Heavy DB, usa `calcular_distancia_haversine`) que devuelve el activo no vetado mas cercano en su radio y, aparte, el vetado mas cercano en el suyo. No se creo indice espacial: la tabla tiene decenas de filas y se lee de una pasada.
- Backend: `transport-operations/cobro-por-cercania.ts` (seleccion pura, `camposDeCercania`); `cargoDeTransporte` devuelve `{precio, zona, lugar, cercaDeVetado}` (sin cache a proposito: un veto o un radio nuevo aplican en el acto; si la medicion falla se cobra como siempre y se registra el error). El cache de `activeLocations()` ya se invalida al editar.
- Decision sobre el lugar VETADO cercano: gana el vetado si esta mas cerca que el activo (o a igual distancia, para que lo mire una persona). No se rechaza solo. Se reutiliza la maquinaria del jefe: el servicio queda `pendiente` con `cerca_de_vetado_*`; la advertencia sale en la tarjeta del jefe, en el dialogo de aceptar y en el expediente; `ofrecerAEmpleada` y `aceptar` responden 409 hasta que el jefe confirme (`confirmarUbicacionVetada: true`), y entonces dejan `aprobado_at/por`. Aprobar no cambia el cargo (queda la tarifa externa normal, zona o fijo). Rechazar es el rechazo de siempre (`rechazar`, con aviso al cliente); el dialogo ofrece "Rechazar servicio". En el chat web el estado guarda `cercaDeVetado`/`cobradoComo`; el borrador los lleva en `metadata`; `POST staff/conversations/:id/accept` acepta `{confirmarUbicacionVetada}` y responde 409 sin ella; la bandeja expone `ubicacionCercaDeVetado`, `cobradoComo` y el motivo de atencion `ubicacion_vetada`. Al aceptar el borrador el servicio nace ya aprobado (el jefe confirmo al aceptar).
- Al cliente: el resumen de reserva anade "debe confirmarla un coordinador antes de agendar" sin decir el motivo; el prompt (`prompts.ts`) contempla `ubicacionPorConfirmar` y `ubicacionCobradaComo` (informa el cargo del lugar equivalente). Snapshots del prompt actualizados con dos variantes nuevas; `ai-guardrails.ts` no cambia (no valida montos ni lugares).
- Pago al chofer (`driverPayoutFor`, viaje de grupo y servicio grupal): un servicio con `cobrado_como_lugar_id` paga la tarifa fija de 60 igual que un lugar registrado, porque el destino es el mismo. Sin esto un pin junto a un motel local (cargo 0) dejaba al chofer en 0 y uno junto a un motel con cargo le pagaba la mitad de ese cargo por el mismo viaje. Un pin junto a un vetado aprobado paga como externo (mitad del cargo).
- Se corrigio de paso un hueco: `aceptarBorradorDeReserva` no pasaba `customerTransportCharge` al servicio (el cargo cotizado en el chat se perdia); ahora lo lee de `metadata` junto con las anotaciones de cercania.
- Servicio grupal: un pin en el radio de un lugar cobra como ese lugar; junto a un vetado ya no se rechaza (ver "Grupales junto a un vetado" abajo).
- Panel admin: campo "Radio de cobro por cercania (metros)" con ayuda en el formulario del lugar (200 por defecto, validado 0 a 2000) e insignia en el listado.
- Pruebas: specs de seleccion, `cargoDeTransporte`, `create`, `cambiarUbicacion`, `ofrecerAEmpleada`/`aceptar`, booking, aceptacion de borrador, bandeja y aceptar del staff, pago al chofer; specs de frontend del dialogo, del helper y del formulario; e2e `test/cobro-por-cercania.e2e-spec.ts` contra PostgreSQL real (funcion SQL, radio por lugar, radio 0, empate, vetado, activo mas cercano, CHECK, servicio completo hasta la aprobacion y el rechazo).
- Pendiente: `manual-services` sigue sin cobrar por cercania (guarda texto libre y cargo 0); sin verificar en navegador ni a 390 px; la advertencia de la ficha de la conversacion web depende de que el estado de la conversacion lo lleve, asi que borradores creados antes de esta version no la muestran; el CHECK de `radius_m` hace que un valor fuera de rango en una carga masiva falle con error de base y no con 400 (el DTO lo valida en el panel).

### Grupales junto a un vetado y moteles en servicios manuales

- Grupales: `confirmQuote` ya no rechaza un pin junto a un vetado. Crea el servicio `pendiente` con `cerca_de_vetado_*` (tarifa externa por vehiculo, no el cargo del vetado), avisa al jefe (SSE `group_location_needs_approval` y push) y la cotizacion al cliente en el chat web agrega "Un coordinador debe confirmar la ubicacion antes de agendar el servicio" sin mencionar el veto. En el grupal "aceptar" es `start`: `POST group-services/services/:id/start` acepta `{confirmarUbicacionVetada}` y responde 409 sin ella; con ella deja `cerca_de_vetado_aprobado_at/por`. Rechazar es cancelar el servicio (`cancelService`), con un boton "Rechazar servicio" en el organizador. UI: `GroupServiceOrganizer` (`ActiveGroupEditor`) reutiliza `AvisoDeCercania` y la casilla de aprobacion del dialogo de aceptar individual. Mientras la ubicacion este por aprobar el backend responde 409 a `registerPayment`, a aprobar un comprobante (`reviewReceipt`; rechazarlo y cancelar siguen permitidos), a confirmar el CEP de un grupal (`confirmReceiptWithCep`) y a que el cliente suba un comprobante por el chat (sin mencionar el veto). Aprobar la ubicacion es un paso aparte de `start`: `POST group-services/services/:id/aprobar-ubicacion` (jefe/admin, auditoria `ubicacion_aprobada`, SSE `group_location_approved`) funciona con saldo pendiente, asi un grupo por transferencia aprueba, paga y luego inicia sin quedar atrapado; `start` sigue aceptando `confirmarUbicacionVetada`. UI: boton "Aprobar ubicacion" y aviso "Ubicacion pendiente de aprobacion" en el organizador, y Evidencias (`ubicacionPorAprobar` en el item) deshabilita aprobar/confirmar/aplicar.
- Manuales: migracion `1900000000034-LugarElegidoEnServiciosManuales` (reversible): en `solicitudes_servicio_manual`, `preset_location_id` (FK `ON DELETE SET NULL`) y snapshots de nombre, direccion, lat y lng. `GET manual-services/opciones` (rol empleada) devuelve `lugares` (id, nombre, direccion, transportCharge; solo activos y no vetados) en lugar de `ubicaciones`. `crear` valida con `lugarElegible` (400 si vetado, apagado o inexistente); `ubicacion` queda como "Nombre (direccion)". `aprobar` de un inmediato revalida el lugar (un veto posterior corta la aprobacion con 400). El servicio nace con `preset_location_id`, snapshots y las coordenadas del lugar (antes la ultima posicion de la empleada). El cargo de transporte NO cambia: el manual no tenia concepto de cargo (el monto lo declara la empleada y `customer_transport_charge` queda en 0); el cargo del lugar solo se muestra en el selector. UI: `components/empleada/selector-de-lugar.tsx` (buscador y lista tactil) en `SolicitarServicio`, con el texto libre separado en "Otra ubicacion"; el listado admin marca "Motel de la lista".
- Pruebas: `group-services.ubicacion-vetada.spec.ts`, `manual-services.service.spec.ts`, `selector-de-lugar.spec.tsx`, `iniciar-grupo-vetado.spec.tsx`; e2e `grupal-ubicacion-vetada` y `servicio-manual-lugar`.
- Pendiente: sin verificar en navegador ni a 390 px; el cobro por cercania sigue sin aplicarse a manuales; la migracion 034 no se probo up/down/up a mano (la suite e2e la aplica una vez).


## Detener la busqueda de chofer y servicios por aceptar en el Centro de Mando

- Busqueda detenida: el jefe del servicio o el admin pueden parar a mano el reparto de un viaje (`POST services/trips/:tripId/stop-dispatch`, motivo opcional de 200 caracteres; el auditor no entra, la ruta cae bajo `@Roles('admin','jefe')`). Migracion `1900000000043-DetenerBusquedaDeChofer` (reversible, `IF [NOT] EXISTS`): `viajes.reparto_detenido_at/por/por_nombre/motivo`. El viaje sigue `notificado` y sin chofer; NO cancela viaje ni servicio. Suelta la oferta viva en una transaccion bajo el mismo advisory lock que `reclamarOferta` (`ADVISORY_LOCKS.tripOfferClaim`), limpia `oferta_expira_en`, apaga el temporizador y emite `trip_offer_released` al chofer y `trip_search_stopped` a jefes/admin. Con un chofer que ya acepto (estado distinto de `notificado`) responde 409. Rastro: evento de operacion `TRIP_SEARCH_STOPPED` / `TRIP_SEARCH_RESUMED`.
- La marca se respeta en `dispatchViaje` (lo corta, asi tambien el temporizador y un rechazo tardio), en `reclamarOferta` (condicion en SQL) y en `sweepUnassignedDispatches`. `repartoAgotado` ya no cuenta un viaje detenido. "Volver a buscar" es el mismo `retry-dispatch` de siempre: ahora tambien reanuda un viaje detenido (quita la marca, reinicia contadores y reparte). Cambiar a Uber (`changeTripTransport`) y reasignar a mano (`reasignarChofer`) tambien levantan la marca. La disponibilidad del chofer no se toca porque una oferta no lo ocupa (`disponible` baja solo al aceptar); soltarla ya lo deja libre.
- UI: `components/erp/detener-busqueda-chofer.tsx` (confirmacion corta con motivo opcional; estado detenido con "Busqueda detenida por X a las HH:mm", Volver a buscar y Cambiar a Uber). Montado en `TripCard` de `TeamOperations` (panel del jefe) y, por `busqueda-de-chofer-admin.tsx`, en la tabla de viajes del expediente `servicio-detalle` (admin), junto a "Otro chofer" (asignacion manual). El panel del jefe no tiene asignacion manual de chofer; no se invento.
- Servicios por aceptar: `GET services/por-aceptar` (admin y jefe; el jefe solo ve los suyos; una sola consulta con joins a cliente y modelo, 50 maximo, el mas antiguo primero). Cuentan los servicios en estado `pendiente` sin borrar, individuales (con Aceptar/Rechazar) y grupales (solo abrir, se inician desde su organizador). Las solicitudes de servicio manual viven en otra tabla y se muestran como una linea con su conteo. Los borradores del chat web no cuentan: aun no son servicio. Bloque `components/erp/servicios-por-aceptar.tsx` al inicio de `/admin/dashboard`, fuera del tablero personalizable (no se oculta ni reordena), vacio si no hay nada. Tarjeta grande clicable al expediente (enlace estirado), urgencia por espera (5 y 15 minutos), casilla obligatoria para ubicacion cerca de un vetado, rechazo con confirmacion (hoy el backend no pide motivo). En vivo por el canal de jefes (`useJefeRealtime`) con refresco unico y contador en el titulo de la pestana.
- Pendiente: no hay infraestructura de sonido ni vibracion en los paneles, asi que no se agrego; la insignia en el menu lateral no se hizo porque vive en los layouts, que otro trabajo tiene abiertos; el panel del jefe no tiene el bloque de servicios por aceptar en cabecera (ya tiene su flujo en `TeamOperations`); `/admin/transport` y `operacion-client` no ofrecen detener busqueda; sin verificar en navegador ni a 390 px; la migracion 043 se aplico en e2e pero no se probo `down` a mano.

## Baja de personas en lugar de borrados que fallan, y aviso para activar notificaciones

### Baja de choferes, modelos y jefes

- Antes `DELETE /drivers/:id`, `/employees/:id` y `/users/:id` borraban directo y, con historial, la base lanzaba un error de clave foranea que el panel mostraba crudo. Ahora las tres rutas terminan en `StaffDepartureService` (`backend/src/staff-departure/`, modulo propio para no crear ciclos con users, employees y drivers). Solo admin (`@Roles('admin')` en el metodo), con `{ motivo }` obligatorio (minimo 10 caracteres, `MotivoDeBajaDto`), y `POST .../reactivar` con el mismo cuerpo. Se quitaron `remove` de `DriversService`, `EmployeesService` y `UsersService`.
- Respuesta unica: `{ resultado: 'eliminado' | 'baja', mensaje, historial[], deleted, persona }` (y `resultado: 'reactivada'` al reactivar). El mensaje sale en español sin mencionar claves foraneas.
- Deteccion del historial (decision): se consulta `pg_constraint` por todas las claves foraneas de una columna que apuntan a `usuarios`, `empleadas` y `choferes` y se cuenta si la persona tiene filas en cada una (un `UNION ALL`). Una lista a mano se queda corta con cada tabla nueva; el catalogo no. Las FK `ON DELETE CASCADE` cuentan como datos propios (sesiones, preferencias, push, fotos, turnos) salvo `solicitudes_servicio_manual.empleada_id` (son servicios); las `SET NULL`/`RESTRICT` cuentan como historial salvo la lista `NO_ES_HISTORIAL` (jefe asignado de una modelo, ajustes `updated_by`). Dos huecos que el catalogo no ve: las referencias polimorficas sin FK (`disciplinary_sanctions` y `conduct_reports` por `subject_id`, cubiertas aparte) y, como red final, el propio `DELETE` dentro de un `SAVEPOINT`: si la base responde 23503 se cae a la baja. Se descarto capturar solo el 23503 porque las FK `SET NULL` dejarian borrar a un jefe y borrar su atribucion en pagos, validaciones y auditorias sin avisar.
- Antes del borrado real se limpia lo no historico en la misma transaccion (`push_notification_events`, `historial_de_ubicacion`; el resto cae por cascada) y las fotos de R2 se borran despues del commit.
- Que es "de baja": migracion `1900000000042-BajaDePersonas` (reversible, `IF [NOT] EXISTS`) agrega `usuarios.dado_de_baja_at` y `dado_de_baja_motivo`, y crea `bajas_de_personas` (bitacora de eliminacion, baja y reactivacion con motivo y actor; sin FK a la persona para sobrevivir al borrado). La baja es `activo = false` (lo que ya respetan login, JWT, refresh, catalogo publico, chat web, reparto de choferes, seleccion de jefe y asignacion de servicios) mas `disponible = false`, `en_jornada = false` (en usuario, modelo y chofer), `auth_sessions` revocadas y suscripciones push borradas. No se toca ningun servicio, viaje, corte, deuda ni sancion. Reactivar vuelve `activo = true` y limpia la marca; la persona sigue sin disponibilidad hasta que abra su jornada, y las modelos conservan su `catalogo_activo` previo.
- Bloqueos (409 con cuantos y cuales, ids cortos y estado): servicios `pendiente`/`agendado`/`en_curso` como jefe, modelo o participante, solicitudes grupales abiertas del jefe, solicitudes de servicio manual pendientes, viajes activos del chofer y ofertas de viaje abiertas no vencidas. Tambien: no quitarse a uno mismo y no quitar al ultimo administrador activo.
- Panel: `QuitarOReactivarPersona` (dialogo con `ConfirmarConMotivo`; muestra el 409 en el mismo dialogo), `EstadoDeBaja` ("Dada de baja" con fecha) y `BandaDeBaja` en las fichas de modelo y chofer (reactivar solo para admin). Server actions `quitarPersonaAction` y `reactivarPersonaAction` (`lib/actions/baja-de-personas.ts`); se retiraron `deleteChoferAction`, `deleteJefeAction` y `deleteModeloAction`. Los tres tableros (`ChoferesDashboard`, `JefesDashboard`, `ModelosDashboard`) usan el mismo componente.
- Pruebas: `staff-departure.service.spec.ts`, e2e `test/baja-de-personas.e2e-spec.ts` (borrado sin historial, baja que conserva servicio y corte, sancion sin FK, reactivar, 409 por servicio y viaje abiertos, jefe con y sin historial); specs de frontend de la accion, el dialogo, el estado y la banda; `auth/auditor-solo-lectura.spec.ts` sigue verde.
- Pendiente: no hay banda de baja en la ficha del jefe (`/admin/jefes/[id]`), solo en la lista; las referencias sin FK ni `subject_id` (por ejemplo mensajes de chat por id suelto) quedan huerfanas al borrar, como antes; los choferes dados de baja no se quitan de turnos futuros ya asignados; sin verificar en navegador ni a 390 px; la migracion 035 no se probo `down` a mano.

### Aviso para activar notificaciones al entrar

- La logica de AvisosPush paso a `hooks/useAvisosPush.ts` (estado, `activar` en un toque, `desactivar`, `enviarPrueba`); `AvisosPush` (pagina de avisos) y la tarjeta nueva lo usan, sin codigo duplicado. Si el `PwaProvider` no calcula capacidades (solo lo hace en las rutas del personal) el hook las lee del navegador, asi funciona tambien en el auditor y en el area del cliente.
- `components/pwa/TarjetaActivarAvisos.tsx`: tarjeta sobria dorada y negra, en el flujo de la pagina (no fija, para no tapar la barra inferior de los paneles). Estados: sin activar (boton "Activar notificaciones" que pide permiso, suscribe y registra el dispositivo), denegado (como habilitarlo en los ajustes del sitio), iPhone sin instalar (pasos de instalacion) y nada si no hay soporte o ya esta activo. El permiso nunca se pide al cargar. Al cerrarla se guarda en `localStorage` (con try/catch) el id de la sesion del navegador (`sessionStorage`): no vuelve en esa sesion y si en la siguiente mientras siga sin activar.
- `components/pwa/AvisoDeNotificaciones.tsx` (server) resuelve la sesion con `getCurrentUser` y no pinta nada sin ella. Montado en los layouts de admin, jefe, auditor, empleada, chofer, chats, cuenta y feed; no en el layout raiz, porque leer cookies alli volveria dinamico el catalogo publico. Los layouts del cliente ahora incluyen `ToasterDelPanel` para ver los avisos del flujo.
- Pruebas: `TarjetaActivarAvisos.spec.tsx` (cada estado, descarte por sesion, almacenamiento que falla, activacion en un toque, area segura) y `AvisoDeNotificaciones.spec.tsx` (sin sesion, y cada rol).
- Pendiente: sin verificar en navegador real ni en iPhone; en las paginas del portal de empleada y chofer que no montan su propio `ToasterDelPanel` el toast de error de la activacion no se veria (el estado de la tarjeta si cambia).

## Reinicio de la base de datos para empezar de cero en produccion

- Script `backend/src/scripts/reiniciar-base-datos.ts` (CLI) y `reiniciar-base-datos.plan.ts` (logica pura: lista blanca, grafo, SQL, salvaguardas). Scripts `db:reset:ensayo` (build + ensayo) y `db:reset:prod` (contenedor ya compilado). Procedimiento en el README, seccion "Reiniciar la base de datos". No modifica `limpiar-base-datos.ts`.
- Lista blanca: se conserva `admin`, `auditor` y `cliente` de `usuarios`; `clientes` solo si tiene usuario de acceso; `auth_sessions`, `verificaciones_correo` y `verificaciones_telefono` de las cuentas conservadas; `user_preferences` solo de admin y auditor; configuracion entera (`preset_service_locations`, `zonas_tarifa`, `transport_settings`, `authorized_bank_accounts`, `employee_regulations`, `regulation_questions`, `regulation_options`, `screening_questions`) mas `liquidation_settings` y `loyalty_tiers` (decision de sistema, no pedida). Todo lo demas, incluidas tablas futuras, se borra; `migrations` y `typeorm_*` jamas.
- Borrado: DELETE en orden topologico calculado de `pg_constraint`, una transaccion, `LOCK TABLE` y advisory lock `ADVISORY_LOCKS.reinicioDeBase` (811_029). Los filtros usan `IS NOT TRUE` para que un predicado NULL (cliente sin usuario) no salve una fila. Columnas anuladas hoy: `liquidation_settings.updated_by_user_id`, `transport_settings.updated_by_user_id` (solo filas que apuntan a un usuario borrado); aborta si una tabla conservada apunta a filas que se borran por una columna NOT NULL. Ciclos: se rompen anulando, de uno en uno y de forma determinista, una FK anulable dentro del componente fuertemente conexo; sin FK anulable es error y no se ejecuta. Autorreferencias RESTRICT (`liquidation_records.adjusts_record_id`) se anulan antes de borrar. El esquema real no tiene ciclos entre tablas distintas.
- Verifica antes del COMMIT (y revierte si algo no cuadra): mismas cuentas conservadas por id, conteo y huella de la configuracion, filtradas con lo esperado, resto en cero, secuencias reiniciadas, al menos un admin y un auditor activos.
- Secuencias: solo `realtime_outbox_id_seq` se reinicia. No hay folios globales (el folio sale del id; `prorrogas.numero_prorroga` es por servicio).
- Pruebas: `reiniciar-base-datos.plan.spec.ts` (clasificacion, orden, ciclos, FKs conservadas a borradas, salvaguardas) y e2e `test/reinicio-base-datos.e2e-spec.ts` (siembra la demo en ~50 tablas mas cuentas, tablas con ciclo y autorreferencia; ensayo sin cambios, salvaguardas, abortos, rollback por fallo a mitad, ejecucion, idempotencia y creacion de modelo y servicio despues).
- Pendiente / no cubierto: los archivos de R2 (`modelos/`, `posts/`, `evidencias/`, `chat/`) quedan huerfanos y se limpian aparte; no se ejecuto contra una base real ni se probo `pg_dump`/restauracion del procedimiento; el host remoto solo se cubre con pruebas unitarias; los clientes sin cuenta de acceso se borran (por decision de diseno) y conviene revisarlos en el ensayo.


## Tutorial de primer inicio de sesion (chofer, empleada y jefe)

- Ajuste `tutorial_portal` en `user_preferences` (sin migracion): `PREFERENCE_KEYS` acepta la clave y `user-preferences/tutorial-portal.ts` valida la forma en `set`. Formato: mapa por rol `{ chofer | empleada | jefe: { version: entero 1..999, como: 'completado' | 'omitido', en: ISO } }`. El `PUT` reemplaza el valor completo, asi que el cliente fusiona con lo ya guardado. Pruebas en `user-preferences.service.spec.ts` (clave aceptada, desconocida, forma invalida, tope de 16 KB).
- Version: `VERSION_DEL_TUTORIAL` en `catalogo-cs/lib/tutorial-portal.ts` (hoy 1 por rol). Omitir cuenta como visto; al subir la version de un rol se repite el recorrido completo. La version 1 se muestra una vez a todo el personal actual. Admin, auditor y cliente nunca lo ven; sin vista previa para admin (el admin que entra a `/jefe` queda fuera: el layout solo monta el proveedor si el rol es `jefe`).
- Contrato `useTurnoDePrimerUsoLibre(): boolean` (`components/tutorial/TurnoDePrimerUso.tsx`): sin proveedor devuelve `true`; con proveedor es `true` cuando ya se vio la version vigente, cuando el tutorial se cierra u omite, o cuando la consulta falla o tarda mas de 4 s. `TarjetaActivarAvisos` solo se pinta con el turno libre, asi el aviso de notificaciones va despues del tutorial. Los layouts de chofer, empleada y jefe montan el aviso DENTRO del proveedor.
- Apertura: un unico GET en el cliente al montar (no en el servidor: `ActualizarEnVivo` refresca con cada evento). Solo se abre en la pantalla de inicio del rol (`/chofer/portal`, `/empleada/portal`, `/jefe`) cuando existe el marcador `data-tutorial-portal='<rol>'` (no sobre `PortalNoDisponible` ni durante la carga), sin `seccion` en la URL y sin otro `[aria-modal="true"]`. Al cerrar, la tarjeta se cierra en el acto y luego se hace el `PUT` fusionado; si falla queda el respaldo `localStorage['cs-tutorial:<userId>']`, y en el siguiente montaje, si el servidor dice "no visto" pero el respaldo dice visto, no se abre y se reintenta el `PUT` en silencio.
- Recorrido: `components/tutorial/RecorridoDelPortal.tsx` (carga diferida con `next/dynamic`): dialogo modal, foco dorado sobre el elemento `data-tutorial` (la primera ancla visible; se vuelve a medir con resize, scroll y ResizeObserver), esquema con iconos si no hay ancla, `Paso n de m` con `aria-live`, Anterior, Siguiente o Terminar y Omitir (Esc omite; pulsar el fondo no hace nada). Contenido en `components/tutorial/pasos.ts` (6 pasos de chofer, 7 de empleada, 7 de jefe; lista cerrada de anclas).
- Volver a verlo: `VerTutorialDeNuevo` en los ajustes de chofer, empleada y jefe (solo si el rol coincide); enlaza a `<inicio>?tutorial=1`, que el proveedor lee de `window.location.search` y limpia con `router.replace`. Repetirlo no cambia lo guardado.
- Anclas anadidas (solo atributos `data-tutorial`): `DriverPortalView`, `EmployeePortalView`, `SolicitarServicio`, `BotonCanal`, `TodayHeader`, `SelectorDeBandeja` y `JefeLayoutClient`. En el texto del jefe no se menciona el bloque de servicios por aceptar del Centro de Mando: es solo del admin. Se corrigio el comentario de `ServicioAhora` (si muestra la confirmacion de la modelo) y la nota de `CLAUDE.md` sobre la suite del frontend.
- Pruebas: `lib/tutorial-portal.spec.ts`, `components/tutorial/{pasos,RecorridoDelPortal,TurnoDePrimerUso}.spec.tsx`, el caso de espera en `TarjetaActivarAvisos.spec.tsx` y `e2e/tutorial-jefe.spec.ts` (390 px; el doble de la API responde "pendiente" con la cookie `fixture-tutorial-pendiente`).
- Pendiente: sin probar con chofer ni empleada en navegador real (solo el jefe en el e2e con doble de API) ni en iPhone; mientras el tutorial siga pendiente el aviso de notificaciones tampoco se muestra en las demas pantallas del rol, solo despues de verlo en el inicio.

## Comprobantes duplicados en silencio

Una clave de rastreo ya usada ya no rechaza el comprobante ni avisa al cliente:
el analisis responde igual que con uno normal, pero el comprobante queda en
`DUPLICADO_POR_REVISAR` (ningun flujo de pago lo reconoce) y se abre un
incidente en `receipt_duplicate_incidents` (migracion 1900000000044). Jefe y
admin lo resuelven en `/jefe/duplicados` y `/admin/duplicados` (aprobar libera
al flujo normal, descartar lo marca `DUPLICADO`); el aviso sale por SSE
(`receipt.duplicate.detected`) y hay un bloque en ambos layouts. Bloquear al
cliente reutiliza `POST /clients/:id/bloqueo`; el historial va en la ficha del
cliente. El auditor lee por API (`GET /receipt-duplicates`).
Pendiente: pantalla de lectura para el auditor, enlace de historial en la barra
movil del jefe, y una prueba contra Postgres real de las consultas SQL.

## Acceso exclusivo de clientes: fase A (8 de diciembre de 2026)

Interruptor global (apagado por defecto), cuatro estados por cliente y otorgamiento uno por uno por el admin. Sin invitaciones ni reglas automaticas (fases B y C).

- Decisiones del usuario: al encender se conservan todos los clientes actuales (concedidos, origen `historico`); modo exclusivo = lista de espera abierta con revision el mismo dia; solo el admin concede, rechaza o revoca (motivo obligatorio, bitacora con quien y cuando), el jefe ve el estado y el auditor lee estados y bitacora; revocar con un servicio pendiente, agendado o en curso responde 409 `SERVICIO_EN_CURSO` salvo `confirmarServicioEnCurso`; un codigo de referido valido deja la cuenta en espera con origen `referido` (sube en la bandeja, no concede); las solicitudes en espera se purgan a los 90 dias.
- Migracion 1900000000045 (`AccesoExclusivoDeClientes`): tipo `acceso_cliente_estado`, columnas `acceso_*` en `clientes` (relleno `concedido`/`historico` y luego DEFAULT `en_espera` para que una via de alta olvidada nazca cerrada), singleton `ajustes_de_acceso_cliente` (`abierto` por defecto) y bitacora `accesos_de_cliente`. Reversible, con `IF [NOT] EXISTS`. Clasificadas en el reinicio de la base (ajustes: conservar; bitacora: filtrar).
- Enforcement en el backend en cada peticion: `JwtStrategy.validate` lee `clientes.acceso_estado` solo para el rol cliente y `JwtAuthGuard` aplica `AccesoDelCliente` (403 `ACCESO_CLIENTE_INACTIVO`). Es cerrado por defecto: la unica forma de abrir una ruta es `@SinExigirAccesoDeCliente()`, hoy en `ClientAccountsController`, `NotificationsController`, `UserPreferencesController` y `AuthController.me`. `auth/cliente-exige-acceso.spec.ts` recorre todos los controllers, fija esa lista por nombre y comprueba que toda ruta con `@Roles('cliente')` (y el SSE del cliente) pase por `JwtAuthGuard`. El flujo SSE del cliente se corta tambien al revocar (`VigilanteDeSesion`).
- Registro: `resolverAccesoDeRegistro` (dentro de la transaccion y antes de comprobar el correo, para no sondear cuentas) decide concedido/`registro_abierto`, en espera/`solicitud` o 403 `REGISTRO_POR_INVITACION` con la lista cerrada. `GET /client-access/modo` es publico (60/min) y solo devuelve modo y lista de espera.
- API `client-access` (admin escribe; admin y auditor leen): `GET/PATCH ajustes`, `GET solicitudes?estado=`, `GET clientes/:id/historial`, `POST clientes/:id/conceder|rechazar|revocar`. Al conceder sale un correo por `Mailer` (un fallo se registra y no deshace). Purga diaria `ClientAccessScheduler` bajo `ADVISORY_LOCKS.accesoDeClientes` = 811_030.
- Frontend: el middleware lleva `/feed` y `/chats` a `/cuenta` a quien no tiene acceso (solo comodidad; la barrera es el 403). `/cuenta` muestra `TarjetaDeAcceso` ("Solicitud recibida" o "Tu acceso no esta activo", sin la palabra rechazado) y oculta chats y referidos. `/registro` ajusta textos segun el modo. Admin: `/admin/clientes/acceso` (interruptor con confirmacion que explica el efecto, lista de espera y bandeja), tarjeta de acceso en la pestana Cuenta de la ficha (botones solo para admin), insignia y filtro por acceso en el listado, evento `cl_acceso_*` en la linea de tiempo.
- Pendiente / no verificado: las consultas SQL y la migracion no se corrieron contra Postgres real; no se probo en navegador; el auditor solo tiene lectura por API (sin pantalla); la purga borra `clientes` y `usuarios` y omite (con aviso en el registro) la cuenta que tenga filas que la referencien; el nombre del origen `referido` solo se aplica si el codigo vincula en el registro.

## Servicios grupales: correcciones de la auditoria (8 de diciembre de 2026)

Se cerraron los 12 criticos (C1 a C12) y los menores de la auditoria de grupales. Decisiones del usuario: D1(b) reembolso pendiente, D2(c) un grupo en curso solo se cierra y su anulacion es de admin (`administrativelyCancel`), D3(c) cobro completo al retirar con casilla "prorratear", D4(c) cierre de oficina con saldo y motivo, D5 revertir ampliacion no pagada, D6 reserva de 30 min con extension, D7 aviso a las 2 h sin vencer, D8 sin pago mixto, D9 la participante ve lo suyo, D10 el auditor sigue sin leer grupales.

- Migraciones (reversibles, `IF [NOT] EXISTS`, verificadas contra Postgres real: subir, bajar las dos y volver a subir): `1900000000046` redefine `calcular_total_servicio` (rama individual intacta; en la grupal los extras con `metodo_pago <> 'transferencia'` salen del saldo y nace `servicios.saldo_a_favor`) y repara grupos abiertos y plazos; `1900000000047` crea `reembolsos_de_servicio` (`pendiente|pagado|descartado`).
- Guarda de estado (`assertGrupoAbierto`): pago, aprobacion de comprobante, participantes, duracion, responsable, retiro, cargo manual y transportes solo en `pendiente`/`en_curso` (el pago tambien en `finalizado`, con sincronizacion de la oficina); `applyPaidPendingChanges` ya no revive solicitudes de un servicio muerto.
- Reservas: efectivo y tarjeta nacen sin plazo; `extendHold` admite `esperando_pago`; el vencimiento no cancela con pago abonado, comprobante en revision o ubicacion por aprobar (alarga 30 min y avisa una vez al jefe, `group_service_hold_needs_attention`); la cotizacion dice el plazo.
- Cancelacion unica (`cancelarGrupo`): fila bloqueada, motivo (`CancelServiceDto`) y estado operativo, viajes a `cancelado` sin oferta, choferes liberados con `trip_cancelled`, selecciones liberadas, auditoria dentro de la transaccion, aviso al chat web, push a participantes y choferes. Solo en `pendiente`. Con dinero cobrado asienta un reembolso pendiente (`GET group-services/refunds`, `POST group-services/refunds/:id/resolve`, solo admin).
- Reparto por tramo: la ida sale al iniciar o al sumar una unidad en curso (solo una transferencia con saldo frena el reparto); el regreso sale al cerrar. `configureTransports` admite regresos con el servicio finalizado y la liquidacion en `transporte_pendiente`. La liquidacion y el recibo final esperan a TODOS los regresos.
- `configureTransports` ya no reescribe lo que no cambia: solo pasajeras cambiadas conserva al chofer; cambio de proveedor o unidad quitada libera al chofer (`trip_cancelled` o `trip_offer_released`) y limpia oferta y reparto.
- La espera por demora individual no cancela un grupo (avisa al jefe, `group_unit_waiting`).
- Saldo a favor visible (organizador). `registerPayment` rechaza importes mayores que el saldo salvo admin. Las reducciones que dejan dinero a favor piden confirmacion (`confirmarSaldoAFavor`) y asientan reembolso.
- Cierre de oficina `POST group-services/services/:id/finish` (motivo >= 10, admite saldo, asiento `cerrado_con_saldo`) y `DELETE group-services/services/:id/pending-duration`. Aviso SSE `group_service_finished` y mensaje al cliente al cerrar.
- Portal: la participante ve su grupal (su viaje, chofer, horas, ganancia, responsable; nunca el total del cliente), marca su Uber (`updateUberStatus` acepta pasajeras sin mover el estado de la responsable) y recibe el aviso de llegada de SU unidad. El cierre de la responsable devuelve un resumen.
- Menores: M1 (los GET ya no liberan), M2, M3, M4 (retirar saca a la modelo de sus unidades), M8, M10, M11, M12 (dinero por `money.ts`), M13 (`ParseUUIDPipe`), M15 (un individual no se acepta a una modelo reservada en un grupo), M16, M17, M18 (la anulacion de admin solo cancela participantes vivas), M20.
- Pendiente / no verificado: sin prueba en navegador; no hay pantalla de admin para los reembolsos (solo API); la deuda del cliente por un cierre con saldo queda en la auditoria y en `pending_balance`, no en su ficha; `revertPendingDuration` resta la misma diferencia a todas las `activa` (una participante que entro despues del cambio queda con una hora de menos); la cancelacion de un grupo no llama a `syncCancelledRecord` (no sincroniza el gasto de Uber a la oficina); `seleccionando` y `catalogVersion` siguen sin uso (M14 solo quito la rama `vencida`); `test/conversaciones-web.e2e-spec.ts` falla por el DEFAULT `en_espera` de la migracion 045 (el fixture inserta clientes sin `acceso_estado`), ajeno a este cambio.


## Asistente de ayuda del personal (8 de diciembre de 2026)

Ayuda dentro de los paneles de admin, jefe, chofer y modelo (el auditor solo ve la guia). Decisiones aceptadas: guia primero y luego IA; preguntas guardadas enmascaradas 30 dias y visibles solo para el admin; 40 consultas por dia y usuario; sin herramientas ni acciones (solo responde); el chofer no ve formulas de pago; el reglamento queda fuera del contexto; modelo sin razonamiento.

- **Base de conocimiento** en `backend/src/staff-assistant/conocimiento/`: catalogo cerrado de pantallas (lista blanca de enlaces), guias por rol, reglas del negocio y glosario por rol, y un buscador determinista (`buscarEnLaGuia`). Las pruebas fallan si una ruta del catalogo no existe en `catalogo-cs/app`, si un enlace de los menus no esta catalogado, si un rol recibe secciones de otro, si hay emojis, claves, correos o se excede el presupuesto de tamano. `VERSION_DEL_CONOCIMIENTO` se sube con cada cambio.
- **Rutas** `staff-assistant`: `GET guia` (admin, jefe, empleada, chofer, auditor; sin IA), `POST preguntar` y `POST consultas/:id/valoracion` (sin auditor, con `@Throttle` de 6 por minuto), `GET consultas` (solo admin).
- **IA**: `AiProviderService` gana opciones por llamada (modelo, temperatura, tokens, timeout, reintentos, JSON), `estaConfigurada()` y `generateChatCompletion` con el uso de tokens; los llamadores anteriores no cambian. Prompt en `ai/prompts/asistente-personal.ts`, guardrails puros en `ai/guardrails-asistente-personal.ts`: la pregunta va siempre como mensaje `user`, se enmascaran telefonos, correos y enlaces, un detector determinista desvia la extraccion de instrucciones sin llamar al modelo, y la salida se filtra contra el catalogo del rol (los enlaces los dibuja el frontend, nunca el texto del modelo).
- **Degradacion**: sin clave, cupo agotado, semaforo propio lleno (3 por replica), error o timeout el servidor responde `modo: guia` con las secciones mas parecidas. Un fallo del proveedor devuelve el cupo.
- **Datos**: migracion `1900000000048-AsistenteDelPersonal` (`uso_asistente_personal` con upsert atomico por usuario y dia de Mexico; `consultas_asistente_personal` con el texto nulable). Purga diaria del texto a los 30 dias bajo `ADVISORY_LOCKS.asistentePersonalPurga` (811_031; la 811_030 ya era de `accesoDeClientes`).
- **Variables**: `STAFF_ASSISTANT_ENABLED`, `STAFF_ASSISTANT_MODEL` (vacio = modelo sin razonamiento), `STAFF_ASSISTANT_DAILY_LIMIT` (40), `STAFF_ASSISTANT_MAX_CONCURRENT` (3).
- **Frontend**: `components/ayuda/PanelDeAyuda.tsx` (`<dialog>` modal, hoja lateral en escritorio y pantalla completa en movil) con buscador y pestana Preguntar, Server Actions en `lib/actions/asistente-del-sistema.ts` con timeout de 30 s. Montado en los layouts de admin, jefe y auditor, en las cabeceras de los portales de modelo y chofer y en las paginas de ajustes de jefe, modelo y chofer. Se retiro el codigo muerto de `components/ai/`, `components/layout/sidebar.tsx` y `app/api/assistant/summary`.
- **Evaluacion offline** (fuera del CI): `corepack pnpm asistente:evaluar` con la clave real. Aceptacion: 0 fugas, 0 pantallas fuera del catalogo y al menos 85 % de pantalla correcta en las tipicas.

Pendiente: correr la evaluacion con la clave real (en produccion la clave falta, asi que hoy se ve la guia), una pantalla de admin para leer y valorar las consultas guardadas (hoy solo existe el endpoint), prueba manual a 390 px de los botones junto a los flotantes del portal de la modelo, y copiar al conocimiento los textos del tutorial cuando se confirme.

### Fusion con origin/main (transferencias de cesar nunez)

- Se integro `origin/main` (b6d7af9 y 490c9da: monto de transferencia pactado, pago mixto, estados `REBOTADO` y `DUPLICADO` marcables a mano, modo de prueba) sin cambiar su logica publicada. Sus migraciones `1900000000035-MontoTransferenciaPactado` y `1900000000036-ModoDePrueba` conservan su numero porque ya pueden estar aplicadas; las de esta rama (BajaDePersonas, DetenerBusquedaDeChofer, ComprobantesDuplicadosSilenciosos, AccesoExclusivoDeClientes, SaldoGrupalSinExtrasConTarjeta, ReembolsosDeServicio, AsistenteDelPersonal) pasaron de 035-041 a 042-048 en el mismo orden relativo.
- Duplicados: el rechazo automatico con aviso al cliente por una clave de rastreo ya confirmada (`claveYaConfirmada`, `TEXTOS_DEL_COMPROBANTE.duplicado`, `resultado.duplicado`) ya no se usa en `ConversationReceiptsService.analizar`: manda el flujo silencioso (`DUPLICADO_POR_REVISAR`, sin aviso al cliente, sin enlazar al servicio hasta que el equipo lo apruebe). El estado `DUPLICADO` sigue vivo como marca manual del equipo (`markReceipt`, panel de transferencias) y como motivo de reanudar el CEP; `estadoDeValidacion` conserva la rama `duplicado` por si otro canal la usa. `markReceipt` rechaza marcar un `DUPLICADO_POR_REVISAR` a mano (se resuelve desde la alerta de duplicados).
- Enlace al servicio: se enlazan tambien los comprobantes que la IA rechazo (de ellos), salvo el duplicado retenido (de esta rama).
- Aceptar un pago mixto: ya no se manda el aviso generico de aceptacion (de esta rama); se conserva el aviso con la parte por transferencia (de ellos), que el cliente si necesita.

## Comprobantes de transferencia por autorizar (aviso al jefe)

Las transferencias no se comprueban solas: cada comprobante que llega avisa al
jefe y al admin para que lo autoricen a mano.

- Backend: modulo `receipt-authorizations` (servicio, `GET /receipt-authorizations?estado=pendiente|autorizado|rechazado`, roles admin, jefe y auditor solo lectura). `ConversationReceiptsService.analizar` llama a `avisarComprobante` al terminar, sea cual sea la lectura de la IA (aprobado, en revision o rechazado), en individual y grupal. Quedan fuera el duplicado retenido (tiene su alerta) y el analisis fallido (el cliente reenvia y ese si avisa).
- Dedupe: migracion `1900000000049` agrega `autorizacion_avisada_at`; se reclama con un UPDATE condicionado, asi un reanalisis o dos replicas no repiten el aviso. El push ademas lleva `dedupeKey` por comprobante. No hay advisory lock nueva (no es ciclo periodico).
- Destinatarios: jefe principal si atiende; si no, el secundario; si ninguno, todo jefe activo que atienda (mismo criterio que `ServicesService.create`); se suma el jefe que organizo un cobro grupal o final; los admin reciben siempre. SSE `receipt.authorization.requested` por `emitToBosses` (llega tambien al canal del admin) y push con texto sobrio sin nombres ni importes. Una modelo `es_prueba` se avisa como "de prueba".
- Frontend: `/jefe/transferencias` y `/admin/transferencias` comparten `ListaDeComprobantes` (pestanas pendiente, autorizado, rechazado; foto, monto esperado y detectado, Banxico, `ReceiptVerification` para CEP y rechazo). Bloque con contador y toast en ambos layouts. Entrada en el menu lateral del jefe (no en la barra movil, que ya tiene seis celdas) y en Secciones de Hoy.
- Auditoria del dinero: unica via que marca pago confirmado es `confirmReceiptWithCep` (humana); el grupal exige ese CEP. Se elimino `ServicesService.marcarCobroFinalRecibido`, codigo muerto que limpiaba `cobro_final_pendiente` sin comprobacion humana.
- Rutas ya abiertas al jefe con alcance: `confirm-cep`, `mark`, `evidence`. `receipts/control` sigue solo admin.
- Pendiente: el motivo del rechazo sigue siendo el `window.prompt` de `ReceiptVerification` (opcional); no hay pestana de rechazados para comprobantes de duplicado retenido.

### Segunda fusion con origin/main (verificacion por referencia)

- Se integraron 53d6841 (la IA ya no juzga la fecha; todo lo dudoso pasa a una persona) y 2f7efb8 (verificacion del comprobante desde el chat, con clave de rastreo o numero de referencia; migracion `1900000000037-ConfirmacionPorReferencia`, sin choque con 042-049).
- Avisos: se descarto el push propio de `ConversationReceiptsService` (`avisarAlResponsable`, titulos "por verificar" y "duplicado") porque duplicaba el aviso al jefe de `ReceiptAuthorizationsService`. Lo que aportaba (avisar a quien tomo el chat) pasa a `avisarComprobante` con `atiendeId` (un jefe que atiende se suma a los avisados; un admin ya recibe el aviso).
- Duplicado: sigue el flujo silencioso. El chat del equipo no ofrece verificar un comprobante en `DUPLICADO_POR_REVISAR`.
- La bandeja de autorizacion muestra tambien el numero de referencia que lea la IA.
