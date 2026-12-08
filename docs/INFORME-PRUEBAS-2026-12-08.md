# Informe de pruebas: comprobante duplicado silencioso y acceso exclusivo de clientes (8 de diciembre de 2026)

Codigo probado: arbol de trabajo sin commitear sobre `9a4bdd3` (rama `fase-6-retirar-telegram`), con las migraciones
`1900000000037` (duplicados) y `1900000000038` (acceso exclusivo). Las imagenes se construyeron desde ese directorio.

Entorno: pila local de Docker (proyecto `colombia-sexys-local`, compose propio en el scratchpad de la sesion), base NUEVA
`colombia_sexys_qa3` (CREATE DATABASE; la `colombia_sexys_qa2` ya existia de una sesion anterior y no se uso), SeaweedFS en lugar de R2,
datos demo `@ejemplo.local`. No se toco la pila de desarrollo (puertos 3001/4001/5433) ni se uso `down -v`.
IA: para poder ejercitar el analisis de comprobantes se arranco el backend con `XAI_API_KEY` falsa y un preload de Node
(`--require /mock/ai.js`) que responde a `api.x.ai` con un JSON fijo (clave de rastreo `SPEIQA0001`). Es un doble de prueba, no IA real.
Navegador: Chrome real con pestañas por rol. Las capturas de pantalla se colgaron en todas las pestañas (`Page.captureScreenshot`
agotaba 30 s), asi que la evidencia visual es texto del DOM, arbol de accesibilidad, respuestas de red y consultas a la base.
Varios roles a la vez: se usaron `localhost:3000` y `127.0.0.1:3000` como dos origenes con cookies separadas, mas scripts de API con sesion y CSRF.

## Resumen

| Area | Pasa | Falla | Bloqueado / parcial |
|---|---|---|---|
| Migraciones 037 y 038 (run, revert, run) | 4 | 0 | 0 |
| A. Comprobante duplicado | 13 | 1 (D1) | 1 (toast) |
| B. Acceso exclusivo | 14 | 2 (D2, D3) | 3 |
| SQL contra Postgres real | 8 | 0 | 0 |

## Defectos (por prioridad)

### D2 (ALTO) Revocar un acceso sin confirmar responde 500 siempre
- Pasos: admin, `POST /client-access/clientes/:id/revocar` con `{"motivo":"..."}` (sin `confirmarServicioEnCurso`). Pasa con cualquier cliente, tenga o no servicio en curso.
  Tambien desde la interfaz: ficha del cliente, pestaña Cuenta, Revocar, escribir motivo, Confirmar: el panel muestra la alerta "Internal server error".
- Esperado: sin servicios en curso se revoca; con servicio en curso, 409 `SERVICIO_EN_CURSO`.
- Observado: 500. Log: `operator does not exist: servicios_estado_enum = text`.
- Causa probable: `backend/src/client-access/client-access.service.ts`, consulta de `cambiarEstado` (`estado = ANY($2::text[])`). `servicios.estado` es un enum de Postgres; hace falta `estado::text = ANY($2::text[])`.
  El mock del test unitario no lo detecta porque no usa Postgres.
- Consecuencia: la revocacion solo funciona si se manda `confirmarServicioEnCurso: true`, que la interfaz no ofrece hasta recibir el 409 que nunca llega. Hoy no se puede revocar desde el panel.
- Evidencia: respuesta 500 y log del backend; con `confirmarServicioEnCurso:true` el mismo cliente se revoca (201) y queda en la bitacora.

### D1 (ALTO) Aprobar un duplicado no deja el comprobante utilizable
- Pasos: cliente reenvia la misma captura (misma clave de rastreo) en otra conversacion con servicio asociado; admin abre `/admin/duplicados/:id`, Aprobar como valido.
- Esperado: el comprobante vuelve al flujo normal y se puede confirmar el CEP.
- Observado: el comprobante pasa a `PENDIENTE_REVISION` pero queda con `servicio_id` NULL; `PATCH /services/receipts/:id/confirm-cep` responde 409 "El comprobante aun no esta vinculado a un servicio". El servicio sigue con `comprobante_pendiente = true`.
- Causa probable: `backend/src/receipt-duplicates/receipt-duplicates.service.ts`, `resolver`: el enlace al servicio solo se intenta cuando `!incidente.servicioId`, es decir justo al reves. Si el incidente ya conoce el servicio (caso normal), nunca se enlaza (en `analizar` el duplicado no se enlaza a proposito, ver `conversation-receipts.service.ts`).
- Evidencia: filas de `payment_receipt_validations` (servicio_id vacio tras aprobar) y respuesta 409 de confirm-cep.

### D3 (MEDIO) `/cuenta` dice a la vez "Solicitud recibida" y "Cuenta activa"
- Un cliente en espera ve en la misma pagina el bloque ACCESO con "Solicitud recibida" y mas abajo ESTADO DE LA CUENTA "Cuenta activa. Puedes usar tu cuenta con normalidad." Contradictorio y engañoso.
- Un cliente revocado ve "Tu acceso no esta activo" y tambien "Cuenta activa".
- Causa probable: el bloque de estado de la cuenta del perfil (`catalogo-cs/components/cliente`, estado por sanciones) no considera `acceso_estado`.

### Observaciones menores
- D4 (bajo) Texto sin tilde: "Aprobado como valido" en la ficha (pestaña Conducta) y en la lista del jefe; debe ser "valido" con acento.
- D5 (bajo) Purga: una cuenta en espera de mas de 90 dias con un servicio ligado (FK RESTRICT `servicios.cliente_id`) se omite con aviso y se reintenta cada dia para siempre; los datos personales no se borran. Es el comportamiento previsto (try/catch por cuenta), pero conviene decidir que hacer con esas cuentas.
- D6 (bajo) Al apagar el interruptor (`abierto`) los clientes que ya estaban en espera siguen sin acceso (el guard solo mira `acceso_estado`). Probablemente intencionado; confirmar con producto.
- D7 (bajo) Revertir 037 con datos deja los comprobantes en `DUPLICADO_POR_REVISAR` sin ningun flujo que los reconozca, y volver a ejecutar 038 deja todas las cuentas como `concedido` (se pierden en espera, rechazado, revocado). Aceptable para un rollback, pero debe saberse.
- D8 (info) El jefe 2 (que no es del equipo de la modelo) ve en su bandeja de chats web las conversaciones de clientes de modelos de otro jefe. No es de estas funciones; se anota por si no es intencionado.
- D9 (info, entorno) El backend de la rama no honra `R2_FORCE_PATH_STYLE`; con SeaweedFS hubo que añadir el alias de red `colombia-sexys.storage` y `-s3.domainName=storage` para que subiera archivos (500 "No fue posible almacenar la evidencia" antes). La siembra demo deja los clientes sin cuenta con `acceso_estado = en_espera` (el DEFAULT cerrado de 038), irrelevante mientras no tengan `usuario_id`.
- D10 (entorno) Cerrar sesion desde la interfaz fallo varias veces porque avisos superpuestos (tutorial del jefe, aviso de instalar la app) interceptan el clic; hubo que descartarlos primero.

## Casos A: comprobante duplicado

| # | Caso | Resultado | Evidencia |
|---|---|---|---|
| A1 | Cliente envia el mismo comprobante dos veces (en dos conversaciones, el primero ya confirmado por CEP): el segundo no muestra nada distinto | PASA | Texto del chat, respuesta del POST (201), lista de conversaciones y mensajes identicos salvo ids; mismo mensaje "Ya recibi tu comprobante...", mismo estado `en_revision` |
| A1b | Reenviar en la misma conversacion | PASA | 409 "Ya recibimos tu comprobante y esta en revision" (regla previa, tambien para `APROBADO`) |
| A2 | El saldo/pago no se mueve mientras esta retenido | PASA | `servicios.comprobante_pendiente`, `pending_balance`, estado del servicio sin cambios; comprobante `DUPLICADO_POR_REVISAR` con `servicio_id` nulo |
| A3 | Alerta en admin | PASA | Banda "N comprobantes duplicados retenidos esperan tu decision" que paso de 1 a 2 sin recargar (SSE) en el dashboard abierto; lista `/admin/duplicados` |
| A3b | Toast SSE | NO PROBADO | no se pudo observar el toast (sin capturas); si la banda en vivo |
| A4 | Alerta en el jefe de la modelo | PASA | `GET /receipt-duplicates` del jefe 1 lista los incidentes; jefe 2 (secundario) ve solo el suyo; `/jefe/duplicados` en el navegador |
| A5 | Aprobar | FALLA | ver D1 (estado y bitacora correctos, pero sin servicio) |
| A6 | Descartar (UI admin) | PASA | incidente `descartado`, comprobante `DUPLICADO`, evento en `payment_receipt_events` |
| A7 | Bloquear cliente (UI admin) | PASA | `disciplinary_sanctions` `permanent_ban` activo; el incidente sigue `pendiente` (accion independiente) |
| A8 | Historial en la ficha (Conducta) | PASA | seccion "Comprobantes duplicados" con fecha, clave, quien resolvio y nota; insignia "1 comprobante duplicado" |
| A9 | Jefe de otra modelo no lo ve | PASA | lista filtrada; detalle y resolver por API 403 "no es de tu equipo"; `/jefe/duplicados/:id` ajeno da 404 |
| A10 | Auditor solo lee | PASA | GET 200; aprobar y descartar 403 "solo lectura" |
| A11 | Doble resolucion, nota larga, uuid malo, cliente | PASA | 409, 400 (300 caracteres), 400, 403 |
| A12 | Jefe resuelve (descartar por API) | PASA | 201 |
| A13 | Vista movil | BLOQUEADO | `resize_window` informa exito pero `innerWidth` sigue en 958 |

## Casos B: acceso exclusivo

| # | Caso | Resultado | Evidencia |
|---|---|---|---|
| B1 | Interruptor apagado no cambia nada | PASA | modo `abierto`: registro nuevo `concedido`/`registro_abierto`, feed y chats funcionan; tras volver a apagarlo, registro nuevo `concedido` |
| B2 | Encender (UI admin, con confirmacion) conserva a los clientes actuales | PASA | 4 cuentas `concedido` siguen con 200 en `/conversations` |
| B3 | Registro nuevo queda en espera y ve "Solicitud recibida" (nunca "rechazado") | PASA | formulario "Solicitar acceso" desde la UI; `en_espera`/`solicitud` + bitacora; `/cuenta` con el texto; busqueda de "rechazad" en la pagina: sin coincidencias |
| B3b | Pagina coherente | FALLA | ver D3 |
| B4 | `/feed` y `/chats/...` redirigen a `/cuenta` | PASA | URL final `/cuenta` desde el navegador; la API da 403 "Tu acceso no esta activo" |
| B5 | Admin concede (correo) y entra | PASA | 201; `LogMailer` registra "Tu acceso esta activo"; sin cerrar sesion, `/feed` carga y `/conversations` 200; doble conceder 409 |
| B6 | Revocar con servicio en curso da 409 | FALLA | ver D2 (da 500) |
| B7 | Revocar con confirmacion corta el chat sin cerrar sesion | PASA (por API) | `confirmarServicioEnCurso:true` 201; la sesion sigue (`/auth/me` 200 con `accesoCliente: revocado`), conversaciones/mensajes/beneficios 403, `/chats` va a `/cuenta` con "Tu acceso no esta activo" |
| B8 | Rechazar (UI y API) y texto | PASA | cliente rechazado ve el mismo texto neutro; transiciones invalidas dan 409 |
| B9 | Lista de espera cerrada | PASA | registro 403 "solo admitimos nuevos miembros por invitacion"; `GET /client-access/modo` publico |
| B10 | Jefe sin botones / sin acceso | PARCIAL | por API: jefe 403 en solicitudes, ajustes, conceder; en el navegador `/admin/clientes/acceso` lo redirige a `/jefe`. No se reviso visualmente la tarjeta en la ficha del jefe |
| B11 | Auditor lee, no escribe | PASA | solicitudes 200; conceder 403 "solo lectura" |
| B12 | Validaciones (motivo corto, cuerpo vacio, modo invalido) | PASA | 400 con mensajes en español |
| B13 | Purga a 90 dias | PASA | ver SQL |
| B14 | Pantallas `/admin/clientes/acceso`: lista, filtros, rechazar por UI | PASA | rechazar desde la lista cambio el estado a `rechazado`/`manual` |
| B15 | Vista movil de las pantallas nuevas | BLOQUEADO | misma causa que A13 |

## SQL contra Postgres real

| Consulta / objeto | Resultado |
|---|---|
| Migraciones desde cero hasta 038 (todas), `migration:revert` x2 y `migration:run` | PASA, 0 pendientes; esquema identico tras rehacer |
| Revert con datos (037 y 038) y nuevo run | PASA sin error (ver D7 para el efecto en los datos) |
| `buscarOriginal` (UPPER, ORDER BY, LIMIT) con clave en minusculas | PASA (devolvio el original confirmado) |
| `listar` (`$1::uuid IS NULL OR ...`, `$2::text IS NULL OR ...`) y conteo | PASA (ejecutado por API como admin, jefe y auditor) |
| Indice unico `uq_receipt_duplicate_receipt` y CHECK de estado | PASA (23505 y 23514 al insertar duplicados / valores invalidos) |
| `ON CONFLICT (id)` del singleton de ajustes | PASA (PATCH repetido y de un solo campo) |
| `COUNT(*) OVER ()` de solicitudes | PASA (total correcto con paginacion) |
| `estado = ANY($2::text[])` de revocar | FALLA: D2 |
| Purga: cuentas en espera de 100 dias | PASA: se borraron 2 (una con conversacion; las filas hijas cayeron en cascada) |
| Purga: cuenta de 100 dias con un servicio (FK RESTRICT `FK_2222734377bc9808ae98cf12ff1`) | PASA como diseño: omitida con aviso, el resto sigue (D5) |
| Purga: cuenta en espera de 89 dias y cliente `concedido` de 100 dias | PASA: no se tocaron |

FKs con RESTRICT/NO ACTION que pueden impedir la purga de una cuenta en espera: sobre `clientes`: `servicios`, `employee_reports`, `interaction_ratings`, `group_service_requests`;
sobre `usuarios` (cuando el usuario actuo como personal): varias tablas de liquidacion, sanciones, retos, etc. El unico camino realista para un cliente es `servicios`.

## No ejecutado

- Toast visual del SSE de duplicados y capturas de pantalla (fallo de la herramienta de capturas).
- Vistas moviles (la ventana no cambio de ancho).
- Tarjeta de acceso en la ficha desde la sesion de jefe (solo por API).
- Flujo de referido con acceso (`acceso_origen = referido` prioriza la bandeja): no se probo.
- Concurrencia: dos admins sobre el mismo cliente, dos duplicados simultaneos.
- Analisis de comprobante con IA real (se uso un doble).

## Preparacion que no es via interfaz (para ser honestos con la cobertura)

- El primer comprobante se marco como original con una `UPDATE monto_esperado` y un `confirm-cep` por API (el servicio demo no tenia monto esperado calculado).
- Los servicios demo se reasignaron por SQL a clientes de prueba y a su conversacion, y las conversaciones/registros se crearon por API.
- Las fechas de los registros de la purga se retrocedieron por SQL; la purga la ejecuto el planificador real del backend (primer ciclo a los 120 s tras reiniciar).
- La pila queda levantada (`colombia-sexys-local-*` en 3000/4000/5434/9000, base `colombia_sexys_qa3`); la base de desarrollo no se toco.
