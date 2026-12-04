# Informe de QA en navegador, 1 de diciembre de 2026

Ejecucion parcial del plan `docs/PLAN-CASOS-DE-PRUEBA.md` (434 casos) contra la pila local, controlando Chrome.

## 1. Contra que codigo se corrio

- Rama `fase-6-retirar-telegram` sobre `fd74bb3`, con los cambios SIN commitear del arbol de trabajo. Las imagenes `colombia-sexys-local-backend` y `colombia-sexys-local-frontend` se construyeron desde `C:/Users/holaj/Documents/Proyectos/Colombia-Sexys` (contexto Docker del arbol actual), por lo que incluyen `employees.service.ts`, `services.service.ts`, `servicio-activo-del-portal.ts`, `operacion-client.tsx` y `create-service-dialog.tsx` tal como estaban sin commitear.
- Pila: compose de la rama `local-docker` copiado a la carpeta temporal de la sesion, base nueva `colombia_sexys_qa2`, SeaweedFS, sin IA, migraciones corridas a mano, `local-demo.sh` aplicado. Frontend en el puerto 3000 y backend en 4000.
- La pila de desarrollo `colombia-sexys` (puertos 3001, 4001, 5433, con claves reales) arranco sola con Docker Desktop. No se uso ni se toco.
- Docker Desktop estaba apagado y lo arranque yo.
- Ventana del navegador: la herramienta dejo el viewport en 500 x 860; `resize_window` a 1440 no cambio nada. TODO se probo en ancho movil. No hay prueba de escritorio.

## 2. Resumen de lo ejecutado

Casos con estado asignado: 147 de 434. Los otros 287 quedan en PENDIENTE: no se ejecutaron. No se alcanzo a cubrir el plan.

| Estado | Casos |
|---|---|
| PASA | 119 |
| FALLA | 10 |
| BLOQUEADO | 13 |
| NO PROBABLE | 4 |
| NO APLICA | 1 |
| PENDIENTE (no ejecutado) | 287 |

Por area (PASA / FALLA / BLOQUEADO / otros / PENDIENTE):

| Area | PASA | FALLA | BLOQ. | Pend. |
|---|---|---|---|---|
| ENT | 6 | 0 | 0 | 0 |
| CAT | 4 | 1 | 0 | 11 |
| REG | 10 | 0 | 0 | 10 |
| AUTH | 13 | 1 | 3 | 12 |
| PERM | 15 | 0 | 0 | 6 |
| CLI | 3 | 0 | 0 | 11 |
| REF, DIS, MAN, GRP, PUB, REGL, RET, CAND, ADM (1 pasa) | 1 | 0 | 0 | casi todo |
| CHAT | 7 | 0 | 8 | 17 |
| SRV | 16 | 3 | 0 | 24 |
| EMP | 11 | 1 | 0 | 18 |
| CHO | 7 | 1 | 0 | 16 |
| TRN | 5 | 0 | 1 | 7 |
| JEF | 2 | 0 | 0 | 13 |
| FIN | 3 | 1 | 0 | 15 |
| RT | 3 | 0 | 0 | 5 (+3 no probable, 1 no aplica) |
| FILE | 1 | 0 | 0 | 6 |
| PWA | 0 | 0 | 0 | 6 (+1 no probable) |
| SEC | 10 | 0 | 1 | 2 |
| UI | 2 | 2 | 0 | 6 |

Honestidad sobre la profundidad: muchos PASA de SRV, EMP, TRN y CHAT se ejecutaron llamando a la API desde la consola de una pestana con sesion real, no pulsando botones. Cada fila lo dice en su nota. Por la interfaz se hicieron: login de los cuatro roles, registro del cliente, verificacion de telefono y correo, chat del cliente, creacion de servicio por el jefe, aceptacion de la empleada y flujo completo del chofer (aceptar, llegue, subio, finalizar).

## 3. Defectos, priorizados

### P1
1. **FIN-16 (dinero): la ganancia no coincide entre portal y admin.** Servicio `0f6023ff` (6 h base 15,000 y extras 1,000,100). El portal de Valentina da `gananciaNeta` 1,009,100 (60 % de la base + 100 % de los extras). `/admin/dinero` y el corte dan 859,100 (se descuentan 150,000 sobre los extras). Una de las dos pantallas esta mal. Ademas el portal muestra 1,016,950 de efectivo por entregar mientras el admin muestra «Efectivo sin entregar 0».
2. **EMP-14 (abierto): extra sin tope.** `POST /employee-portal/services/<id>/extras` con `precioCobrado: 500000` y `metodoPago: tarjeta` da 201. El total del servicio paso de 15,000 a mas de un millon.

### P2
3. **SRV-15 (abierto)**: la tarjeta del servicio `000071` en curso muestra «CONFIRMAR Y ENVIAR A EMPLEADA» activo.
4. **SRV-08 y SRV-09 (abiertos)**: `POST /services` acepta latitud 999, cita en el pasado, notas de 100 KB y servicio sin cliente ni nombre (todos 201).
5. **CHO-07 (abierto)**: aceptar un viaje inexistente devuelve 200 con «Otro chofer tomó este viaje primero.»
6. **UI-04**: la tipografia real es Cinzel (titulos) y Montserrat (cuerpo), no Cormorant Garamond e Inter como exige AGENTS.md.
7. **UI-08 (abierto)**: la tarjeta de referidos aun dice «tres amigos que te invitaste».
8. **AUTH-09**: el 6.o intento de login da 429 con el cuerpo en ingles «ThrottlerException: Too Many Requests» (llamada directa al backend; no se vio como lo muestra la interfaz).
9. **CAT-16**: textos sin acento («Catalogo», «CATALOGO PREMIUM DE MODELOS», «Cargando catalogo», «Coordinacion», «sancion» en ajustes de empleada).

### Observaciones sin caso asignado (a revisar)
- **Anomalia en CHO-11**: finalizar con `POST /driver-portal/trips/<id>/finished` el viaje sembrado `deadbeef-...262` (estado `en_curso`) respondio 409 con «El trayecto debe estar en camino antes de registrar la llegada»; aun asi la segunda llamada ya lo vio `finalizado`. Respuesta de error con efecto aplicado. No lo reproduje con un viaje limpio (el viaje creado por mi se finalizo bien por la interfaz).
- **Catalogo vacio tras el build**: la primera visita a `/` mostro «Por el momento no hay modelos publicadas» (pagina estatica de ISR hecha cuando el backend no tenia datos); la segunda ya mostro las modelos. Aplica a un despliegue con base vacia.
- **Oferta de viaje sin chofer por ubicacion vieja**: con la ubicacion de los choferes de hace mas de 15 minutos el reparto no ofrece el viaje a nadie y el jefe no recibe aviso visible (solo un WARN en el log). Se resolvio al refrescar la ubicacion y reasignar.
- **Validacion en ingles**: los mensajes de `class-validator` llegan en ingles desde la API («horas must not be greater than 12», «sharedLink must be a URL address»). Si la interfaz no los traduce, es incumplimiento de la regla de idioma.
- **REGL-06**: `POST /staff-onboarding/me/questionnaire` con cuerpo `{}` responde 200 con la siguiente pregunta; parece ser inicio/continuacion y no una respuesta, pero el plan lo trataba como validacion pendiente. No marcado.
- **SEC-06**: `/api/geocode/*` responde sin sesion.
- **RT-02**: el 401 sin sesion trae «Error del backend: 401» en vez de «No autorizado».
- **CAT-08**: `/modelos/no-existe` responde HTTP 200 con el contenido de 404.
- **SRV-36**: la ficha de servicio del admin muestra nombres de columna crudos (`precio_base_hora_pactado`, `servicios - totales`).
- **Jefe 1 abre «Fuera de jornada»** en la siembra; el jefe1 sin jornada igual recibe conversaciones.
- **Pagado 0 con saldo 0**: un servicio en efectivo de 1,015,100 sale «Servicio saldado» con 0 pagos.
- **CHO-03**: con una oferta visible tambien se muestra «No tienes ningún viaje ahora mismo.»
- Regresiones confirmadas como resueltas: hallazgos 1 (AUTH-16, 12 pantallas sin expulsion), 2 (SRV-03), 3 (EMP-09), 5 (SRV-10), 6 en parte (SRV-11: etiquetas «Ocupada» e «Inactiva», crear para inactiva da 409; crear para ocupada sigue permitido).

## 4. Casos del plan con dependencia de codigo sin commitear

- **SRV-05** (admin «Nuevo servicio» sin empleadas): NO se ejecuto. Sigue PENDIENTE.
- **SRV-11**: PASA con el codigo sin commitear. El selector dice «Camila - $3000/hr (Ocupada)», «Salomé - $2200/hr (Inactiva)» y «Valentina - $2500/hr (Disponible)». Crear para Salome por API da 409 «La empleada esta inactiva...». Crear para Camila ocupada da 201.
- **EMP-03**: NO se ejecuto el escenario (en curso y pendiente a la vez para la misma empleada). Solo comprobe que con Valentina sin servicio en curso el portal muestra el primer servicio de la lista, que concuerda con `elegirServicioActivo`. Sigue PENDIENTE.

## 5. Bloqueados y no probables

- AUTH-12, AUTH-13, AUTH-15: cookies httpOnly, la herramienta no las borra ni las altera.
- CHAT-07, CHAT-08, CHAT-10: exigen dos sesiones simultaneas y el navegador comparte un juego de cookies.
- CHAT-11, CHAT-12, CHAT-15, CHAT-26, CHAT-27, SEC-11: dependen de la IA, sin `XAI_API_KEY`.
- TRN-07: el cobro por zona se calcula al asignar transporte y no se alcanzo a probar.
- RT-08 a RT-10 (VAPID) y PWA-04 (instalacion): NO PROBABLE. RT-12: NO APLICA (una replica).

## 6. Casos no ejecutados

287 casos en PENDIENTE. Incluyen por completo: DIS, REF, MAN, GRP, PUB, REGL, RET y CAND; casi todo ADM y FIN; la vista de escritorio y la matriz movil de UI/PWA; los casos de JEF distintos de JEF-01 y JEF-12; y la mayoria de CLI, CAT, CHAT y SRV. Incluye tambien SRV-05, EMP-03, SRV-24 a SRV-34 y las pruebas de limites de tasa por hora.

## 7. Datos que dejaron las pruebas en `colombia_sexys_qa2`

Servicios de prueba creados por API para Valentina y Camila (pendientes, uno finalizado con extra de 500,000), turno «Turno QA 24h» con Gerardo y Hugo, dos zonas («Centro QA», «Refugio QA»), cliente `qa.cliente1@ejemplo.local` con correo y telefono verificados, una conversacion tomada por el jefe1. La pila local queda arriba.

---

# Segunda pasada (1 de diciembre de 2026)

## S1. Entorno y limites

- Misma pila `colombia-sexys-local` (base `colombia_sexys_qa2`), reutilizada sin reconstruir. La pila de desarrollo no se toco. No se uso `down -v`.
- Esta vez el viewport fue de escritorio (1424 x 692/748), sin pasar por `resize_window`. Tampoco se probo ancho movil.
- Cambio de entorno: la subida de medias fallaba porque el backend no resolvia `colombia-sexys.storage` (el cliente S3 no usa `forcePathStyle`). Anadi ese alias de red al contenedor de SeaweedFS; despues responde `Access Denied` (bucket o permisos de la ruta de posts). No lo arregle: PUB-02 y dependientes quedan bloqueados.
- Trucos: para `confirm`/`prompt` nativos que congelan la pestana (FIN-11, FIN-13) sustitui `window.confirm`/`window.prompt` por script y asi se leyo el texto de cada dialogo; GRP-09 se congelo antes de saberlo y no se repitio. Hay una sola sesion de cookies: cada cambio de rol fue cerrar sesion e iniciar otra por la interfaz.
- Alcance honesto: de 287 casos pendientes se tocaron 51 (236 siguen en PENDIENTE). No se llego a REF, CLI, CAT, CHAT, SRV, UI, PWA ni a la mayoria de ADM, FIN, RET y CAND. El flujo de FIN-16 uso la API para el alta del servicio y los pasos de cada rol (anotado en S3).

## S2. Resumen de la segunda pasada

| Area | PASA | PASA parcial | FALLA | BLOQ. | No probable / no concluyente |
|---|---|---|---|---|---|
| DIS | 4 | 2 | 0 | 0 | 0 |
| REF | 0 | 0 | 0 | 0 | 0 |
| MAN | 3 | 1 | 1 | 0 | 0 |
| GRP | 2 | 1 | 1 | 1 | 0 |
| ADM | 4 | 3 | 2 | 0 | 0 |
| FIN | 2 | 2 | 1 | 0 | 1 |
| PUB | 1 | 1 | 0 | 7 | 0 |
| REGL | 3 | 1 | 0 | 0 | 1 |
| RET | 0 | 0 | 0 | 0 | 0 |
| CAND | 0 | 0 | 0 | 0 | 0 |
| JEF | 3 | 2 | 1 | 0 | 0 |

Totales: 22 PASA, 13 PASA parcial, 6 FALLA, 8 BLOQUEADO, 1 NO PROBABLE, 1 NO CONCLUYENTE (51 filas). En el plan, «PASA parcial» lleva escrito lo que si se probo y lo que no.

## S3. FIN-16 re-comprobado con un servicio limpio

Servicio nuevo `c66655db` para Valentina: 2 h a 2,500, tarjeta, extra de 1,000 con tarjeta. Flujo: alta y aceptacion del jefe, aceptacion de la empleada, transporte interno, chofer (aceptar, llegue, subio, finalizar), la empleada inicia, agrega el extra y finaliza. Todo por API con la sesion de cada rol salvo el inicio de sesion.

- Dinero: el portal da `gananciaNeta` 4,000 (60 % de 5,000 mas el 100 % del extra). La ficha del admin sumo 3,850 (3,000 mas 850: 15 % de comision sobre el extra). Antes 861,081 y despues 866,431, con un servicio manual de 1,500 incluido: 866,431 - 861,081 - 1,500 = 3,850. SIGUE FALLANDO: las dos pantallas calculan distinto; el portal no aplica la comision de extras de tarjeta.
- Efectivo: el encabezado del portal sigue en «Debe: 1,019,919». La ficha del admin muestra arriba «Efectivo que no ha entregado 0» y abajo «Efectivo por entregar 1,019,919». Registrar una entrega de 100 da 400 «El abono supera el saldo pendiente»: el backend ve saldo 0. Ver defecto 1.
- 409 al finalizar viaje: NO se reprodujo con un flujo limpio. `finished` devolvio 200 y la segunda llamada 409 «El viaje esta en estado: finalizado» (correcto). Lectura de codigo: `DriverTripsService.finalizarViaje` no es transaccional; marca el viaje `finalizado` y despues llama a `markEmployeeTripProgress('arrived')`, que lanza 409 «El trayecto debe estar en camino antes de registrar la llegada» si el servicio no esta en `empleada_en_camino`. El viaje sembrado `deadbeef-...262` estaba `en_curso` con el servicio fuera de ese estado: por eso dio 409 con el viaje ya cerrado. En un flujo normal el paso «arrived» deja el servicio en `empleada_llego` y no aparece. Es un defecto de orden de escrituras que solo se dispara con estados incoherentes (datos sembrados o correcciones manuales del jefe).
- Para despachar el viaje nuevo (ubicacion de choferes vieja, hallazgo conocido) fije por SQL `chofer_id` y `oferta_expira_en` del viaje; el resto fue por la API como cada rol.

## S4. Defectos nuevos o reconfirmados, priorizados

### P1
1. **FIN-05 / FIN-16**: la ficha de dinero ofrece registrar entregas de efectivo sobre un «Efectivo por entregar 1,019,919» que el backend no reconoce (400 «El abono supera el saldo pendiente»). La interfaz lo pinta como «An error occurred in the Server Components render...» en ingles, sin mensaje util. Evidencia: ficha de Valentina y log del backend `POST /transport-operations/cash-payments - 400`. La cifra del portal («Debe 1,019,919») contradice el 0 de la cabecera de la ficha.
2. **FIN-16**: ganancia distinta entre portal (4,000) y admin (3,850) con un servicio limpio, reproducible.

### P2
3. **Reglamento sembrado ajeno al negocio**: «Reglamento basico de trabajo» (migracion) habla de manipular alimentos, higiene y recetas, y figura como reglamento publicado de empleadas.
4. **ADM-30**: «Puntuacion promedio 115/100».
5. **GRP-03**: al cambiar las horas comunes, la cabecera y las filas de participantes siguen mostrando 3 h tras recargar, aunque base y total cambian.
6. **JEF-08**: el historial del jefe pinta sin truncar notas de 100 KB (servicio D16DD417); el texto de la pagina paso de 100,000 caracteres.
7. **ADM-33**: `/admin/sentiment-alerts` sigue en ingles.
8. **CHO-07**: con un viaje real sin chofer, `accept` responde 200 «Otro chofer tomo este viaje primero» y el resto de acciones 403 «asignado a otro chofer» (reconfirmado).
9. **Oferta sin chofer por ubicacion vieja**: reconfirmado; el jefe no ve aviso (solo WARN en el log).

### P3
10. **MAN-03**: el formulario «Solicitar servicio» no envia con el motivo vacio pero no se vio ningun mensaje.
11. **DIS-08 / SRV-36**: subtitulos con nombres de tabla crudos («reportes_conducta - ...», «sanciones_disciplinarias - ...») en disciplina.
12. **ADM-21**: estados crudos como «En_curso» en la ficha del cliente.
13. **Jefes sin jornada**: ambos jefes sembrados figuran «Fuera de jornada» y aun asi reciben trabajo.
14. **SRV-15**: reconfirmado en `/jefe/servicios` (servicio 000071 en curso con «Confirmar y enviar a empleada» activo).

### Entorno (no es defecto del producto)
- Subida de medias imposible en la pila local (PUB-02 y dependientes, ver S1). Convendria que `local-demo.sh` cree el bucket y que `UploadService` use path style con `R2_FORCE_PATH_STYLE`, que ya se define en el entorno pero el codigo no lee.

## S5. Datos que dejo esta pasada en `colombia_sexys_qa2`

Solicitud manual rechazada (Camila, nota «Falta evidencia del cobro»), solicitud manual nueva aprobada con su servicio (2,500), grupo de Luis con Camila como responsable, 4 horas y cargo de 250, cliente Luis con multa revocada, calificacion anulada, bloqueo y levantamiento de Roberto M, corte de Gerardo reabierto, deuda «Prestamo QA» de 1,000 para Valentina, reglamento de empleada «Reglamento QA segunda pasada» con Valentina aprobada, cuenta BBVA QA creada y eliminada, servicio limpio `c66655db` finalizado con su viaje `f76416e7`, y el alias de red `colombia-sexys.storage` anadido al contenedor de almacenamiento.

## S6. Casos sin ejecutar en la segunda pasada

236 siguen en PENDIENTE. En particular: REF-01 a REF-06; DIS-02, 04, 07, 09, 10, 11, 13; MAN-02 y MAN-07; GRP-04 a GRP-07 y GRP-10; casi todo ADM (08 a 19, 23, 24, 27, 28, 29, 34 a 36); FIN-03, 07 a 10, 14, 15, 18, 19; PUB-10 a PUB-12; RET-01 a RET-08; CAND-01 a CAND-04; JEF-04 a JEF-06, 10, 13 a 15; REGL-04 y REGL-07; y el resto de CLI, CAT, CHAT, SRV, UI y PWA.

---

# Tercera pasada (1 de diciembre de 2026)

## T1. Entorno y cambios

- Misma pila `colombia-sexys-local` (base `colombia_sexys_qa2`), sin reconstruir imagenes y sin tocar la pila de desarrollo. No se uso `down -v`.
- Viewport real: 500 x 860. `resize_window` a 390 informa exito pero el viewport no cambia. Las mediciones a 390 px se hicieron cargando cada ruta en un iframe de 390 px de ancho (ancho de layout real). No hay prueba a ancho de escritorio en esta pasada.
- ARREGLO DE ENTORNO (sin tocar codigo): el bloqueo de PUB-02 y dependientes se debia a que el cliente S3 usa host virtual (`colombia-sexys.storage`) y SeaweedFS no tenia dominio. Se anadio `-s3.domainName=storage` y el alias de red `colombia-sexys.storage` al servicio `storage` en el compose de la pila local (copia de seguridad en `docker-compose.local.yml.bak`) y se recreo solo ese contenedor; el volumen conservo los datos. Desde entonces la subida de medias funciona (chat y publicaciones). PUB-06, PUB-07 y PUB-08 quedan desbloqueados pero no se ejecutaron.
- Contrasena de los clientes QA: `ClienteQa2026` (la de `Demo-Local-2026!` solo vale para usuarios demo).
- Se uso la API o SQL solo donde lo dice cada fila: invitados 2 y 3 de REF-05 (SQL), cierre de conversacion de CHAT-23 (SQL), edad no confirmada de CLI-10 (SQL, restaurada), geolocalizacion, `fetch` y portapapeles sustituidos por script (REF-01, CHAT-14, CHAT-16, CHAT-20) y `confirm` sustituido en RET-03.
- Mensaje de rafaga del CHAT-25 y subida de fotos en el chat y el editor se hicieron inyectando archivos o texto en los campos reales y pulsando los botones de la interfaz.

## T2. Resumen de la tercera pasada

Filas tocadas: 67 (63 que estaban PENDIENTE y 4 que estaban BLOQUEADO). De ellas, 2 FALLA (REF-04, PWA-07) y 9 NO PROBABLE o NO CONCLUYENTE (REF-06, CAND-03, SRV-02, PUB-09, CLI-09, CLI-11, CLI-12, CHAT-18, CHAT-29); el resto PASA o PASA parcial. Detalle por area (solo lo ejecutado ahora):

| Area | Ejecutados | PASA | PASA parcial | FALLA | No probable / no concluyente |
|---|---|---|---|---|---|
| REF | 6 | 2 | 2 | 1 | 1 |
| RET | 6 | 3 | 3 | 0 | 0 |
| CAND | 4 | 2 | 1 | 0 | 1 |
| CLI | 11 | 8 | 1 | 0 | 3 |
| CAT | 9 | 5 | 4 | 0 | 0 |
| CHAT | 12 | 6 | 4 | 0 | 2 |
| SRV | 6 | 3 | 2 | 0 | 1 |
| UI | 1 | 0 | 1 | 0 | 0 |
| PWA | 4 | 0 | 3 | 1 | 0 |
| ADM, FIN, JEF, PUB | 8 | 3 | 5 | 0 | 0 |

(Las cifras por area son aproximadas a la fila; la fuente es el estado de cada caso en `docs/PLAN-CASOS-DE-PRUEBA.md`.)

## T3. Recuento total acumulado (434 casos)

| Estado | Casos |
|---|---|
| PASA | 172 |
| PASA parcial | 38 |
| FALLA | 18 |
| BLOQUEADO | 17 |
| NO PROBABLE | 10 |
| NO CONCLUYENTE | 5 |
| NO APLICA | 1 |
| PENDIENTE | 173 |

Total con estado asignado: 261 de 434. Quedan 173 sin ejecutar.

Por area (PASA / parcial / FALLA / BLOQ. / otros / PENDIENTE): ADM 6/5/2/0/0/23; AUTH 13/0/1/3/0/12; CAND 2/1/0/0/1/0; CAT 9/3/1/0/0/3; CHAT 12/4/0/8/2/6; CHO 7/0/1/0/0/16; CLI 10/1/0/0/3/0; DIS 4/2/0/0/0/7; EMP 11/0/1/0/0/18; ENT 6/0/0/0/0/0; FILE 1/0/0/0/0/6; FIN 5/3/2/0/1/8; GRP 2/1/1/1/0/5; JEF 6/3/1/0/0/5; MAN 3/1/1/0/0/2; PERM 15/0/0/0/0/6; PUB 3/2/0/3/1/3; PWA 0/3/1/0/1/2; REF 2/2/1/0/1/0; REG 10/0/0/0/0/10; REGL 3/1/0/0/1/2; RET 3/3/0/0/0/2; RT 3/0/0/0/4/5; SEC 10/0/0/1/0/2; SRV 19/2/3/0/1/18; TRN 5/0/0/1/0/7; UI 2/1/2/0/0/5.

## T4. Defectos nuevos o reconfirmados en esta pasada

### P2
1. **REF-04: codigo de referido invalido se ignora en silencio.** `/registro?ref=NOEXISTE` crea la cuenta, no muestra ningun aviso y no vincula nada. Evidencia: la fila de `referidos` no se crea y la pagina no muestra el texto «Te invitó alguien...».
2. **CAND-02: preguntas sembradas de evaluacion inservibles.** Las opciones de `screening_questions` estan guardadas como texto plano (`["Sí","No"]`); la pagina `/candidata/<token>` las pinta como botones vacios y al pulsar sale «No se pudo enviar tu respuesta. Inténtalo de nuevo.» Con una pregunta creada desde el panel funciona. Lo mismo se ve en el admin: «Opciones de respuesta» con dos vinetas vacias.
3. **RET-05 / siembra de retos:** el reto demo «Más servicios de la semana» se muestra como de «Choferes» pero sus participantes son empleadas (Valentina y Camila); ningun chofer ve un reto.
4. **RET-08:** el jefe no ve los retos creados por el admin (`/jefe/retos` vacio); si es regla de producto, confirmarla.
5. **CAT-07:** tras iniciar sesion desde «Chatear con <modelo>» el cliente cae en `/chats` con un boton «Chatear con...» en vez de abrir el chat directamente.

### P3
6. **PWA-07:** `/` usa `snap-x snap-mandatory` (fila de modelos del hero) y el carrusel del feed `snap-center`; la regla de producto pide scroll natural.
7. **ADM-23 / avisos que tapan el boton (movil):** el aviso de error aparece fijo abajo y cubre «Guardar Pregunta» y «Registrar empleada»; el clic cae en el aviso. Se confirmo con pulsacion real (el boton solo respondio por script).
8. **CAT-06:** el aviso para el visitante se titula «Contenido exclusivo», no «Solo para clientes».
9. **CLI-03:** tras un guardado con exito, el siguiente error de validacion deja los dos mensajes visibles a la vez.
10. **FIN-19:** el dashboard dice «desde 1.000» (punto de millar) en la nota de la comision; el resto del sistema usa coma (es-MX).
11. **UI-10:** la 404 dice «Esta pagina no existe» sin acento y la pestana conserva el titulo del inicio; el 404 del admin ofrece «Volver al catálogo».
12. **SRV-02:** el dialogo de crear servicio del admin usa la validacion nativa del navegador («Please fill out this field.», en ingles segun el idioma del navegador).
13. **PWA-01:** `manifest.webmanifest` (el que sirve por defecto) es el del jefe; `/` no declara manifiesto.

### Reconfirmaciones
- Fotos sembradas del catalogo apuntan a `https://ejemplo.local/...` y no cargan (entorno, no defecto).
- FIN-16: `/jefe/caja` sigue mostrando «Pendiente por entregar 1,022,419» con «Abonar» bloqueado por «Confirma los Ubers pendientes» (coherente con el portal, distinto del 0 de la ficha del admin).

## T5. Casos aun sin ejecutar

173 en PENDIENTE. Incluyen, entre otros: AUTH (12), CHO (16), EMP (18), REG (10), PERM (6), FILE (6), TRN (7), RT (5), DIS (7), GRP (5), MAN (2), REGL (2), SEC (2); ADM (23), FIN (8), JEF (5: JEF-04, 05, 10, 13, 15), SRV (18: SRV-04, 19, 20, 22, 24 a 26, 28 a 34, 38, 40, 42, 43), CAT-10, CAT-11 y CAT-15, CHAT-09, 21, 22, 28, 30 y 31, RET-06 y RET-07, PUB-10 a PUB-12, UI-02, 05, 06, 07 y 09, PWA-03 y PWA-05. PUB-06 a PUB-08 siguen como BLOQUEADO en el documento aunque el almacenamiento ya funciona.

## T6. Datos que dejo esta pasada en `colombia_sexys_qa2`

Clientes `qa.referido`, `qa.refmalo` (con su fila en `referidos`) y dos filas de `referidos` insertadas por SQL para el cliente 1 (tarjeta en «3 de 3»); nombre del cliente 1 cambiado a «QA Uno B»; conversacion con Valentina cerrada por SQL y una nueva con ~20 mensajes «rafaga N» y una foto; dos retos («Reto QA tercera pasada» desbloqueado para Valentina, «Reto jefe QA»); tres evaluaciones de candidata («QA Tercera», «QA Cuarta» completada) y una pregunta nueva en el banco; empleada «Cuarta» (`qa.candidata4@ejemplo.local`, inactiva); una publicacion de Valentina aprobada y publicada con un «Me gusta» retirado; el compose local de la sesion anterior modificado (storage con dominio S3).


---

# Cuarta pasada (1 de diciembre de 2026)

## C1. Entorno y alcance honesto

- Misma pila `colombia-sexys-local` (base `colombia_sexys_qa2`, SeaweedFS con el arreglo de la tercera pasada). No se toco la pila de desarrollo ni se uso `down -v`. Se paro y volvio a levantar solo `colombia-sexys-local-backend-1` para EMP-30.
- Dos origenes con cookies separadas: `localhost:3000` (admin) y `127.0.0.1:3000` (resto de roles, con cierre e inicio de sesion por la interfaz entre roles). Viewport real 500 px; no hubo prueba a 390 px ni a escritorio.
- Se uso la interfaz salvo donde lo dice cada fila: API con `fetch` desde la pagina (PERM-18, PERM-19, EMP-20, SEC-10, SEC-12), SQL (AUTH-10, PERM-19, jornada de jefes, viaje ofrecido a un chofer) y `curl` (FILE-04, CAT-10, AUTH-10). Los botones nativos no se usaron. Inicio de sesion hecho rellenando los campos reales y pulsando el boton.
- Alcance: se tocaron 54 filas de 173 PENDIENTE; quedan 120 PENDIENTE. El orden pedido (AUTH, PERM, REG, EMP, CHO, TRN, RT, SEC, FILE, DIS...) se respeto, pero las areas largas (EMP, CHO, SRV, ADM, FIN, JEF) quedaron muy incompletas: cada flujo multirol cuesta decenas de pasos y se me acabo el presupuesto de la sesion. PUB-06 a PUB-08 no se ejecutaron (siguen BLOQUEADO en el documento aunque el almacenamiento funciona).

## C2. Resumen por area (solo lo ejecutado ahora)

| Area | Ejecutados | PASA | PASA parcial | FALLA | BLOQ. | No probable | Pendiente (tocado) |
|---|---|---|---|---|---|---|---|
| AUTH | 14 | 8 | 1 | 0 | 2 (AUTH-14, 27) | 1 (AUTH-29) | 0 (AUTH-10 parcial) |
| PERM | 6 | 5 | 1 | 0 | 0 | 0 | 0 |
| REG | 10 | 6 | 3 | 0 | 0 | 0 | 1 (REG-15) |
| EMP | 7 | 3 | 3 | 1 (EMP-30) | 0 | 0 | 0 |
| CHO | 4 | 1 | 1 | 2 (CHO-16, 17) | 0 | 0 | 0 |
| TRN | 4 | 0 | 4 | 0 | 0 | 0 | 0 |
| RT | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| SEC | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| FILE | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| CAT, CHAT, PUB, ADM | 6 | 3 | 3 | 0 | 0 | 0 | 0 |

(La fuente es el estado de cada fila en `docs/PLAN-CASOS-DE-PRUEBA.md`; AUTH-10 cuenta como PASA parcial; la suma de AUTH incluye 14 filas tocadas.) Sin ejecutar nada de DIS, GRP, FIN, JEF, SRV, UI, PWA, RET, REGL y MAN en esta pasada, salvo lo anotado en la tabla.

## C3. Recuento total acumulado (434 casos)

| Estado | Casos |
|---|---|
| PASA | 198 |
| PASA parcial | 59 |
| FALLA | 21 |
| BLOQUEADO | 19 |
| NO PROBABLE | 11 |
| NO CONCLUYENTE | 5 |
| NO APLICA | 1 |
| PENDIENTE | 120 |

Con estado asignado: 314 de 434.

## C4. Defectos nuevos o reconfirmados

### P1
1. **EMP-30: si el backend cae, el portal de la empleada expulsa a «Iniciar sesión».** Con el contenedor del backend parado, `/empleada/portal` (sesion abierta) termina en `/ingresar` en vez de «No se pudo cargar tu portal» con «Volver a intentar». Al levantar el backend la sesion seguia viva, asi que no es cierre real de sesion, es una redireccion mal decidida. Evidencia: navegacion con `colombia-sexys-local-backend-1` parado; log del frontend «No se pudo conectar con el servidor backend».

### P2
2. **CHO-16: la encuesta de viaje ofrece viajes caducados y falla en silencio.** La tarjeta «Encuesta de tus viajes» pinta un viaje del 28-nov; «Enviar» no muestra nada y el backend responde 400 «La ventana de calificación y reporte de 24 horas terminó». `driver_trip_surveys` queda en 0 filas.
3. **EMP-19 / CHO-17: con 1 o 2 estrellas (o «Mal») sin comentario, «Enviar» no hace nada ni avisa.** El campo cambia su marcador a «(obligatorio)» pero no hay mensaje por escrito ni peticion. Es el hallazgo 11 abierto.
4. **REG-10: el limite de reenvio de enlace sale como «ThrottlerException: Too Many Requests»** en ingles y con nombre de excepcion, en `/cuenta`.
5. **FILE-04 (seguridad, pila local):** el comprobante y las fotos del chat se sirven por URL sin sesion y el bucket local se puede listar de forma anonima. Depende de la politica del bucket real; confirmar que en produccion es privado o con URLs firmadas.

### P3
6. **CAT-10 / UI-10:** las paginas «no encontrada» (modelo inactiva y slug inexistente) responden HTTP 200 (soft 404).
7. **ADM-14:** subtitulos con nombres de tabla crudos («reportes_conducta y sanciones_disciplinarias», «liquidaciones_deuda»); misma familia que DIS-08.
8. **AUTH-10:** `/admin/choferes` no tiene control para desactivar la cuenta de un chofer (solo disponibilidad y eliminar); el caso lo supone.
9. **AUTH-23:** tras un segundo intento fallido en `/cambiar-contrasena` quedan visibles a la vez dos mensajes de error.
10. **PERM-08:** `/jefe/servicios` redirige al admin a `/admin/dashboard` (confirmar que es intencional).
11. **TRN-13:** la tabla de viajes solo ofrece «Todos / Sin confirmar / Uber»; no hay filtro «Interno».

### Observaciones
- PERM-19: con los dos jefes fuera de jornada, cualquier jefe ve y toma el chat de modelos ajenas (relevo por diseno de `jefeAlcanzaModelo`). Con el jefe titular en jornada el aislamiento funciona (404). Sigue vigente el hallazgo de que los dos jefes sembrados figuran fuera de jornada.
- PERM-18 / CHO-07: un chofer no asignado que pulsa «Aceptar» o «Rechazar» recibe 200 con `aceptado:false` en lugar de un 403.

## C5. Casos aun sin ejecutar (120 PENDIENTE) y por que

- No alcanzaron el tiempo ni el presupuesto de la sesion: EMP-03, 06, 07, 11, 16, 18, 21 a 24, 29; CHO-05, 08, 12 a 15, 18 a 21, 23, 24; TRN-03, 08, 11; RT-05 a 07; SEC-11 (BLOQUEADO, IA); FILE-01 a 03, 05, 06 (necesitan subir archivos); todo DIS (DIS-02, 04, 07, 09 a 11, 13); GRP-04 a 07 y 10; ADM-02 a 06, 08 a 13, 15 a 19, 27 a 29, 34 a 36; FIN-03, 07 a 10, 14, 15, 18; JEF-04, 05, 10, 13, 15; SRV-04, 19 a 22, 24 a 26, 28 a 34, 38, 40, 42, 43; CHAT-09, 21, 22, 28, 31; CAT-11; RET-06, 07; PUB-06 a 08, 11, 12; REGL-04, 07; MAN-02, 07; PWA-03, 05; UI-02, 05 a 07, 09; REG-15 (requiere 5 minutos de esperas).
- Los flujos de varios roles (servicio aceptado > transporte > chofer) quedaron a medias por el coste de montar cada paso: Camila tiene el servicio `e7e3b41b` aceptado y un viaje `38eec7cb` ofrecido por SQL al chofer 1.

## C6. Datos que dejo esta pasada en `colombia_sexys_qa2`

Dos conversaciones nuevas del cliente 1 (con Salome y con Camila, insertadas por SQL); servicio `dbbb7cfd` (Valentina) y `e7e3b41b` (Camila) ofrecidos a la empleada, este ultimo aceptado por ella; viaje `38eec7cb` (interno, ofrecido a Gerardo con expiracion de 30 min); una calificacion de chofer de Valentina; contrasena de `qa.cliente1` cambiada y restaurada a `ClienteQa2026`; `demo.jefe2` con contrasena restablecida y vuelta a `Demo-Local-2026!`; `qa.referido` con telefono cambiado a +52 442 555 0177 y codigos agotados; ubicacion «Ubicacion QA cuarta B» en `/admin/transport`; duda de Salome y respuesta de coordinacion; ubicacion de Valentina fijada a 20.5888, -100.3899; jefes devueltos a `en_jornada=false`.


---

# Quinta pasada (1 de diciembre de 2026)

## Q1. Entorno y alcance honesto

- Misma pila `colombia-sexys-local` (base `colombia_sexys_qa2`, SeaweedFS con el arreglo anterior). No se toco la pila de desarrollo ni se uso `down -v`. Sin cambios de codigo ni commits.
- Dos origenes con cookies separadas: `localhost:3000` (admin) y `127.0.0.1:3000` (jefe 1, jefe 2, Valentina, chofer 1 y cliente 1, con cierre e inicio de sesion por la interfaz entre roles). Viewport real 500 px; no hubo prueba a 390 px ni a escritorio.
- Muchos casos se montaron con `fetch` desde la consola de la pagina con sesion real (cada fila lo dice) y SQL puntual: jornada del jefe 2, reactivar el turno QA, asignar un cliente y fin reciente a dos servicios finalizados (para DIS-09 a DIS-11 y el reporte de EMP-24). Los `confirm`/`prompt` nativos se sustituyeron por script.
- Subida de archivos: se uso la herramienta de subida del navegador con PNG de prueba (foto de modelo, fotos semanales). No admite mas de 10 MB: FILE-03 BLOQUEADO.
- Alcance: se tocaron 74 filas del plan (70 que estaban PENDIENTE y 4 que ya tenian otro estado). Quedan 50 en PENDIENTE.

## Q2. Resumen por area (solo lo ejecutado ahora)

| Area | Filas tocadas | Resultado |
|---|---|---|
| FIN | 8 | PASA: 03. PASA parcial: 08, 10, 14. FALLA: 04, 07, 18. BLOQUEADO: 09 |
| JEF | 3 | PASA: 05, 10. PASA parcial: 04 |
| SRV | 14 | PASA: 30, 33, 34, 38, 42. PASA parcial: 04, 22, 24, 25, 26, 29, 31, 32, 40 |
| DIS | 7 | PASA: 04, 13. PASA parcial: 02, 07, 09, 11. FALLA: 10 |
| PUB | 4 | PASA: 07. PASA parcial: 06, 08. NO CONCLUYENTE: 11 |
| MAN | 2 | PASA parcial: 02. FALLA abierto: 07 |
| REGL, RET | 3 | PASA: REGL-07, RET-06. NO CONCLUYENTE: RET-07 |
| ADM | 10 | PASA: 13, 15, 16, 19. PASA parcial: 02, 03, 08, 17, 18. NO PROBABLE: 36 |
| EMP | 6 | PASA parcial: 06, 18, 21, 24. BLOQUEADO: 07, 11 |
| CHO | 6 | PASA: 19. PASA parcial: 12, 13, 20, 24. NO CONCLUYENTE: 15 |
| TRN | 3 | PASA: 08. PASA parcial: 03, 11 |
| FILE | 4 | PASA: 01. PASA parcial: 06. NO CONCLUYENTE: 02. BLOQUEADO: 03 |
| UI | 4 | PASA parcial: 05, 09. FALLA: 02. NO CONCLUYENTE: 06 |
| GRP, PWA | 0 | no se alcanzaron |

(La fuente exacta es el estado de cada fila en `docs/PLAN-CASOS-DE-PRUEBA.md`.)

## Q3. Recuento total acumulado (434 casos)

| Estado | Casos |
|---|---|
| PASA | 218 |
| PASA parcial | 96 |
| FALLA | 27 |
| BLOQUEADO | 20 |
| NO PROBABLE | 12 |
| NO CONCLUYENTE | 10 |
| NO APLICA | 1 |
| PENDIENTE | 50 |

Con estado asignado: 384 de 434. Subio de 314 a 384.

## Q4. Defectos nuevos o reconfirmados

### P1
1. **FIN-04: no se puede abonar ni deshacer una deuda.** En la ficha `/admin/dinero/<id>`, «Abonar» y «Deshacer la deuda entera» + «Confirmar borrado» responden 500 en el backend: `POST /liquidations/employees/<id>/debts/<deuda>/payments` y `DELETE .../debts/<deuda>` con «FOR UPDATE cannot be applied to the nullable side of an outer join». La pantalla muestra «An error occurred in the Server Components render...» en ingles. Mismo patron visual que FIN-05, causa distinta (SQL con `FOR UPDATE` sobre un `LEFT JOIN`).
2. **FIN-07: el detalle del corte por persona no abre.** `/admin/liquidations/<id>?start=...&end=...` muestra «No pudimos cargar esta seccion». Log del frontend: «Event handlers cannot be passed to Client Component props. {record, locked, onUpdated: function}» (`cut-comparison` / `liquidation-record-editor`, que reciben `onUpdated` desde un Server Component). Bloquea por interfaz FIN-09 (porcentaje de la empresa) y FIN-10 (destinar paga a la deuda).

### P2
3. **Deshacer la liquidacion semanal deja las deudas como pagadas.** Tras `weekly-settlements/confirm` (con deuda) y `weekly-settlements/undo`, las dos deudas siguen con `status paid` aunque `remainingAmount` es 1,000 y 900 y la ficha las muestra abiertas («Deuda pendiente 1,900»). `/admin/dinero` dice entonces «Deuda del personal 0», distinto de la ficha y del dashboard («Deudas abiertas del personal 1,900»).
4. **DIS-10: el reporte del cliente no llega a `/admin/reports`.** «Reportar un problema» del cliente responde «Recibimos tu reporte...» y guarda en `employee_reports` (origen `cliente`, estado `nuevo`); la pantalla de Disciplina solo lista `conduct_reports`. Solo se ve en `GET /employee-reports`.
5. **EMP-24: el reporte de la empleada falla en silencio.** Con un servicio sin cliente registrado: 400 «La interacción no tiene sujeto»; con uno de mas de 24 h: 400 «La ventana de calificación y reporte de 24 horas terminó». En ambos la pantalla no muestra nada y el boton «REPORTAR AL CLIENTE» se ofrece igual (misma familia que CHO-16/17 y EMP-19). Con descripcion vacia tampoco hay aviso.
6. **CHO-13 / CHO-11: 409 con efecto aplicado, reproducido.** Con el viaje `38eec7cb` (servicio con estado incoherente tras `corregir-estado` y `reasignar-chofer` por admin), `POST /driver-portal/trips/<id>/picked-up` devolvio 409 «El transporte debe estar asignado antes de iniciar el trayecto» y aun asi el viaje quedo `en_curso` (el siguiente intento da 409 «El viaje está en estado: en_curso»); la pantalla del chofer sigue en «LLEGADO». Las transiciones no son transaccionales.
7. **MAN-07 / SRV-40 (abierto, confirmar la regla con producto):** como jefe 2, `GET /manual-services` devuelve las solicitudes del equipo del jefe 1, `GET /services` devuelve servicios de los tres jefes y `POST /services/<de jefe 1>/cancel` da 201.

### P3
8. **UI-02:** `/admin/sentiment-alerts` sigue en ingles («Sentiment», «Alerts») y el titulo de pestaña de todo el panel es «Panel de Administracion» sin acento.
9. **Mensajes de validacion del backend en ingles** (visibles por API): «reason must be longer than or equal to 10 characters», «motivo must be longer than...», «property completed should not exist».
10. **`updated_at` de `servicios` no se actualiza** al aceptar, rechazar o cancelar (siguen con la hora de la siembra, 17:56 y 18:02 UTC, con cambios hechos a las 22:40 UTC).
11. **SRV-26:** `reasignar-chofer` acepta como destino a un chofer con `disponible = false` y deja el viaje `aceptado` sin pasar por oferta.
12. **TRN-11:** la lista de turnos no ofrece reactivar un turno desactivado (se reactivo por SQL).
13. **DIS-07:** el caso del servicio se titula «Reporte de conducta», con una sola version y sin enlaces al expediente.
14. **Formularios con validacion nativa sin texto:** nueva cuenta de jefe, nuevo departamento y modelo vacio no muestran mensaje propio; ademas el aviso rojo de «La contraseña debe tener al menos 8 caracteres.» queda apilado con el de la foto y tapa los botones (reconfirma ADM-23).
15. **EMP-21:** al elegir 13 fotos el formulario se queda en «ENVIAR 12 FOTOS» sin avisar que descarto una.
16. **EMP-18:** tras cerrar el regreso, el portal sigue mostrando un servicio finalizado sin regreso en vez de «No tienes ningún servicio ahora mismo.» (por `regresoSinCerrar` / `HORAS_TRAS_CERRAR`; coincide con el codigo, no con el caso).
17. **SSE en bucle con sesiones mezcladas:** una pestaña con portal de empleada que sigue abierta tras iniciar sesion como jefe en el mismo origen reintenta `GET /realtime/sse/empleada` cada 6 s con 403. Solo por cambio de rol en el mismo navegador, no es uso normal.

### Reconfirmados
- FIN-16 / FIN-18: «Efectivo sin entregar 0» en `/admin/dinero` y en la cabecera de la ficha frente a 1,022,419 en el dashboard, la caja del jefe y el portal.
- La barra lateral del admin no expulso al login en esta pasada.

## Q5. Casos aun sin ejecutar (50 PENDIENTE) y por que

- CAT-11, REG-15 (necesita esperas de 60 s por codigo), CHAT-09, 21, 22, 28, 31, SRV-19, 20, 28, 43, EMP-03, 16, 22, 23, 29, CHO-05, 08, 14, 18, 21, 23, JEF-13, 15, GRP-04, 05, 06, 07, 10, ADM-04, 05, 06, 09, 10, 11, 12, 27, 28, 29, 34, FIN-15, PUB-12, REGL-04, RT-05, 06, 07, FILE-05, PWA-03, 05, UI-07.
- Motivo general: cada uno pide un flujo multirol largo (oferta de viaje a dos choferes, grupo con solicitud del chat, panico con servicio en curso, apelaciones, God Eye con expediente, subida de capturas de Uber desde el jefe) o un entorno que no se pudo montar (despliegue de una version nueva, area segura simulada, 390 px, hora de otro huso). Se priorizo cobertura ancha y se dejaron los de mas de unos 15 pasos.
- GRP y PWA quedaron sin tocar.

## Q6. Datos que dejo esta pasada en `colombia_sexys_qa2`

Servicios nuevos de Valentina (`691c4c89` aceptado con Uber, `03ec25cc` cancelado por jefe 2, `4b9aaaa3`, `3a79f374` aceptado por el jefe, `564b161f` editado a 3 h, `56357427` cancelado y enviado a la papelera (sigue ahi), `8b58a2c0` y `da369c91` cancelados, `3df0a180` cancelado por la empleada); viaje de regreso Uber `9ba6eee1` del servicio `c66655db` cerrado por Valentina; viaje `38eec7cb` con Gerardo en `en_curso` y servicio `e7e3b41b` de Camila en estado incoherente; mensaje de coordinacion a Valentina sin leer; reporte de conducta de Valentina contra `QA Uno` confirmado; un reporte del cliente en `employee_reports`; calificacion de 4 estrellas del cliente; suspension de 48 h a Camila (revocada); publicacion de Valentina aprobada y archivada; 3 fotos semanales en revision; solicitud manual pendiente de Valentina; reto «Reto jefe QA» cancelado; zonas «Centro QA» y «Refugio QA» quitadas; turno QA 24h desactivado y reactivado por SQL; cliente 1 asignado por SQL a los servicios `5ac9b447` y `0f6023ff` (fin de servicio a la hora actual); jornada del jefe 1 cerrada y del jefe 2 abierta y vuelta a cerrar (estados originales); departamento, modelo, jefe, administrador y chofer de prueba creados y eliminados; radio de cobertura de vuelta a 45 km; la sesion del cliente 1 queda abierta en `127.0.0.1`.


---

# Sexta pasada (2 de diciembre de 2026, madrugada UTC)

## X1. Entorno y alcance honesto

- Misma pila `colombia-sexys-local` (base `colombia_sexys_qa2`, SeaweedFS con el arreglo de la tercera pasada). No se toco la pila de desarrollo ni se uso `down -v`. Sin cambios de codigo ni commits.
- Se ejecutaron los 50 casos que seguian en PENDIENTE: ahora los 434 tienen estado. La profundidad es desigual, y por eso hay muchos «PASA parcial»: la mayoria de los casos de varios roles se montaron con un cliente HTTP (`curl` con las cookies y el `x-csrf-token` de cada rol, contra el backend en el puerto 4000), no pulsando botones. Cada fila del plan dice cuando fue por API.
- Por la interfaz (Chrome; `localhost:3000` para el admin y `127.0.0.1:3000` para el resto): God Eye, sancion con multa, servicios extra y limite de galeria del modal de modelo, estado de agencia, fotos semanales (`/admin/fotos` y modal), evidencias, reglamento, perfil del admin, portal de Camila (en curso, panico, cuestionario, 390 px), apelacion y version de Valentina, editor de publicaciones, bandeja del jefe (tomar y devolver la IA, envio sin conexion, dos pestañas), chat del cliente (mensajes anteriores) y portal del chofer (apelacion, 390 px).
- Anchos: la pestaña estaba en 1424 x 692 (escritorio). Para 390 px se cargo cada ruta en un iframe de 390 x 844 del mismo origen (ancho de layout real, sin area segura ni teclado).
- Trucos: `confirm`/`prompt` sustituidos por script; `fetch` forzado a fallar una vez (CHAT-21); un observador de mutaciones para capturar toasts de `sonner` (y asi demostrar que en el portal no hay ninguno).
- Preparaciones por SQL o API (tambien anotadas en cada fila y en X6): estado operativo `en_curso` de un servicio sembrado (EMP-03), calificacion de 1 estrella y reporte de conducta para apelar (EMP-22, EMP-23, CHO-18), ubicacion fresca y disponibilidad de choferes, turnos inactivos y luego restaurados (CHO-21), 40 mensajes antiguos (CHAT-22), Cuarta y Salome temporalmente disponibles y en catalogo para el grupo (GRP-05 a GRP-07), catalogo apagado y encendido (CAT-11).
- REG-15 corrio en segundo plano: 6 pedidos de codigo con 62 s de espera entre cada uno.

## X2. Resumen por area (solo lo ejecutado ahora)

| Area | Filas | PASA | PASA parcial | FALLA | BLOQUEADO |
|---|---|---|---|---|---|
| ADM | 11 | 06, 09, 11, 12, 27, 34 | 04, 05, 10, 28, 29 | - | - |
| GRP | 5 | 05 | 04, 07 | 06 | 10 |
| EMP | 5 | 03, 16 | 29 | 22, 23 | - |
| CHO | 6 | 21 | 05, 14, 23 | 08, 18 | - |
| SRV | 4 | 20 | 19, 28, 43 | - | - |
| JEF | 2 | - | 13 | - | 15 |
| CHAT | 5 | 09, 21, 22 | 28, 31 | - | - |
| RT | 3 | 07 | 06 | - | 05 |
| Sueltos | 9 | CAT-11, FIN-15 | PUB-12, FILE-05, UI-07 | REG-15, REGL-04 | PWA-03, PWA-05 |
| Total | 50 | 17 | 21 | 7 | 5 |

## X3. Recuento total final (434 casos)

| Estado | Casos |
|---|---|
| PASA | 235 |
| PASA parcial | 117 |
| FALLA | 34 |
| BLOQUEADO | 25 |
| NO PROBABLE | 12 |
| NO CONCLUYENTE | 10 |
| NO APLICA | 1 |
| PENDIENTE | 0 |

Con estado asignado: 434 de 434. Solo 235 son PASA completos; los 117 «PASA parcial» llevan escrito en el plan lo probado y lo no probado.

Por area (PASA / parcial / FALLA / BLOQ. / otros): ADM 16/17/2/0/1; AUTH 20/2/1/5/1; CAND 2/1/0/0/1; CAT 10/5/1/0/0; CHAT 16/6/0/8/2; CHO 10/8/5/0/1; CLI 10/1/0/0/3; DIS 6/6/1/0/0; EMP 15/9/4/2/0; ENT 6/0/0/0/0; FILE 2/3/0/1/1; FIN 7/5/5/1/1; GRP 3/3/2/2/0; JEF 8/5/1/1/0; MAN 3/2/2/0/0; PERM 20/1/0/0/0; PUB 5/5/0/0/2; PWA 0/3/1/2/1; REF 2/2/1/0/1; REG 16/3/1/0/0; REGL 4/1/1/0/1; RET 4/3/0/0/1; RT 6/1/0/1/4; SEC 11/1/0/1/0; SRV 25/14/3/0/1; TRN 6/6/0/1/0; UI 2/4/3/0/1.

## X4. Defectos nuevos o reconfirmados

### P1
1. **Los portales de la empleada y del chofer no pintan ningun aviso (`toast`).** `/empleada/portal` y `/chofer/portal` no montan `<Toaster>` de `sonner`: solo lo montan `/empleada/servicio`, `/empleada/ajustes`, `/chofer/servicio`, `/chofer/ajustes`, `/jefe` y `/admin`. Evidencia: `document.querySelectorAll('[data-sonner-toaster]').length` da 0 en `/empleada/portal` y en `/chofer/portal`; la busqueda de `Toaster` en `catalogo-cs/app` solo lista esas paginas. Efecto: EMP-22 (apelar), EMP-23 (version) y CHO-18 hacen la accion (en la base `appeal_status` queda `pending` y `subject_statement` se guarda) pero no avisan; el texto corto tampoco da ningun mensaje. Es la causa raiz de los «falla en silencio» de EMP-19, EMP-24, CHO-16 y CHO-17 de pasadas anteriores (el hallazgo 11 abierto).
2. **`FOR UPDATE cannot be applied to the nullable side of an outer join` en mas de un flujo.** Ahora tambien en `PUT /group-services/services/<id>/transports` («Guardar transportes», GRP-06): 500. Misma causa que FIN-04 (abonar o deshacer deuda): `manager.find(Viajes, { relations: { passengers: true }, lock: { mode: 'pessimistic_write' } })` en `GroupServicesService.configureTransports` (`group-services.service.ts`, cerca de la linea 1518). Hay unos 48 usos de `pessimistic_write` en el backend; conviene revisar todos los que combinan `relations` o `leftJoin` (con `lock: { mode, tables: [...] }` o consultando las relaciones por separado).
3. **El modal de edicion de modelo muestra los datos de otra modelo.** En `/admin/modelos`, abrir «Editar» de una modelo y despues, sin recargar, «Editar» de otra deja el titulo de la segunda («Editar Modelo: Valentina») con los campos de la primera (nombre artistico, jefe y departamento de la primera). Medido tras recargar: apertura 1 «Camila» con sus datos; apertura 2 titulo «Valentina» con el nombre artistico «Camila». Antes se vio el modal titulado «Camila» con el formulario de «Cuarta» (nombre real «Candidata Cuarta», tarifa 2000); «Guardar Perfil» solo fallo por «La foto principal es obligatoria.», y la base de Camila quedo intacta. Riesgo: guardar sobreescribe a una modelo con los datos de otra. Las aperturas y cierres se hicieron con clics por script, no con el raton real.

### P2
4. **REG-15: el sexto codigo da «ThrottlerException: Too Many Requests» en ingles** (429 del throttler de 5 por hora de `send-code`) en vez de «Pediste demasiados codigos hoy. Inténtalo mañana». Misma familia que AUTH-09 y REG-10.
5. **CHO-14: un viaje de regreso sin ubicacion de cliente nunca se oferta y nadie se entera.** El log dice `[dispatchViaje] Ubicacion de cliente faltante para viaje de regreso`; el viaje queda `notificado` sin chofer, `return-transport` respondio 201 y el jefe no ve ningun aviso. Un segundo intento de `return-transport` da 409.
6. **CHO-08 / CHO-07: «Aceptar» una oferta caducada o ya reasignada responde 200 con `aceptado:false` y «Otro chofer tomo este viaje primero.»,** en vez de «Expirada» / «Esa oferta ya no esta disponible.». Reconfirma CHO-07.
7. **REGL-04:** al volver a un cuestionario a medias el portal retoma directo en la pregunta; «Tienes un intento a medias.» y «Continuar» solo se pintan si no hay pregunta cargada (`Cuestionario.tsx`, `Portada`), asi que el texto del caso no aparece nunca en este flujo.
8. **ADM-05:** con multa de 0 el boton «Confirmar Sancion» solo se deshabilita; no sale «El monto de la multa debe ser mayor a 0». La API responde en ingles («fineAmount must not be less than 1»).
9. **ADM-34:** el modal «Mi Perfil» del admin abre con Nombre y Apellido vacios aunque el usuario es «Ana Demo Admin» (guardar vacio da el error esperado).
10. **SRV-20:** cambiar un viaje de Uber a chofer y de vuelta a Uber borra plataforma, link y costo del Uber original sin avisar (el viaje de ida paso de «Uber $120» a «pendiente de plataforma, link y costo»).

### P3
11. **ADM-11:** «No puedes subir mas de 20 fotos a la galeria» sin acentos.
12. **ADM-28:** subtitulo con nombres de tabla crudos («fotos_semanales con estado pendiente», «fotos_semanales - revisado_por_user_id») en `/admin/fotos`; misma familia que DIS-08.
13. **UI-07:** «Ordenado por lo que se rompe antes» en el centro de mando del admin es coloquial.
14. **SRV-43:** en el dialogo «Crear servicio» a 390 px, «Confirmar y Crear» no es fijo; hay que recorrer 1069 px de formulario en 661 visibles.
15. **GRP-07 / JEF-13 / SRV-19:** validaciones del backend en ingles por API («reason should not be empty», «amount must not be less than 0.01»).
16. **ADM-04:** la seccion God Eye no tiene pestaña de clientes (solo Empleadas, Choferes y Jefes), contra lo que pide el caso.
17. **CHO-05:** el rechazo devuelve «Oferta rechazada.» sin «Se la ofrecemos a otro chofer.».

### Casos del plan desactualizados
- **GRP-04:** `POST .../catalog` responde 409 «El jefe elige a las modelos desde el panel; el cliente no recibe catalogo». «Catalogo enviado» ya no existe por diseño.
- **CHAT-09:** el cliente no ve un aviso de cambio de atencion al devolver la IA, salvo la frase del personaje («Dame un momentito, mi vida, y te respondo.»); coherente con el commit que quito los avisos al cliente.

### Observaciones
- Con ambos jefes fuera de jornada, los servicios nuevos quedan a cargo del admin y el jefe 1 recibe 409 «No puedes modificar este viaje» al subir capturas de Uber (FILE-05, SRV-19). Se ve como un error sin explicacion.
- Los dos servicios en curso sembrados de Camila tienen `estado_operativo` `preparacion`, por lo que el portal los filtra: EMP-03 solo se reproduce corrigiendo ese dato.
- En `/chofer/portal` aparece el glifo ★ en la calificacion; no es un emoji.

## X5. Casos sin ejecutar o a medias, y por que

- JEF-15 (BLOQUEADO): la solicitud nueva del chat nace de la IA, que no esta en la pila.
- GRP-10 (BLOQUEADO): exige un comprobante de transferencia de un grupo desde el chat del cliente (analisis de imagen) y el flujo de reserva completo.
- RT-05 (BLOQUEADO): `access_token` es httpOnly y no se puede borrar (como AUTH-12).
- PWA-03 (BLOQUEADO): exige reconstruir y recrear el frontend para cambiar el build id; no se hizo para no arriesgar la pila.
- PWA-05 (BLOQUEADO): el area segura no se puede simular sin DevTools ni cambios de codigo.
- Parciales relevantes: CHAT-28 (sin IA no se ve que el bot «deje de responder»), CHAT-31 (sin teclado virtual), GRP-07 (faltaba una tercera empleada para completar el retiro), RT-06 (solo jefe y cliente), SRV-28 (sin «En camino» ni «Llegada»), JEF-13 (sin alerta ni toast de la interfaz), SRV-19 y FILE-05 (por API, no por el cargador de la interfaz), CHO-05 / CHO-08 / CHO-14 (por API).

## X6. Datos que dejo esta pasada en `colombia_sexys_qa2`

- Multa de 500 aplicada a Valentina (ADM-05); catalogo y estado de Camila y Valentina restaurados; reglamento de empleada editado («Clausula nueva sexta pasada», nueva clave de publicacion; Camila, Salome y Cuarta con el cuestionario pendiente y Camila con un intento en curso); fotos semanales: 2 aprobadas publicas, 2 exclusivas, 2 rechazadas y 1 borrada, y una pendiente de Salome; borrador de publicacion de Valentina con 5 imagenes (sigue como borrador).
- Calificacion de 1 estrella y reporte de conducta (`nuevo`) contra Valentina, con apelacion `pending` y version registrada; calificacion de 1 estrella y reporte contra el chofer Gerardo, con apelacion `pending`.
- Servicios: `691c4c89` con captura de Uber y tarifa 180 (otra vez Uber, sin datos de plataforma); `0d77f70d` (grupal de Cuarta y Salome, iniciado y cancelado; solicitud grupal `6c772f3d` confirmada); `4b9aaaa3` de Valentina finalizado con viaje de ida y de regreso finalizados; `564b161f` con viaje interno aceptado por el chofer 2; servicio `deadbeef-...076` de Camila finalizado por el control manual (con prorroga y 1 h extra).
- Cliente 1: baneo permanente aplicado y revocado; 40 mensajes antiguos en la conversacion con Valentina; mensajes de prueba («RT07...», «CHAT21...»); una solicitud de grupo y su cotizacion en el chat. Deuda «QA FIN-15 deuda» de 100 para Valentina. Cuenta `qa.reg15.<n>@ejemplo.local` (clave `ClienteQa2026`) con 5 codigos de telefono pedidos.
- Choferes con ubicacion actual (20.60, -100.40) y disponibles; turnos restaurados (280 y «Turno QA 24h» activos, 281 inactivo); Cuarta y Salome de nuevo no disponibles y fuera de catalogo; el servicio sembrado `deadbeef-...076` conserva `estado_operativo` finalizado.
- Sesiones: la pestaña de `127.0.0.1` queda con el chofer 1 abierto y la de `localhost` con el admin.


---

# Verificacion de correcciones (2 de diciembre de 2026)

## V1. Entorno y como se verifico que corria el codigo nuevo

- Pila `colombia-sexys-local` (base `colombia_sexys_qa2`). Se reconstruyeron SOLO las imagenes `colombia-sexys-local-backend` y `colombia-sexys-local-frontend` desde el arbol de trabajo (`docker compose -f <compose de la sesion> build backend frontend`) y se recrearon solo esos dos contenedores con `up -d --no-deps`. Base, almacenamiento y volumenes intactos; sin migrar ni sembrar. La pila de desarrollo `colombia-sexys` no se toco; no se uso `down -v`.
- Comprobacion del codigo: `dist/liquidations/liquidations.service.js` del contenedor contiene `bloquearDeuda` (4 apariciones); el codigo fuente del arbol tiene `<Toaster>` en `app/empleada/portal/page.tsx` y `app/chofer/portal/page.tsx`; en el navegador la region «Notifications» de sonner ya existe en ambos portales y se vieron avisos reales.
- Viewport real 500 x 692 (ancho movil); no hubo prueba de escritorio. Dos origenes: `localhost:3000` (admin) y `127.0.0.1:3000` (chofer, jefe 1, Valentina), con cierre e inicio de sesion por la interfaz. Todo lo siguiente se hizo pulsando la interfaz, salvo lo dicho.

## V2. Resultado por defecto

| Defecto | Resultado | Evidencia |
|---|---|---|
| P1 FIN-04: abonar y deshacer deuda (`FOR UPDATE` con outer join) | CORREGIDO | «Abonar» 40 a una deuda de 100: toast «Abonados 40», deuda «Debe 60». «Deshacer» el abono: «Abono deshecho». «Deshacer la deuda entera» + «Confirmar borrado»: «Deuda deshecha». El log del backend no muestra ningun 500 ni `FOR UPDATE`. |
| P1 descuento de deuda al confirmar el corte semanal | CORREGIDO | En `/admin/liquidations` > Hoja de corte > Valentina, con una deuda de 300 abierta y 50 % destinado a la deuda: «Liquidacion semanal confirmada» y «De este corte se descontaron 300 (50 % de su paga) para saldar la deuda»; en base `debt_offset` 300, `debt_percentage` 50, deuda `paid`. Desde la ficha, «Marcar como pagada» y «Deshacer liquidacion» tambien funcionan (sin 500). |
| P1 GRP-06: `PUT /group-services/services/:id/transports` | CORREGIDO | Jefe 1, `/jefe/grupos`, grupo de Luis: «Guardar transportes» da «Transportes de regreso actualizados» y crea el viaje de regreso; una segunda pulsacion, con el viaje ya existente (la ruta que bloqueaba filas con `relations`), tambien pasa. Sin 500. Con el servicio en `agendado` da 409 «El servicio ya no admite cambios de transporte» (regla de negocio, no defecto); para probar se puso el servicio `deadbeef-...077` en `en_curso` por SQL y luego se devolvio a `agendado` y se cancelo el viaje creado. |
| P1 `<Toaster>` ausente en `/empleada/portal` y `/chofer/portal` | CORREGIDO | Se ven avisos reales en ambos portales (lista abajo). |
| EMP-22 apelar | CORREGIDO | Texto «no»: «Explica un poco mas: quien lo revise solo tiene esto.». Texto valido: «Apelacion enviada. La va a revisar un jefe.». Se apelo la calificacion de 2 estrellas que genero la propia encuesta del chofer. |
| EMP-23 dar version | CORREGIDO | «no»: «Escribe al menos 15 caracteres»; valida: «Tu version quedo registrada». |
| EMP-19 1 estrella sin comentario | CORREGIDO | «Con una o dos estrellas hace falta que cuentes que paso.» |
| EMP-24 reportar al cliente | CORREGIDO | Vacio: «Cuenta que paso: quien lo revise solo tiene esto.»; categoria repetida: «Ya existe un reporte de esta categoria para la interaccion»; otra categoria: «Reporte enviado. Lo va a revisar un jefe.» |
| CHO-16 encuesta de viaje | CORREGIDO en el aviso; queda un P3 | Viaje del 01-dic: «Encuesta enviada» y fila en `driver_trip_surveys`. Viaje del 28-nov: toast «La ventana de calificacion y reporte de 24 horas termino». Persiste que la tarjeta ofrece ese viaje caducado. |
| CHO-17 «Mal» sin comentario | CORREGIDO | «Cuenta que paso cuando algo salio mal.»; con comentario se guarda con vestimenta «mal». |
| CHO-18 reputacion del chofer | CORREGIDO en «Dar mi version»; apelar NO REPETIDO | «Dar mi version»: «Escribe al menos 15 caracteres» y «Tu version quedo registrada». «Apelar esta» no se pudo repetir: la apelacion del chofer ya estaba pendiente. |
| P1 modal de modelo con datos cruzados | CORREGIDO | En `/admin/modelos`, con clics reales y sin recargar: Camila (titulo «Editar Modelo: Camila», nombre real «Elena Gomez», artistico «Camila», jefe 1), luego Valentina («Daniela Restrepo», «Valentina», jefe 1 y secundario jefe 2), luego Cuarta («Candidata Cuarta», «Cuarta», sin jefe) y otra vez Camila: en las cuatro aperturas titulo y campos coinciden. No se guardo nada. |

## V3. Regresiones en pantallas vecinas

Ninguna evidente. `GET` de `/admin/dashboard`, `/admin/dinero`, `/admin/liquidations`, `/admin/modelos`, `/admin/choferes`, `/admin/reports`, `/admin/transport`, `/admin/regulations`, `/admin/clientes`, `/admin/liquidations/<id>` (detalle por persona) y `/empleada/portal`, `/servicio`, `/ajustes`, `/historial` dan 200 sin el texto de error («No pudimos cargar», «An error occurred»). La barra lateral del admin no expulso al login. Con el chofer 1, el resumen, la encuesta y la reputacion cargan bien; la lista de dinero mantiene sus cifras.

## V4. Defectos nuevos o que siguen abiertos

1. **FIN-04 / deshacer la liquidacion, P2 (ya conocido, sigue abierto):** al deshacer la liquidacion semanal con descuento de deuda, la deuda («Deuda QA verificacion corte» de 300) queda `status paid` en base y la ficha sigue mostrando «Deuda pendiente 2,200», mientras `/admin/liquidations` dice «Deuda remanente 0 / Sin saldos abiertos» y la deuda del personal en `/admin/dinero` es 100. Misma familia que el hallazgo 3 de la quinta pasada.
2. **FIN-16, P1 (sigue abierto):** el portal de Valentina muestra «Debe: 1,022,519» y la ficha de dinero «Efectivo por entregar 1,022,519 pendientes» mientras la cabecera de esa ficha y `/admin/dinero` dicen 100.
3. **CHO-16, P3:** la encuesta de viaje sigue ofreciendo viajes de mas de 24 h que el backend rechaza; ahora el rechazo se explica, pero el viaje no deberia ofrecerse.
4. **`/jefe/grupos`, P3:** la solicitud grupal sembrada muestra «No se pudo cargar la conversacion grupal» (la solicitud no tiene `conversation_id`); no impide configurar transportes.
5. **Efecto de entorno:** `en_jornada` queda en `true` para `demo.jefe2` y `demo.jefe1` tras entrar como jefe 1 (el jefe 1 lo devolvi a `false` por SQL; el jefe 2 aparecia ya en `true` al revisar y no se toco).

## V5. Que no se probo en esta pasada

FIN-07 (detalle por persona) por interfaz mas alla de comprobar que carga sin el texto de error; el descuento de deuda con otros porcentajes; la regresion visual a 390 px y a escritorio; CHO-18 «Apelar esta» y «Reportar a administracion» (inexistente); un grupo con cobro por zona o con transportes de ida.

## V6. Datos que dejo esta pasada en `colombia_sexys_qa2`

Deuda «Deuda QA verificacion corte» (300, `paid`) para Valentina; la deuda «QA FIN-15 deuda» (100) quedo borrada; una encuesta de viaje del chofer 1 sobre Valentina (vestimenta «mal», 2 estrellas) con su apelacion de Valentina (`pending`) y la version corregida; reporte de conducta de Valentina contra el cliente (categoria demora/impuntualidad); version del chofer sobre su reporte; viaje de regreso del servicio `deadbeef-...077` (cancelado); la sesion del navegador queda con Valentina en `127.0.0.1` y el admin en `localhost`.



---

# Verificacion de la segunda tanda y rol auditor (2 de diciembre de 2026)

## W1. Entorno y como se verifico el codigo nuevo

- Pila `colombia-sexys-local` (base `colombia_sexys_qa2`). Se reconstruyeron SOLO las imagenes backend y frontend desde el arbol de trabajo sin commit y se recrearon solo esos contenedores (`up -d --no-deps`). No se toco la pila de desarrollo ni se uso `down -v`.
- Migraciones ejecutadas con `typeorm migration:run -d dist/data-source.js` dentro del contenedor backend: `CorregirDatosSembradosDelQA1900000000012` y `RolAuditor1900000000013` (esta anade `auditor` a `usuarios_rol_enum`). Codigo nuevo comprobado: `dist/auth/guards/solo-lectura-del-auditor.js` existe y `roles.guard.js` menciona `auditor`.
- Auditor demo creado por SQL copiando el patron de `demo.jefe1` (mismo hash de clave demo, `en_jornada` false, id `deadbeef-0000-4000-8000-0000000000a1`).
- Viewport real 500 px; 390 px por iframe. Origenes: `localhost:3000` (admin) y `127.0.0.1:3000` (resto). Mucho de lo siguiente fue por `fetch` desde la consola de una sesion real o con `curl` contra `:4000` (se dice en cada fila). No se probo escritorio ancho.

## W2. Verificacion de correcciones

| Caso / defecto | Resultado | Evidencia |
|---|---|---|
| FIN-07 detalle por persona | CORREGIDO (parcial) | `/admin/liquidations/<id>?start=..&end=..` abre con desglose y porcentaje; «Revisar registro de oficina» expande el editor. No se guardo ningun cambio, asi que el guardado no se probo |
| FIN-16 efectivo por entregar | CORREGIDO | Portal «Debe: 100» y «Efectivo por entregar 100», ficha 100 y `/admin/dinero` 100 (antes 1,022,519 contra 100) |
| FIN-16 ganancia | NO CORREGIDO | Portal «Ganancias mes 866,491»; corte semanal del admin y del auditor 866,141. Diferencia de 350 en el mismo periodo. No se vio lo provisional por separado |
| Deshacer corte semanal con deudas | NO CORREGIDO | Caso limpio por API admin: deuda nueva de 200 para Camila, `weekly-settlements/confirm` con 50 % (`debtOffset` 200, la deuda pasa a `paid` sin filas de abono), luego `undo` 201 `undone:true`. La deuda queda `paid` en base y la ficha la lista `paid` con `remainingAmount` 200; `/admin/dinero`, `/admin/liquidations` y `/auditor/dinero` dicen deuda del personal 0 mientras la ficha de Valentina dice 2,200 pendientes |
| EMP-30 | CORREGIDO | Backend parado: `/empleada/portal` y `/chofer/portal` muestran «No se pudo cargar tu portal» + «Volver a intentar», sesion conservada; al levantarlo el reintento entra |
| EMP-14 | CORREGIDO (empleada); jefe no probado | Camila, extra de tarjeta 6000: 400 «Un extra no puede superar 5,000. Si el monto es correcto, pide a tu jefe que lo registre.»; 4000: 201 |
| SRV-08 | CORREGIDO | Latitud 999: 400 «La latitud debe estar entre -90 y 90»; cita 2020: 400 «La fecha programada debe ser una fecha y hora futura» |
| SRV-09 | CORREGIDO a medias | Notas de 100 KB: 400 «Las notas no pueden pasar de 2000 caracteres». Un servicio sin cliente ni nombre sigue dando 201 |
| CHO-07 | CORREGIDO | Viaje inexistente: 404 «Viaje no encontrado» |
| CHO-08 | CORREGIDO a medias | Oferta caducada: 200 `aceptado:false` «La oferta expiró.» (ya no culpa a otro chofer; sigue sin ser un 4xx) |
| AUTH-09 | CORREGIDO | 6.o intento: 429 «Hiciste demasiados intentos en poco tiempo. Espera un momento y vuelve a intentarlo.» |
| REG-10 / REG-15 | NO CONCLUYENTE | No se repitieron los envios; el filtro global ya devuelve español (AUTH-09) |
| GRP-03 | NO CORREGIDO | `PATCH group-services/services/<id>/duration` de 4 a 5 h cambia el total (12,000 a 15,000) pero los participantes siguen en 3 h (7,500 y 9,000). Se restauro a 4 h |
| ADM-30 | CORREGIDO | `/admin/kpis`: «Puntuación promedio» 77/100 |
| ADM-05 | NO VERIFICADO | El texto esta en `GodEyeDashboard.tsx`, pero no se llego a abrir la sancion por la interfaz |
| ADM-34 | CORREGIDO | «Mi Perfil (Admin)» abre con «Ana» y «Demo Admin» |
| REF-04 | CORREGIDO | `/registro?ref=NOEXISTE` muestra «El código de invitación del enlace no es válido, así que no se vinculará a quien te invitó. Puedes crear tu cuenta igual.» |
| UI-08 | CORREGIDO | «Cuando tres amigos a los que invitaste...» |
| CAT-16 | CORREGIDO | Sin «Catalogo», «Coordinacion» ni «sancion» sin acento en `/`; titulo «Colombia Sexys, Catálogo Premium de Modelos» |
| UI-10 | CORREGIDO a medias | 404 propia con acento y HTTP 404; `/modelos/no-existe` sigue en HTTP 200 |
| SRV-15 | CORREGIDO | La tarjeta del servicio 000071 «En Curso» no lleva «Confirmar y enviar a empleada» |
| SRV-26 | CORREGIDO | Admin reasigna a chofer disponible: 200; a uno con `disponible=false`: 409 «Ese chofer no está disponible. Elige otro o espera a que termine su viaje.» |
| CHO-14 | NO VERIFICADO | No se monto un viaje de regreso sin ubicacion |
| Toast top-center | CORREGIDO con reserva | El aviso «Auditor creado correctamente.» sale arriba al centro, pero a 500 px tapa la cabecera y el boton de menu mientras esta visible (transitorio) |
| Reglamento sin alimentos ni recetas | CORREGIDO | `regulation_options`, `regulation_questions` y `employee_regulations` no contienen alimento, receta, cocina, utensilio ni higiene; el reglamento publicado en el portal es el de QA |
| CHO-16 (viajes caducados en la encuesta) | NO CORREGIDO | La tarjeta del chofer sigue ofreciendo el viaje del 28-nov |
| Barrido de regresion | PARCIAL | Cargaron sin error: `/admin/dinero`, `/admin/liquidations/<id>`, `/admin/kpis`, `/admin/jefes`, `/auditor/*`, `/empleada/portal`, `/empleada/reglamento`, `/chofer/portal`, `/jefe/servicios`, `/feed`, `/cuenta`, `/`, `/registro`. No se recorrieron todas las pantallas de cada rol |

## W3. Resultados del rol auditor (AUD-01 a AUD-11 en el plan)

- Login: `/ingresar` lleva a `/auditor/cortes`. Abren `/auditor/cortes`, `/auditor/cortes/<id>?start&end`, `/auditor/dinero`, `/auditor/dinero/<id>` y `/auditor/cuenta`; la hoja de corte muestra empleadas (Valentina, Camila) y choferes (Gerardo 160), deudas con «Ver movimientos» y abonos deshechos marcados. Cero botones de operar y sin simulador de porcentaje. Las cifras (889,441 por pagar, efectivo 100, ingreso 1,066,289) son identicas a `/admin/dinero`; el admin ademas ve nombres reales.
- Navegacion: `/admin/*` y `/jefe/*` devuelven a `/auditor`; `/empleada/portal` y `/chofer/portal` tambien al cargar en el navegador. El admin abre `/auditor`.
- Solo lectura: 36 mutaciones, todas 403 «El perfil de auditor es de solo lectura» (incluye push). GET de conversations, staff/conversations, services, evidence, conciliacion, users, settings, records, cash-obligations y driver-settlements: 403. Permitidos: `PATCH users/me` (200; el nombre se restauro a «Aurora»), `PATCH users/me/password` (204; clave restaurada), cierre de sesion y refresh.
- Privacidad: `liquidations/report` del admin trae `nombreReal`, `email`, `telefono`, `lastLoginAt`, `ubicacionLat` y `ubicacionLng`; el del auditor no trae ninguna ni «@».
- Alta: el admin crea un Auditor desde `/admin/jefes` y el nuevo entra; el jefe 1 recibe 403 al crear, editar y borrar un auditor.
- Movil: sin desborde a 390 y 500 px.

## W4. Defectos nuevos y abiertos

### P1
1. **Deshacer el corte semanal con deuda sigue dejando la deuda `paid`** (ver W2). Mismo defecto de la quinta pasada y de V4.1; en este camino la correccion no actua. Efecto visible: las pantallas del admin y del auditor ocultan 2,200 de deuda que la ficha si muestra.
2. **FIN-16 ganancia:** portal 866,491 frente a 866,141 en el corte (350).

### P2
3. **GRP-03** sigue abierto: las filas de participantes no se recalculan al cambiar las horas.
4. **SRV-09:** un servicio sin cliente ni nombre libre se crea (201).
5. **CHO-16:** la encuesta del chofer ofrece viajes de mas de 24 h.
6. **Auditor y `PATCH users/me`:** el auditor puede editar su perfil (nombre, apellido, telefono). Esta marcado `@EscrituraPermitidaAlAuditor()` a proposito; se anota por si «solo lectura» debia incluirlo.

### P3
7. `/auditor/cortes` muestra el nombre de tabla `empleadas_liquidacion_semanal` en el subtitulo (familia DIS-08).
8. `/auditor/dinero` dice «Abre a cualquiera para ver su dinero completo y operar sobre él»: el auditor no opera.
9. Una cuenta de auditor creada por el admin nace con `en_jornada` true y `debe_cambiar_password` true.
10. `liquidations/employees/<id>/money` devuelve nombres de pila de jefes (Beto, Carla, Ana) al auditor; confirmar si cuentan como dato personal.
11. `/modelos/no-existe` responde HTTP 200 (soft 404).
12. El toast top-center tapa la cabecera del admin a 500 px mientras se ve.
13. Entorno: iniciar sesion como jefe 1 pone `en_jornada` true; se devolvio a false para ambos jefes.

## W5. No ejecutado o parcial en esta tanda

ADM-05 por interfaz, CHO-14, REG-10 y REG-15 (mensaje especifico), el jefe registrando un extra por encima del tope, el guardado del editor de registros de FIN-07, el corte de un chofer como auditor a nivel de ficha, la regresion completa de las pantallas de jefe, empleada y chofer, y las pantallas a escritorio.

## W6. Datos que dejo esta tanda en `colombia_sexys_qa2`

Usuario `demo.auditor@ejemplo.local` (Aurora) y `qa.auditor2@ejemplo.local` (Auditor Dos QA, clave demo, debe cambiarla); deuda «Deuda QA auditor corte» de 200 para Camila (`paid`, corte deshecho); extra de tarjeta de 4,000 en el servicio en curso `...071` de Camila (total 7,000); servicio sin cliente `1d100560` creado y cancelado; viaje `ce458686` pasado temporalmente a otro estado y devuelto a `aceptado` con el chofer 31 (pruebas de reasignacion y oferta caducada); grupo `...077` cambiado de 4 a 5 h y devuelto a 4; jefes con jornada en false; sesion del navegador: jefe 1 en `127.0.0.1` y admin en `localhost`. Backend reiniciado dos veces para EMP-30.



---

# Verificacion final (3 de diciembre de 2026)

## Z1. Entorno y como se verifico el codigo nuevo

- Pila `colombia-sexys-local` (base `colombia_sexys_qa2`). Se reconstruyeron SOLO las imagenes backend y frontend desde el arbol sin commit (`docker compose -p colombia-sexys-local build backend frontend`) y se recrearon solo esos dos contenedores (`up -d --no-deps`). No se toco la pila de desarrollo ni se uso `down -v`.
- Codigo nuevo comprobado: `dist/migrations/1900000000014-ReabrirDeudasSaldadasSinAbonos.js` existe en el contenedor y `dist/liquidations/liquidations.service.js` contiene `bloquearDeuda` (4 apariciones).
- Migracion ejecutada con `typeorm migration:run -d dist/data-source.js` dentro del contenedor backend. Antes: «Prestamo QA» (1000), «Deuda QA verificacion corte» (300) y «Deuda QA auditor corte» (200) estaban `paid` sin abonos vivos, y «Adelanto de quincena» (1800) `paid` con 900 de abonos. Despues: las cuatro en `pending` (la ultima con saldo 900); «Lenceria que pidio a cuenta» (600, abonos 600) sigue `paid`. La API de Camila confirmo «Deuda QA auditor corte» pendiente con saldo 200.
- Viewport real 500 px, sin escritorio ancho; el iframe de 390 px NO se uso en esta pasada. Origenes: `localhost:3000` (admin) y `127.0.0.1:3000` (jefe, chofer, Valentina, cliente y auditor, con cierre e inicio de sesion por la interfaz). Cada fila dice cuando se uso `fetch`, `curl` o SQL.

## Z2. Resultado por defecto

| Defecto | Resultado | Evidencia |
|---|---|---|
| P1 deshacer el corte semanal con deudas | CORREGIDO | Interfaz: ficha de Camila con la deuda reabierta de 200; Hoja de corte con 50 % «A la deuda 200», «Liquidacion semanal confirmada» y «De este corte se descontaron 200 (50 % de su paga)»; en base el abono queda vivo (con `settlement_id`) y la deuda `paid`; /admin/dinero baja a 2,200 y la ficha dice «Deuda pendiente 0». «Deshacer liquidacion» + «Si, deshacer»: «Liquidacion deshecha y efectivo devuelto al saldo», ficha «Deuda pendiente 200», base `pending` con el abono borrado. Segunda vuelta por API admin con dos deudas de 200 (una nueva creada por API): confirmar da `debtOffset` 400 y ambas `paid` con 200 pagados; deshacer da `undone:true` y ambas `pending` con saldo 200. Despues /admin/dinero 2,400 y /auditor/dinero 2,600 (2,200 Valentina y 400 Camila) coinciden con las fichas. Reserva: la tarjeta «Deuda remanente» de /admin/liquidations y /auditor/cortes dice 0 y «Sin saldos abiertos» con deuda pendiente (ver Z4.1) |
| FIN-16 ganancia | CORREGIDO | Portal de Valentina «Ganancias mes» 866,141; corte semanal 866,141; /admin/dinero 866,141; ya no 866,491 |
| FIN-16 efectivo por entregar | CORREGIDO | Portal «Efectivo por entregar 100», ficha 100, /admin/dinero 100; los 1,022,419 provisionales se explican aparte y no se suman |
| GRP-03 duracion del grupo | CORREGIDO | Interfaz del jefe 1, servicio `...077`: agendado 4 a 5 h con «Duracion actualizada»: cabecera 5 h, base 15,000, total 15,750, participantes «5 horas · 15,000» y «5 horas · 12,500». Servicio en curso (por SQL), 5 a 6 h: cabecera 6 h, base 18,000, filas a 6 h (18,000 y 15,000). Se devolvio a 4 h y `agendado` (una primera pulsacion de «Guardar» no genero cambio; la segunda si) |
| CHO-16 encuesta caducada | CORREGIDO | Chofer 1: `ratings/pending-employees` devuelve `[]` y la tarjeta «Encuesta de tus viajes» no aparece, aunque la base tiene viajes de mas de 24 h sin encuesta |
| CHO-08 oferta caducada | CORREGIDO en la API; toast NO observado | `POST driver-portal/trips/<id>/accept` con la oferta vencida (SQL): 409 «La oferta expiro.». En la interfaz la tarjeta pasa a «Expirada» con «Aceptar» deshabilitado y luego desaparece, asi que no hay forma de pulsar y ver el toast |
| CHO-14 regreso sin ubicacion | NO VERIFICADO | No se monto el regreso sin ubicacion del cliente |
| SRV-09 servicio anonimo | CORREGIDO | Jefe 1 por API: sin cliente, nombre ni notas (y con notas en blanco) 400 «Indica el cliente, un nombre para el cliente o el motivo del servicio en las notas»; con notas 201 (se cancelo). Dialogo «Sin cliente»: «Confirmar y Crear Servicio» deshabilitado hasta escribir notas; con notas la peticion llega al backend y solo la rechaza «La empleada ya tiene reservado su siguiente servicio» (Camila ocupada), asi que la creacion completa por la interfaz no se vio |
| UI-10 modelo inexistente | CORREGIDO | `curl /modelos/no-existe` 404 con la pagina propia «Pagina no encontrada | Colombia Sexys»; `/modelos/valentina-demo` 200 en 66 ms y 6 ms la segunda vez; `/` 200 en 5-16 ms; `/registro` e `/ingresar` 200; la fila del hero abre su visor |
| Toast abajo-centro | CORREGIDO con reservas | Admin: «Liquidacion semanal confirmada» y «Multa de $10 aplicada...» salen abajo al centro y no tapan la cabecera. Jefe: sale por encima de la barra inferior. Chofer: «Escribe al menos 15 caracteres» abajo, con la «x» para cerrarlo, sin tapar cabecera. Reserva: en el dialogo «Crear Servicio Manual» del jefe a 500 px el aviso tapo el boton «Confirmar y Crear Servicio» mientras era visible. Empleada, auditor y el iframe de 390 px: NO probados (no hubo forma barata de provocar un aviso) |
| Auditor, muestra de AUD | CORREGIDO | Login por la interfaz; `PATCH users/me` ahora 403 «El perfil de auditor es de solo lectura»; POST debts, confirm y services 403; `GET /users` 403; cambio de clave 204 y restauracion 204; `liquidations/report` sin «@», nombre real, correo, telefono, ultimo acceso ni ubicacion; `employees/<id>/money` ya sin nombres de jefes; `/auditor/cortes` sin el nombre de tabla; `/auditor/dinero` ya no dice «operar»; el admin crea un auditor nuevo y nace con `enJornada` false; jefe 1: `GET /users?rol=auditor` da `[]`, el listado general no trae auditores, `POST users` con rol auditor da 403 y `/admin/jefes` lo devuelve a `/jefe` |
| REG-10 reenvio de enlace | CORREGIDO | Cliente `qa.cliente1` por `fetch`: tres 204 y luego 429 «Pediste demasiados enlaces en poco tiempo. Espera una hora antes de pedir otro.» |
| REG-15 codigo SMS | CORREGIDO | Por `fetch`: cinco 204 y luego 429 «Pediste demasiados codigos en poco tiempo. Espera una hora antes de pedir otro.» |
| ADM-05 multa | CORREGIDO | `/admin/dashboard` > Analisis a fondo > Sancionar > «Multa Monetaria»: con monto 0 el boton esta deshabilitado y sale «El monto de la multa debe ser mayor a 0»; con 10: «Multa de $10 aplicada y vinculada a la liquidacion» |

## Z3. Regresion y seguridad de sesion

- Admin (por `fetch` con la sesion real, sin texto de error): `/admin`, `/admin/dashboard`, `dinero`, `liquidations`, `modelos`, `choferes`, `clientes`, `jefes`, `reports`, `transport`, `regulations`, `kpis`, `servicios` y `alerts` responden 200; la barra lateral no expulso al login en toda la pasada. Jefe: `/jefe`, `/jefe/servicios`, `/jefe/grupos` abren (el grupo sigue mostrando «No se pudo cargar la conversacion grupal» por falta de conversacion). Empleada: `/empleada/portal` y `/empleada/ajustes` cargan; el cambio de clave con la actual equivocada muestra «La contrasena actual no es correcta...» en linea. Chofer: Resumen, Viajes y Reputacion cargan; Viajes ya ofrece «Reportar a administracion». Cliente: `/`, `/cuenta`, `/feed`, `/registro`, perfil de modelo 200. Auditor: `/auditor/dinero` y `/auditor/cortes` cargan.
- Sesion: sin cookie, `GET /api/users`, `liquidations/debts` y `services` dan 401 y `POST services` 401; cookie `access_token` falsa 401; `/admin/dashboard`, `/jefe` y `/auditor/dinero` sin sesion 307 a `/ingresar`; `/feed` y `/cuenta` 307 a `/ingresar?siguiente=...`; `/empleada/portal` y `/chofer/portal` sin sesion devuelven 200 pero solo una redireccion a `/ingresar` sin datos; mutacion con sesion y sin `x-csrf-token` 403 «Token CSRF invalido», y con token falso 403; un cliente que abre `/empleada/portal` termina en `/feed`; `/api/health` 200.
- No repetido: AUD-05, AUD-10 y AUD-11 por completo, ni el recorrido de todas las pantallas de jefe, empleada y chofer.

## Z4. Defectos nuevos o que siguen abiertos

1. **P2, `Deuda remanente` en `/admin/liquidations` y `/auditor/cortes`:** la tarjeta dice 0 y «Sin saldos abiertos» mientras la deuda del personal es 2,600 en `/admin/dinero`, `/auditor/dinero` y en las fichas. Solo cuenta lo que dejo un corte confirmado. Para quien compara las cuatro pantallas sigue pareciendo una discrepancia (ya estaba antes; la correccion si arreglo la deuda en si).
2. **P3, tablero `/admin/dashboard`:** «Efectivo calle» 1,022,519.12 «Por liquidar» frente a 100 en el resto de pantallas; incluye lo provisional que el portal ya separa.
3. **P3, toast sobre el boton principal:** en «Crear Servicio Manual» (jefe, 500 px) el aviso de abajo cubre «Confirmar y Crear Servicio» durante su vida. Se puede cerrar y es transitorio.
4. **P3, auditor:** iniciar sesion deja `en_jornada` true (`demo.auditor` y `qa.auditor2` estan en true tras entrar); solo la creacion nace en false.
5. **P3, `GET /users/me`:** responde 400 «Los datos enviados no son validos» con `error: "Database Error"` (la ruta cae en `users/:id`); la ruta valida es `PATCH users/me`.
6. **Observacion, grupo:** «Base» y «Total» de la cabecera no suman a la participante (15,750 con dos participantes de 15,000 y 12,500); no cambio con la correccion y quiza sea el diseno (cobra el grupo la responsable).
7. **Abiertos sin tocar en esta pasada:** CHO-14, la reserva de toasts en empleada, auditor y 390 px, JEF-08, MAN-03, MAN-07, ADM-33, FIN-05, FIN-18, DIS-10, REGL-04, PWA-07, UI-02 y UI-04 (estados sin cambios en el plan).

## Z5. Recuento total final (445 casos: los 434 originales y los 11 de AUD)

| Estado | Casos |
|---|---|
| PASA | 271 |
| PASA parcial | 114 |
| FALLA | 11 |
| BLOQUEADO | 25 |
| NO PROBABLE | 12 |
| NO CONCLUYENTE | 10 |
| NO VERIFICADO | 1 |
| NO APLICA | 1 |
| PENDIENTE | 0 |

El recuento sale de contar el estado final de cada fila del plan (el ultimo veredicto manda); CAT-16 cuenta como PASA por la correccion verificada el 2 de diciembre. No se reevaluaron las filas que no se tocaron en esta pasada, de modo que algunas «FALLA» y «PASA parcial» antiguas pueden estar corregidas sin haberse vuelto a probar.

## Z6. Datos que dejo esta pasada en `colombia_sexys_qa2`

Migracion 14 aplicada (deudas reabiertas); deuda «Deuda QA verificacion final» de 200 para Camila (pendiente) y la liquidacion de Camila confirmada y deshecha dos veces; multa de 10 aplicada por el dashboard a Camila (registro de liquidacion con `is_fine`), por lo que su ganancia semanal baja 10 respecto a los 23,400 usados arriba; servicio `d61ed349` (anonimo con notas, cancelado); grupo `...077` devuelto a 4 h y `agendado`; viaje `ce458686` devuelto a `aceptado` con el chofer 31; auditor `qa.auditor3@ejemplo.local` (clave demo, debe cambiarla); clave de `qa.cliente1` igualada por SQL a la demo, y esa cuenta queda limitada una hora para enlaces y codigos; `en_jornada` true en ambos jefes y en dos auditores; sesion del navegador: auditor en `127.0.0.1`, admin en `localhost`.



---

# Nueva ronda (2 de diciembre de 2026, codigo de main 1b82201)

## N1. Entorno y alcance honesto

- Imagenes `colombia-sexys-local-backend` y `colombia-sexys-local-frontend` reconstruidas desde el arbol actual (`docker compose -p colombia-sexys-local build backend frontend`) y recreados solo esos dos contenedores (`up -d --no-deps`). `typeorm migration:run -d dist/data-source.js`: «No migrations are pending» (012, 013 y 014 ya aplicadas). Codigo nuevo comprobado: existe `dist/liquidations/debt-balance.js`, `GET /liquidations/debt-summary` responde `{total:2600,empleadas:2}` (admin, jefe y auditor) y `GET /users/me` da 200 con sesion de personal y 401 sin sesion (con sesion de cliente da 403: la ruta es solo de personal, por diseno). Pila de desarrollo intacta, sin `down -v`. Base `colombia_sexys_qa2` contaminada por siete pasadas (servicios, deudas, reportes, multas) pero util; no se recreo.
- Ventanas: la pestana inicial queda en 500 x 692. Una pestana nueva abierta por la herramienta salio en 1424 x 692 (escritorio real); `resize_window` sigue sin cambiar el viewport de la pestana original. Escritorio: admin (19 rutas en iframes de 1400 px, sin desborde ni texto de error), auditor (cortes), jefe (11 rutas), empleada (6 rutas), modal «Crear Servicio Manual» y formulario «Solicitar servicio» con el raton real. 390 px por iframe: toast del jefe y de la empleada.
- Muchos casos de seguridad y permisos se hicieron con `curl`/`node fetch` contra el backend (4000) y el frontend (3000) con las cookies de cada rol, o con `fetch` desde la consola de una sesion real del auditor. Cada fila del plan dice cual.
- Presupuesto: no se alcanzo a repetir una muestra amplia de los PASA de todas las areas. Cubierto: PERM (01, 02, 04 a 08, 10 a 14, 19 parcial), AUD (01, 05, 06, 07, 10, 11 parcial), SRV-40 y el aislamiento entre jefes, PUB-06, CHO-07 y CHO-14, y barridos de carga sin error por rol. NO se repitieron: flujos P0 completos de servicios (SRV-01 a SRV-27), TRN, CHAT, REG, CLI, CAT, RT, FILE, SEC completo y casi todo ADM y FIN mas alla de lo indicado.

## N2. Correcciones pedidas

| Defecto / correccion | Resultado | Evidencia |
|---|---|---|
| Tarjeta «Deuda pendiente» de /admin/liquidations igual a /admin/dinero | CORREGIDO | `/admin/liquidations`: «DEUDA PENDIENTE 2,600, 2 empleadas con saldo abierto»; `/admin/dinero`: «DEUDA DEL PERSONAL 2,600»; `/auditor/cortes` a 1424 px: «DEUDA PENDIENTE 2,600». Fichas: Valentina 2,200 y Camila 400 |
| «Efectivo calle» del tablero igual a 100, lo provisional aparte | CORREGIDO | `/admin/dashboard`: «EFECTIVO EN CALLE 100 / Pendiente de conciliar - Provisional: 1,022,419» |
| Toast que sube con un dialogo modal abierto | CORREGIDO | Jefe, «Crear Servicio Manual» a 1424 px y en iframe de 390 px: «La empleada ya tiene reservado su siguiente servicio» sale arriba sobre el modal (12-85 px); el boton «Confirmar y Crear Servicio» esta en 548-600 px, sin solape |
| Toast en empleada | CORREGIDO | «Explica por que no se registro...» arriba en 1424 y en 390 px, sin tapar el boton |
| Toast en auditor | NO PROBADO | El auditor no tiene acciones que den aviso (solo lectura) |
| Auditor no vuelve a `en_jornada` true tras reinicio | CORREGIDO | SQL a false para los tres auditores; login por API y `docker restart` del backend: siguen en false |
| GET /users/me 200 con sesion y 401 sin ella | CORREGIDO | admin, jefe y auditor 200; sin cookie 401; cliente 403 (`@Roles` de personal) |
| FIN-05, errores de Abonar/Deshacer en español | CORREGIDO (Abonar); Deshacer no repetido | Interfaz: Registrar 500 con 100 pendientes da el toast «El abono supera el saldo pendiente» |
| DIS-10, reportes de cliente y chofer en /admin/reports | CORREGIDO | «Reportes de empleadas»: origen Cliente («Reporte QA del cliente: llego tarde», Valentina; otro de Camila) y Chofer; filtro ORIGEN |
| MAN-03, motivo vacio en SolicitarServicio | CORREGIDO | Toast y linea roja «Explica por que no se registro en su momento.» |
| JEF-08, notas largas truncadas con «Ver completa» | NO CORREGIDO en la pantalla pedida | `/jefe/historial` 103,626 caracteres, la nota de 100,015 caracteres sin boton. `NotaTruncada` solo se usa en `TeamOperations` y `service-detail-dialog`. Igual en `/admin/servicios` (104,433) y `/empleada/historial` (102,715) |
| CHO-14 regreso sin ubicacion de cliente | CORREGIDO a nivel de evento; sin aviso visto en pantalla | API admin: 201, log «Ubicacion de cliente faltante», y filas `no_drivers_available` para admin y jefe en `push_notification_events` (status `skipped`, sin VAPID) |
| AUD-05, AUD-10, AUD-11 | PASA (AUD-11 a 1424 px; 390 px no repetido) | Ver plan |
| PUB-06 a 08 con almacenamiento arreglado | PUB-06 PASA por API con PNG real; PUB-07 y PUB-08 no repetidos | Rechazo sin motivo 400 «Indica el motivo del rechazo»; con motivo, `rechazado` |
| Aislamiento entre jefes | CORREGIDO | Jefe 2 cancelando o editando un servicio de Camila (jefe 1, sin secundario): 409 «No puedes gestionar este servicio»; su `GET /services` no trae a Camila ni a Cuarta, solo a Valentina (es secundario) y a Salome. Antes cancelaba (201) |

## N3. Seguridad (SEC, PERM, AUD)

- AUD: con sesion real y rutas reales (debts, payments, records, resincronizar, sanctions, reports, services, users, upload, staff/posts, etc.) todas las mutaciones dan 403; las lecturas operativas 403; `users/me`, `debt-summary` y `report` 200.
- PERM (curl): redirecciones de las matrices sin sesion, jefe, empleada, chofer, cliente y admin correctas; 403 en las APIs de roles equivocados. Observacion: `/empleada/portal` y `/chofer/portal` sin sesion responden 200 con solo una redireccion a `/ingresar` (no 307).
- SEC: no se repitieron SEC-01 a SEC-13 completos.

## N4. Recuento total (445 casos)

Calculado del estado final de cada fila del plan (ultimo veredicto):

| Estado | Casos |
|---|---|
| PASA | 271 |
| PASA parcial | 119 |
| FALLA | 7 (JEF-08, ADM-33, FIN-18, REGL-04, PWA-07, UI-02, UI-04) |
| BLOQUEADO | 25 |
| NO PROBABLE | 12 |
| NO CONCLUYENTE | 10 |
| NO APLICA | 1 |
| PENDIENTE | 0 |

La cifra de FALLA baja de 11 a 7 por las correcciones; los PASA parcial suben por filas tocadas con alcance parcial (cada fila anota el limite). 35 filas llevan anotacion de esta ronda. El recuento sale de un script sobre el texto del plan y puede errar en filas con veredictos mixtos.

## N5. Defectos abiertos o nuevos

### P2
1. **JEF-08 sigue abierto** en `/jefe/historial`, `/admin/servicios` y `/empleada/historial`: el historial pesa 100 KB de texto por una sola nota.
2. **`/jefe/caja` titula «Pendiente por entregar 1,022,519»** (suma lo provisional) y deja «Abonar» disponible; el resto de pantallas dice 100. Residual de FIN-16/FIN-18 en una pantalla no citada en la correccion.

### P3
3. **Validacion mezclada ingles/español**: el rechazo de una publicacion sin motivo devuelve «Indica el motivo del rechazo» junto a «motivo must be a string»; cancelar un servicio con campos mal escritos devuelve «property motivo should not exist» y «reason must be one of the following values...».
4. **UI-04** (Cinzel/Montserrat), **ADM-33/UI-02** (sentiment-alerts), **REGL-04**, **PWA-07** y **FIN-18**: siguen igual, sin repetir o sin cambios.
5. **CHO-14**: el jefe no ve aviso en pantalla, solo existe el evento.
6. Observacion de entorno: una pestana de chofer 1 abierta mientras otro rol esta logueado en el mismo origen reintenta `GET /realtime/sse/chofer` cada 6 s con 403 (ya conocido).

### Regresiones
- Ninguna encontrada en lo ejecutado: 19 rutas de admin, 11 de jefe, 6 de empleada, 3 de chofer y 5 de auditor cargan sin texto de error y sin desborde a 1400 px; la empleada sin desborde a 390 px.

## N6. No ejecutado y por que

- Muestra amplia de P0/P1 PASA de SRV, TRN, CHAT, REG, CLI, CAT, RT, FILE, EMP, CHO y FIN: se agoto el presupuesto de la sesion; cada flujo multirol cuesta decenas de pasos.
- Toast del auditor (sin acciones), 390 px del auditor, FIN-05 «Deshacer», PUB-07 y PUB-08, FIN-07 guardado, FIN-09 y FIN-10, SEC-01 a SEC-13 completos.
- Escritorio: jefe y admin vistos con barrido de carga y capturas puntuales, sin recorrer cada accion.

## N7. Datos que dejo esta ronda en `colombia_sexys_qa2`

Publicacion `628d687d` de Valentina rechazada («Foto borrosa, vuelve a subirla») con una imagen de 1 px; viaje de regreso `151a51ea` del servicio `5ac9b447` en `notificado` sin chofer y cinco eventos de push `skipped`; los tres auditores con `en_jornada` false; ningun servicio nuevo (los intentos del dialogo dieron 409 por empleada ocupada). Sesiones del navegador: jefe 1 en `127.0.0.1` y admin en `localhost`.



---

# Ronda final (3 de diciembre de 2026, codigo de main b55e912)

## R1. Entorno y alcance honesto

- Imagenes `colombia-sexys-local-backend` y `colombia-sexys-local-frontend` reconstruidas desde un worktree limpio de `b55e912` (sin los cambios locales de la ronda anterior) y recreados solo esos dos contenedores. El primer build del frontend fallo por `next/font` (descarga de Google Fonts, transitorio de red) y el segundo paso. Se cambio `DATABASE_NAME` del compose del worktree a `colombia_sexys_qa2` (el compose heredado apuntaba a `colombia_sexys_qa`) y se recreo el backend. `typeorm migration:run`: «No migrations are pending» (HEAD no trae migraciones nuevas sobre la 014). Pila de desarrollo intacta, sin `down -v`, sin commits.
- Pestana 970121542 en 1424 x 805 (`resize_window` sigue sin cambiar el viewport; 390 px se probo con iframes del mismo origen). La pestana de admin en `localhost` sigue siendo de 500 x 860 y sirvio de vista movil real. Login rapido por script (rellena el formulario y pulsa «Iniciar sesion»); el resto, con clics y toasts.
- Preparaciones por SQL (tambien en R6): Salome con `disponible` y `catalogo_activo` en true (para tener una empleada libre y las tres del catalogo), ubicacion y disponibilidad de los dos choferes refrescadas (sin ubicacion de los ultimos 15 minutos no hay oferta), un viaje de prueba borrado para repetir la oferta, y la publicacion `42a0a77f` (5 fotos) pasada a `aprobado` para ver el carrusel.
- Recorrido principal ejecutado de punta a punta con cuatro roles y la interfaz: jefe crea el servicio manual, lo confirma y lo envia; empleada acepta; jefe asigna chofer interno; chofer acepta, llega, recoge y finaliza; empleada inicia y finaliza; jefe asigna Uber de regreso; empleada va en el Uber y llega a casa; jefe abona efectivo. Mas barridos por `fetch` con la sesion real (peso del HTML, mensajes de validacion).
- NO se ejecutaron los casos que dependen de la IA (CHAT-07, 08, 10, 11, 12, 15, 26, 27), de un dispositivo real (PWA-03, PWA-05), de dos choferes simultaneos (CHO-06), de varios portales abiertos a la vez con SSE (RT-05, RT-06) ni FILE-02/03. La mayoria de los P0/P1 de SRV, EMP, CHO, TRN y FIN que ya eran PASA se dieron por buenos sin repetirlos: se repitio lo que el recorrido toca.

## R2. Resultado por area (solo lo ejecutado ahora)

| Area | Casos tocados | PASA | PASA parcial | FALLA |
|---|---|---|---|---|
| CAT | 01, 10 | 01 | 10 | - |
| SRV | 12, 13, 17, 18, 29 | 12, 17 | 13, 18, 29 | - |
| EMP | 04, 05, 10, 17, 18 | 04, 05, 10, 18 | 17 | - |
| CHO | 09, 10, 11, 12 | 09, 10, 11, 12 | - | - |
| FIN | 16, 17, 18 | 17, 18 | 16 | - |
| JEF | 06, 08 | 06 | 08 | - |
| PWA | 07 | - | 07 | - |
| TRN, CLI, CHAT, REG, RT, FILE | sin repeticion | - | - | - |

Recuento total (445 casos, ultimo veredicto de cada fila): PASA 272, PASA parcial 121, FALLA 4 (ADM-33, REGL-04, UI-02, UI-04), BLOQUEADO 25, NO PROBABLE 12, NO CONCLUYENTE 10, NO APLICA 1, PENDIENTE 0. Salen de FALLA JEF-08 (ahora parcial: el jefe queda bien, el admin no), PWA-07 (parcial) y FIN-18 (PASA).

## R3. Pasada visual pedida

- `/jefe/caja` (efectivo exigible frente a provisional), con datos reales de la base: titulo «Pendiente por entregar 3,069» y debajo «Provisional, sin abonar: 1,019,450». La base da 3,069.12 exigible (2 obligaciones `ready`) y 1,019,450 provisional (3 `provisional`); el panel redondea a unidades y suma lo mismo que `/admin/dashboard` «Efectivo en calle 3,069 / Provisional: 1,023,700». En la fila, las provisionales llevan «Provisional: Falta definir el viaje de regreso» con el boton de marcar deshabilitado; solo 639BAC y 17D64F son accionables. «ABONAR» de la empleada sin exigible (Salome con 4,250 solo provisional) sale `disabled`. Tras cerrar el regreso de Salome, el titulo pasa a 7,319 (3,069 + 4,250) y `/admin/dinero` dice «Efectivo sin entregar 7,319». A 390 px (iframe): sin desborde (384/384), tarjeta, filas y barra inferior legibles. Veredicto: PASA.
- Historial semanal con nota gigante (`/jefe/historial`): el HTML pesa 178 KB (antes el informe citaba 103,626 caracteres con una nota de 100,015 sin recorte); la nota llega recortada a 600 (`observationsTruncated:true`, una sola de 22 filas). «Ver completa» es una server action (POST) que trae los 100,083 caracteres y cambia a «Ver menos». A 390 px el detalle abre como un popover pegado al borde que se sale de la tarjeta (el texto sin espacios de la prueba no ajusta linea; con prosa real quizas no ocurra). `/empleada/historial` pesa 15 KB. Pendiente: `/admin/servicios` pesa 228 KB, recorta la nota a 600 y NO ofrece «Ver completa» ni indicador (defecto 2 de R4).
- Carrusel PWA-07 a 390 px (`/feed`, publicacion de 5 fotos): `snap-x snap-proximity`, sin desborde horizontal, «Diapositiva anterior/siguiente» e «Imagen N de 5» operativos (desplazamientos de 350 px por foto). Las fotos sembradas son PNG de 70 bytes y se ven rotas (entorno).

## R4. Defectos nuevos o reconfirmados

### P2
1. **«Cerrar sesion» del panel del jefe cierra la sesion pero deja el panel en pantalla.** Tres de cuatro intentos en `/jefe` (con clic real y con `confirm` forzado): `/api/users/me` pasa a 401 pero la URL sigue en `/jefe` y se ve el panel completo con datos obsoletos; solo una vez redirigio a `/ingresar`. En el portal de la empleada, el del chofer y la cuenta del cliente siempre redirige. Riesgo: quien cierra sesion en un equipo compartido cree haber salido y la pantalla sigue visible.
2. **`/admin/servicios` recorta las notas a 600 caracteres sin indicador ni boton** (residual de JEF-08): la celda de observaciones muestra exactamente 600 caracteres sin «...» ni «Ver completa», asi que el admin no puede leer la nota entera ahi.

### P3
3. **Destino del servicio manual:** un servicio creado con «Motel del sistema» (Motel Majestic) aparece en «Servicios activos» como «Ubicacion compartida por el cliente»; el nombre del motel solo quedo en `notas`.
4. **Avisos nativos en ingles:** «ENVIAR VIAJE» (Uber/DiDi) con campos vacios muestra «Please fill out this field.» segun el idioma del navegador; el plan espera «Indica la plataforma / Pega un enlace HTTPS valido».
5. **Textos sin tilde:** «Esta accion no se puede deshacer» (finalizar servicio de la empleada) y «Ubicacion copiada».
6. **Validacion:** un numero donde va un texto (`nombre: 123`, `motivo: 5`) dispara ademas un mensaje de longitud maxima sin sentido («no puede pasar de 255 caracteres» / «no puede superar 500 caracteres»); los nombres de campo salen en ingles («El campo reason debe ser uno de...», «El campo motivo no esta permitido»). Los mensajes ya salen en español (corregido el defecto N3 de la ronda anterior).
7. **`/jefe/caja`:** el campo de monto conserva «1000» tras «Entrega de efectivo registrada»; las cifras se muestran sin decimales (3,069 frente a 3,069.12 en base).
8. **Peso de HTML:** `/jefe/caja` 337 KB, `/jefe/equipo` 334 KB y `/jefe/servicios` 430 KB; el HTML de `/jefe/historial` (178 KB) ya no es el mas pesado. No se investigo el origen (probablemente la lista de chats de la barra lateral).
9. **Reparto de choferes:** sin choferes con ubicacion de los ultimos 15 minutos el viaje queda `notificado` sin chofer y ningun reintento lo recoge; el log si dice la causa («0 con ubicacion de los ultimos 15 minutos...»). El jefe sigue sin aviso en pantalla (CHO-14).

### Reconfirmaciones y observaciones
- Correcciones verificadas en navegador: FIN-18 (caja exigible/provisional, boton), JEF-08 en el jefe, PWA-07, CAT-10 con 404 real, validaciones en español, EMP-18 (portal vuelve a «No tienes ningún servicio ahora mismo.»).
- La barra lateral del admin no expulso al login en toda la ronda (admin en 500 px: dashboard, servicios, dinero, liquidations, transport).
- Retractado un falso positivo: tras finalizar el viaje de Salome, la tarjeta «Viaje en curso» que seguia en el portal del chofer era OTRO viaje en curso de Gerardo (`38eec7cb`, servicio sembrado `e7e3b41b`), no un estado obsoleto.
- Entorno: el viaje en curso de Gerardo es de datos heredados; para recibir oferta hubo que poner `disponible=true` por SQL (no es defecto: un chofer ocupado no entra en el reparto).

## R5. No ejecutado y por que

- CAT-06/07/15, CLI, CHAT, REG, RT, FILE, TRN (zonas, turnos, cobertura), EMP-06/12/13/15/21, CHO-13/24, SRV-21/23/25/27/32, FIN-01/07/08/09/10/13/14: no repetidos; siguen con el veredicto anterior. Los P0/P1 de CHAT dependen de la IA (bloqueados).
- 390 px de empleada y chofer en el recorrido (solo se vieron en 1424 y la caja del jefe en 390 por iframe). Tactil real del carrusel: no.
- Toast del auditor: sin acciones; 390 px del auditor: no repetido.

## R6. Datos que dejo la ronda en `colombia_sexys_qa2`

Servicio `05c1eb39` de Salome (2 h, 4,400, efectivo) `finalizado` con viaje de ida interno `finalizado` (chofer 1, nuevo `35a8af17`; el primero se borro por SQL), regreso en Uber de 150 cerrado y obligacion de efectivo `ready` con un abono de 1,000 (saldo 3,250); Salome con `disponible` y `catalogo_activo` en true (ahora visible en `/`); dos choferes con `ultima_ubicacion_at` en el momento de la prueba y `disponible` true; publicacion `42a0a77f` aprobada («Ronda final: carrusel de cinco fotos»). Sesiones del navegador: chofer 1 en `127.0.0.1`, admin en `localhost`. Worktree temporal en el scratchpad de la sesion (`qa3`), sin cambios en el repo.


---

# Verificacion del ultimo cierre (4 de diciembre de 2026, codigo b994014)

Alcance: solo los cambios de `b994014` (total grupal, reintento de reparto, 63 archivos de tildes, P3 de la ronda final) y de `f9b0fb1` (cierre de sesion del jefe, nota completa en el historial admin).

## V1. Entorno y alcance honesto

- Worktree limpio de `b994014` (`scratchpad/qa4`), con el `docker-compose.local.yml` de la ronda anterior (base `colombia_sexys_qa2`). Construidas `colombia-sexys-local-backend` y `colombia-sexys-local-frontend`, recreados solo esos dos contenedores. `typeorm migration:run` aplico `TotalGrupalPorParticipantes1900000000015` y `ReintentoDeRepartoDeViajes1900000000016`. La pila de desarrollo `colombia-sexys` no se toco; sin `down -v`, sin commits.
- Efecto de la migracion 015 en datos: el grupo `deadbeef-...77` paso de base 12,000 / total 12,750 / saldo 0 a base 22,000 (suma de participantes) / total 22,750 / saldo 17,750.
- Pestanas: la del jefe en `127.0.0.1` a 500 x 692 (vista movil real) y la del admin en `localhost`. El login limita a 5 intentos por minuto (`@Throttle`), lo que obligo a espaciar los inicios de sesion: es comportamiento esperado, no defecto.
- Preparaciones por SQL (para dejar constancia): `ultima_ubicacion_at=now()` del chofer 2 (Hugo), `DELETE FROM driver_shift_assignments` (5 filas) y reinicio del contador del viaje `db075c8e` a 1 intento, solo para probar la recuperacion del reparto. Un pago de 2,000 en efectivo al grupo `deadbeef-...77` y un abono de 100 a Valentina en la caja.
- NO ejecutado: el flujo completo hasta el cierre del servicio (el chofer llego al punto de recogida; no se hizo «La empleada ya subio», el inicio, el fin, el regreso ni el abono final). Tampoco el caso de varios choferes con ubicacion reciente, el pago por transferencia del grupo (CEP) ni notificaciones push reales (todas salen `skipped` en la pila local).

## V2. Resultado por caso pedido

| # | Caso | Veredicto | Evidencia |
|---|---|---|---|
| 1 | Cierre de sesion del jefe, 6 o mas veces | PASA | 8 de 8 a `/ingresar`: 6 en un iframe alternando 1500 y 420 px (boton lateral e icono de la cabecera; `/api/users/me` 401 y ruta `/ingresar` cada vez, en 1.5 s) y 2 con clic real a 500 px. Fuera de lo pedido: el cierre del auditor SI falla (defecto 1). |
| 2 | `/admin/servicios` con nota gigante | PASA (con matiz) | A 1500 px (iframe) la nota de 100,000 caracteres sale recortada a 603 con «...» y boton «Ver completa»; al pulsar carga 100,000 y el boton pasa a «Ver menos». A 500 px la tabla se oculta (`hidden`) y las tarjetas no muestran la nota, asi que no hay boton. |
| 3 | REGL-04 intento a medias | PASA | Estado «En curso», «Tienes un intento a medias.» y «Continuar» (retoma en la pregunta 1 de 1). |
| 4 | Servicio manual con motel del sistema | PASA | `/jefe/servicios`: DESTINO «Motel Majestic (demo) / Prolongacion Corregidora Norte 900, Queretaro»; tambien en el historial de la empleada y en la oferta del chofer. «Ubicacion compartida por el cliente» solo aparece en servicios antiguos. |
| 5 | Uber de regreso con formulario vacio | PASA (parcial) | Toast «Pega un enlace HTTPS válido»; sin burbuja nativa. La plataforma esta preseleccionada, no se pudo ver «Indica la plataforma». |
| 6 | `/jefe/caja`, abonar | PASA | «Entrega de efectivo registrada»; total 6,319 a 6,219; campos de monto vacios. |
| 7 | Grupo: total y saldo | PASA | Jefe `/jefe/grupos`: base 22,000, transporte 750, total 22,750, saldo 17,750; tras pagar 2,000, saldo 15,750. Admin `/admin/services/<id>`: Total final 22,750, Pagado 7,000, 2 pagos, Saldo pendiente 15,750. |
| 8 | Textos con tilde | FALLA P3 (residual) | Sin mojibake ni codigo roto: el diff de `b994014` en los archivos de la app solo cambia literales y comentarios (revisado linea a linea), y se leyo el texto renderizado de 24 pantallas del admin, 10 del jefe, 5 de la empleada, las 5 pestanas del chofer y la del auditor. Quedan textos sin tilde (defecto 4). |
| 9 | Reparto sin choferes con ubicacion reciente | PASA (parcial) | Ver V3. |
| 10 | Peso del HTML | PASA con un resto | `/jefe/caja` 60 KB (antes 337), `/jefe/equipo` 52 KB (antes 334), `/jefe/servicios` 401 KB (antes 430; 100 KB son la nota gigante en la carga RSC y los otros 311 KB), `/jefe/historial` 181 KB, `/jefe` 62 KB, `/jefe/grupos` 93 KB. |
| 11 | Regresion de logins y flujo | PASA (parcial) | Login por formulario de jefe, empleada, chofer 1 y 2, auditor y admin: todos aterrizan en su portal. Flujo: jefe crea servicio con motel, lo confirma y envia, la empleada acepta, el jefe asigna chofer interno, el reparto reintenta, el chofer acepta («Viaje asignado. Ya avisamos a la empleada.») y marca llegada («Llegada marcada. Ya avisamos a la empleada.»). Falta el resto del flujo (V1). |

## V3. Caso 9 en detalle (viaje `db075c8e`, servicio `09947aa5`)

- 03:11:13 UTC: intento 1. Log: «Sin choferes para el reparto ... 0 con ubicacion de los ultimos 15 minutos ...». Se emiten los avisos `boss:no_drivers_available` y `admin:no_drivers_available` (todos `skipped`: sin push en la pila local). `reparto_reintentos` = 1.
- Reintentos del barrido de 60 s con intervalo de 2 min: 03:13:56 (2), 03:16:56 (3), 03:19:56 (4), 03:22:56 (5). Los intentos 2 a 4 no generaron avisos nuevos.
- 03:22:56: quinto intento, aviso `boss:no_drivers_exhausted:db075c8e...` en `push_notification_events`. El viaje queda `notificado` sin chofer y ya no entra al barrido (contador en 5).
- Recuperacion: con el chofer otra vez al alcance y el contador puesto en 1 por SQL, el barrido ofrecio el viaje al chofer en menos de 45 s (`chofer_id` asignado, contador a 0); el chofer lo vio como «Viaje disponible» con temporizador y lo acepto.
- Pantalla: la tarjeta del jefe dice «Buscando chofer... Viaje enviado a los choferes disponibles.» desde el primer intento y tambien tras agotarse; `/jefe` no muestra ningun «sin chofer» persistente (defecto 3).

## V4. Defectos de esta verificacion

### P2
1. **AUD-10: «Cerrar sesión» del auditor no redirige.** Pasos: iniciar sesion como `demo.auditor@ejemplo.local`, abrir `/auditor/cortes` y pulsar el icono de salida de la cabecera (500 px) o el boton «Cerrar sesión» de la barra lateral (1400 px). Observado: `/api/users/me` pasa a 401, pero la URL sigue en `/auditor/cortes` y la hoja de corte queda a la vista (3 de 4 intentos: clic real y dos por script; en uno redirigio). Esperado: ir a `/ingresar`, como ya hace el jefe. Causa probable: `components/auditor/AuditorLayoutClient.tsx` usa `router.replace("/ingresar")`; `f9b0fb1` solo cambio `JefeLayoutClient` a `window.location.replace`. `AdminLayoutClient` usa `router.push`: el clic real redirigio, pero 2 intentos en iframe no; conviene aplicarle el mismo cambio. Consola sin errores; sin peticiones fallidas aparte del 401 esperado.

### P3
2. **`/jefe/servicios` sigue pesando 401 KB**: lleva la nota de 100,000 caracteres completa en la carga RSC (el recorte de `aligerar-servicios` no se aplica ahi) y, aun sin ella, 311 KB.
3. **Reparto agotado sin rastro en pantalla:** tras los 5 intentos el aviso es solo push/SSE; la tarjeta del servicio y `/jefe` siguen en «Buscando chofer...» sin indicar que hay que asignar a mano. El texto «Viaje enviado a los choferes disponibles» es falso cuando no habia ninguno.
4. **Textos sin tilde que el script de correccion masiva no cubrio** (fuente entre parentesis): «Estas dentro de tu jornada.» (`components/ui/WorkShiftToggle.tsx:184`, visible en empleada y chofer); «Nomina bruta» (`components/erp/corte-semanal.tsx:79`, admin y auditor); «Apelacion sobre una calificacion de N estrellas» (`components/erp/asuntos-pendientes.ts:241`, dashboard admin); «Anular/Confirmar calificacion» (`components/erp/caso-del-servicio.tsx:629,639` y `disciplina-client.tsx:723,733`); «Correo Electronico» y columna «Accion» (`components/admin/JefesDashboard.tsx:361`); «Aun no lo hace» (`components/admin/servicios-manuales/solicitudes-listado.tsx:151`) y «Duracion» en la misma pantalla; «Motivos mas frecuentes» (`disciplina-client.tsx:1054`); «todavia» y «mas antigua» (`lib/conciliacion.ts:150,196`); en `/admin/fotos` «revision», «publica» y «catalogo» en la ayuda; en ajustes «tambien» y «revision administrativa». «Responde antes de 09:23 p.m..» lleva doble punto en el portal de la empleada. El script no dejo ningun literal roto.
5. **Chofer con dos viajes activos:** el portal del chofer 2 mostro una sola tarjeta de «Viaje en curso» entre dos viajes `aceptado` (uno sembrado, `ce458686`, y el nuevo). El primer «Ya llegué» se aplico al viaje sembrado y, al pulsarlo, la tarjeta cambio al otro. Puede ser consecuencia de los datos heredados, pero no se avisa de que hay dos.
6. **Toast aislado** «No se pudo cargar la conversación grupal» en la primera carga de `/jefe/grupos` (no volvio a salir; los endpoints respondian 200).

### Observaciones
- Efectos secundarios en datos: el servicio `09947aa5` queda `pendiente` con viaje de ida `llegado`; el viaje sembrado `ce458686` paso a `llegado` por mi clic; el chofer 2 queda con ubicacion fresca y sin turnos asignados.
- La barra lateral del admin no expulso al login en esta tanda.
- Los avisos de reparto solo se comprobaron en la tabla `push_notification_events` (todos `skipped`); no se vio el toast en tiempo real porque el jefe no tenia la sesion abierta en ese momento.


## Verificacion del rediseño del dinero (4 de diciembre de 2026)

Codigo: HEAD `fbd76db` de la rama `fase-6-retirar-telegram` (el encargo decia "main", pero `main` apunta a `e0ad738`; el commit del rediseño esta en HEAD). Imagenes `colombia-sexys-local-backend` y `-frontend` reconstruidas desde un worktree limpio de HEAD; base `colombia_sexys_qa2`, migraciones 105 a 112 ya aplicadas (`migration:show`: ninguna pendiente). No se toco el stack `colombia-sexys` ni se uso `down -v`. Sin commit ni push.

Siembra (SQL sobre `colombia_sexys_qa2`, sin servicios asociados): Valentina (dos jefes, provisional 1,019,450, deuda 2,200, semana anterior liquidada), Camila (jefe 1, un servicio de oficina en efectivo, dos servicios propios con `source_role = empleada`, provisional 1,200, deuda 400), Salome (jefe 2, tarjeta, deuda 500, semana anterior liquidada), Cuarta (jefe 2, efectivo exigible 5,000 y dos multas por 4,500 contra 3,600 de ganancia), chofer Gerardo con multa de 40. Limite: la semana se armo con registros de liquidacion, no recorriendo el flujo completo de servicio, asi que los bloques del Centro de Mando que leen `servicios` (Ingreso por dia, Ingreso por modelo, Composicion) no coinciden con el listado por esa razon y no se juzgan.

Ancho: la ventana de Chrome no pasa de 500 px, asi que el escritorio se midio con un iframe de 1400 px y los 390 px con otro de 390.

### Resultado por caso

| Caso | Estado | Observado |
|---|---|---|
| 1 Listado unico | PASA | Pestañas Empleadas, Choferes y Equipos, selector de semana (Semana 49, 30 nov al 6 dic). Filas: Valentina 863,172-0-2,200=860,972; Camila 22,190-0-400=21,790 (tras liquidar 21,790-0-0); Salome 890-0-500=390; Cuarta 0-5,000-0=-5,000. Pie: ganancia 895,471, se le paga 886,252, efectivo 5,000, deuda 3,100, saldo 878,152, todos iguales a la suma de la columna; tarjetas Por pagar 883,152 (suma de saldos positivos) y Por cobrar 5,000. A 390 px solo se ven tarjetas (cero tablas visibles, sin desborde en las tres pestañas). |
| 2 Ficha de empleada | PASA | Saldo y accion arriba, cuenta A a D que cuadra (Camila: 42,500 generado; 25,200-10=25,190; 25,190-3,000=22,190; 22,190-400=21,790). Saldo de ficha igual al del listado en las 4 personas. Multa no cubierta de Cuarta: 900. Marcar como pagada con 50 por ciento a deuda: debt_offset 400, deuda pagada, ganancia guardada 25,190 igual a la previsualizada (sin los 2,280 de servicios propios), saldo 21,790 antes y despues. |
| 3 Servicios propios de la empleada | PASA | Camila muestra 2 servicios (no 4), generado 42,500 y ganancia 25,190 en listado, ficha y liquidacion; el portal de la empleada muestra 25,190 de ganancias del mes. |
| 4 Ficha del chofer | FALLA | Ver D1. |
| 5 Equipos y jefes | PASA | Jefe 1: 3 modelos, se le paga 885,852, generado 1,076,189, 1 de 3 liquidadas; Jefe 2: 3 modelos, 864,062, 1,039,689, por cobrar 5,000. Coinciden con la suma de las filas de cada equipo (Valentina cuenta en los dos, avisado en pantalla). |
| 6 Centro de Mando | PASA parcial | Bloque «A quién atender»: Cuarta (debe 5,000), Valentina y Salome; Camila liquidada no aparece. «Generado en la semana» 1,082,189 igual al total generado del listado. Una sola cifra de efectivo («Efectivo en calle» 11,219), pero no es la del listado (Por cobrar 5,000): una es efectivo exigible antes de compensar y la otra despues. Ver P3-3. |
| 7 Redirecciones | PASA | `/admin/liquidations` a `/admin/dinero`; `/admin/liquidations/[id]?start&end` a la ficha con `seccion=servicios` conservando las fechas (con fechas invalidas las descarta); `/admin/driver-settlements` a `/admin/dinero?tab=choferes`; `/auditor/cortes` a `/auditor/dinero`; `/admin/cartera` a `/admin/dinero`. Jefe en `/admin/driver-settlements` y en `/admin/dinero?tab=choferes` termina en `/jefe` sin pantalla de error. |
| 8 Auditor | PASA | Mismas vistas sin botones de escritura; Equipo 1 y Equipo 2 (el HTML no contiene los nombres de los jefes y `money-overview` da `nombre: null`; el id del jefe si viaja); no se ve el nombre legal de las empleadas; confirm, undo, debts, driver pay y cash-payments con 403. |
| 9 Legibilidad | Ver abajo | |
| 10 Regresion | PASA | Login de los 5 roles (admin a `/admin/dashboard`, jefe a `/jefe`, empleada a `/empleada/portal`, chofer a `/chofer/portal`, auditor a `/auditor/dinero`); los 26 enlaces del menu del admin responden 200 sin 404, con una sola entrada «Dinero del personal»; consola sin errores en listado, ficha y portal; la barra lateral no expulso al login en esta tanda; el cierre de sesion del auditor redirige (AUD-10 pasa). |

### Defectos

P1
- **D1. La ficha del chofer no se muestra.** `/admin/drivers/[id]` (con o sin `?start&end`) solo muestra perfil y mapa. `catalogo-cs/app/admin/drivers/[id]/page.tsx` en `fbd76db` añade los imports de `DineroChofer`, `getDriversMoneyOverview`, `getDriverReport`, `getCurrentUser`, `optionalSource` y `getOperationalWeek`, pero el cuerpo no los usa (no recibe `searchParams` ni renderiza la ficha). Consecuencia: en pantalla no hay manera de ver el desglose de un chofer ni de marcar pagado o reabrir con motivo, y la lista ya no tiene esos botones (decision del paso 7). El backend si funciona: `POST driver-settlements/:id/pay` dio 201 con total 180 (220 menos la multa de 40) y `undo` con motivo de 1 letra da 400 «al menos 10 caracteres» y con motivo valido 200. Casos afectados: FIN-11, FIN-18; «marcar pagado y reabrir» queda BLOQUEADO en la interfaz.

P2
- **D2. Falsa discrepancia en la conciliacion tras abonar a deuda (FIN-14).** Despues de liquidar a Camila con 400 a deuda, el Centro de Mando marca «Cortes semanales confirmados: neto igual a bruto menos compensacion» con esperado 22,190, guardado 21,790, diferencia -400. La verificacion no resta `debt_offset`. Una operacion normal deja el tablero con «discrepancias». La otra (corte de chofer 220 contra 180) viene de que la multa del chofer se sembro por SQL y no cuenta como defecto.

P3
- **P3-1.** Fechas ISO sin formato («Dinero de la semana del 2026-11-30 al 2026-12-06», «Del 2026-11-30 al 2026-12-06») en la ficha y «Semana del 2026-11-30 al 2026-12-06» en el Centro de Mando, junto al selector que dice «30 nov al 6 dic».
- **P3-2.** A 1400 px el cuadro de 10 columnas de empleadas desborda su contenedor (tabla 1203 px, contenedor 1074 px): la columna Estado queda tras scroll horizontal.
- **P3-3.** Centro de Mando: «Efectivo en calle» 11,219 y el listado «Por cobrar» 5,000 son dos cifras de efectivo distintas con rotulos que no explican la diferencia (antes y despues de compensar).
- **P3-4.** Textos sin tilde para lectores de pantalla («mas», «menos» junto a cada signo de la cuenta lineal) y doble punto en «Generada el 4 dic 2026, 1:34 a.m..».
- **P3-5.** En el Centro de Mando, los tres auditores aparecen en «Personal fuera de jornada: No recibe servicios hasta que vuelva a abrirla» (no tienen jornada).

### Caso 9. Legibilidad del desglose por persona

Se entiende de un vistazo:
- El saldo grande con la frase «A favor de ella: esto es lo que hay que entregarle» y, para Cuarta, «Saldo en contra: debe mas de lo que se le paga» en rojo.
- La cuenta lineal A (lo que genero), B (su ganancia), C (el corte), D (saldo): cada bloque tiene su subtotal resaltado y los signos hacen evidente la resta. La nota «Multa no cubierta: 900...» explica un caso que antes era invisible.
- En movil las tarjetas del listado son legibles: saldo en dorado y cuatro cifras en rejilla de dos columnas.

Confunde o sobra:
1. En la tarjeta movil del listado faltan Generado y Compensado, y entonces «Su ganancia 866,141» y «Se le paga 863,172» no se explican entre si; hay que abrir la ficha. Tras liquidar con abono a deuda, la diferencia entre Su ganancia menos Compensado y Se le paga (400 en Camila y en el pie) no aparece en ninguna columna: el abono a deuda queda escondido dentro de «Se le paga».
2. Valentina muestra «Provisional 1,019,450» en la columna de efectivo: una cifra enorme que «no cuenta» pero ocupa el lugar visual mas fuerte; convendria atenuarla.
3. «Saldo: A favor de la casa: -5,000» (Cuarta) mezcla «a favor de la casa» con signo negativo; basta una de las dos formas.
4. En la ficha, el deslizador «Destinar de su paga a liquidar la deuda» con sus tres lineas (A la deuda, Se le entrega, Deuda restante) ocupa casi una pantalla antes de ver la cuenta; en 390 px la cuenta lineal queda debajo de «Pendiente despues del corte» y de las cinco pestañas. «Pendiente despues del corte» repite efectivo y deuda que ya salen en la cuenta y en las pestañas.
5. «Servicios (2)» aparece como enlace dentro de la cuenta y tambien como pestaña «Servicios 2»: dos entradas para lo mismo.

### No ejecutado

- Marcar pagado y reabrir con motivo del chofer desde la pantalla (D1; solo por API).
- Deshacer la liquidacion de la empleada, registrar deuda, abonar y efectivo por entregar desde la ficha (FIN-04, FIN-05).
- Secciones Servicios, Efectivo, Deudas y Rendimiento: se comprobo que cargan sin desborde a 390 px, no su contenido cifra por cifra.
- Cambio de semana con el selector (se probo la URL con otra semana, no el clic) y el filtro por jefe de Equipos.
- Capturas legibles del escritorio a 1400 px (la ventana no pasa de 500 px; las medidas salen del DOM).
- Mutaciones del auditor desde la interfaz: solo por peticion con CSRF.
- Flujo completo por servicios (siembra por SQL) y coherencia de los bloques que leen la tabla de servicios.

Capturas: `C:\Users\holaj\AppData\Local\Temp\claude-chrome-screenshots-0fpEtb\screenshot-1796369601992-0.jpg` (ficha de Cuarta, 1000 px), `screenshot-1796369943365-1.jpg` y `screenshot-1796369944714-2.jpg` (ficha de Salome a 500 px), en la misma carpeta.


## Segunda verificacion del dinero (4 de diciembre de 2026)

Codigo: HEAD `001c64f` (fix: ficha del chofer visible, conciliacion con abono a deuda, rotulos de efectivo y legibilidad del dinero). Imagenes `colombia-sexys-local-backend` y `-frontend` reconstruidas desde un worktree limpio de HEAD; base `colombia_sexys_qa2` con los datos sembrados conservados. No se toco el stack `colombia-sexys` ni se uso `down -v`. Sin commit ni push. Esta vez la ventana midio 1484 px; los 390 px se midieron y se vieron con un iframe (el redimensionado de la ventana no tuvo efecto). Consola sin errores.

### Resultado por caso

| Caso | Estado | Observado |
|---|---|---|
| 1 D1 ficha del chofer | PASA | `/admin/drivers/[id]` como admin muestra «Dinero de Gerardo Demo»: se le paga 180 = viajes 220 menos multa 40. «Marcar pagado» da «Corte marcado como pagado»; «Reabrir semana» con «corto» da «Escribe un motivo un poco mas completo» y con motivo valido da «Semana reabierta. Los viajes vuelven a estar libres». El jefe en esa ruta termina en `/jefe` sin ver la seccion. |
| 2 D2 conciliacion | PASA | Tras liquidar a Camila con 400 a deuda: «Cortes semanales confirmados: neto igual a bruto menos compensacion y abono a deuda» marca «Cuadra»; bloque «Todo cuadra». |
| 3 Rotulos de efectivo | PASA con reserva | Centro de Mando: «Efectivo exigible en calle 11,219, total de todas las semanas, antes de compensar con su paga». Listado: «Por cobrar 5,000, efectivo y deuda de la semana, despues de compensar con su paga». Ya no parecen contradictorios porque cada uno dice su alcance, pero siguen siendo dos cifras distintas para un lector con prisa. |
| 4 Listado | FALLA parcial | 9 encabezados con Abono a deuda (8 sin ella). La columna aparece solo cuando una fila la tiene: Semana 49 si (Camila 400), Semana 48 no. Desborde a 1400 px: tabla 1227 px en contenedor de 1074 (153 px; antes 1203, no mejoro); a 1484 px 1227 contra 1158. Scroll interno en la tarjeta, la pagina no desborda, pero la columna Estado y parte de Saldo quedan fuera de vista. A 390 px cero tablas, solo tarjetas, sin desborde (382 de 382). |
| 5 Fechas | PASA | «Semana del 30 nov al 6 dic 2026» en Centro de Mando y «Dinero de la semana del 30 nov al 6 dic 2026» en la ficha; sin ISO crudo; «Generada el 4 dic 2026, 1:57 a.m.» sin punto doble. |
| 6 Ficha | PASA | Deslizador plegado en «Destinar parte de su paga a la deuda» (no ocupa pantalla; a 390 px la cuenta queda justo bajo el saldo). Tras liquidar, solo se ve «Deuda con la empresa 0» y «Deshacer liquidacion». Cuarta: «-5,000» en rojo y «Saldo en contra: debe mas de lo que se le paga», sin «a favor de la casa». Provisional como nota atenuada. |
| 7 Auditores | PASA | El bloque «Personal fuera de jornada» ya no aparece en el Centro de Mando (el codigo solo lo pinta si hay alguien). No se probo con una persona realmente fuera de jornada. |
| 8 No ejecutados antes | PASA | Deshacer liquidacion de Camila: «Liquidacion deshecha y efectivo devuelto al saldo»; luego liquidada de nuevo con 50 por ciento a deuda (400). Registrar deuda en Salome (100): saldo 390 a 290. Abonar 40: deuda 60, saldo 330. Efectivo de Cuarta: entregar 1,000 da saldo -4,000; deshacer pide confirmar y vuelve a -5,000. Servicios (venta 6,900, comision 40 por ciento 2,760, ganancia 4,140), Efectivo, Deudas y Rendimiento (generado 6,900, ganancia 4,140, 2 servicios) coinciden con el listado. Selector de semana por clic: Semana 48 con 2 personas y todo liquidado. Filtro por jefe: Beto Demo Jefe muestra Valentina, Camila y Salome (Salome es su jefe secundario). Equipos: Jefe 1 y Jefe 2 con 3 modelos cada uno. |
| 9 Legibilidad | Ver abajo | |

### Defectos

P2
- **E1. El listado de empleadas sigue desbordando a 1400 px (P3-2 sin resolver).** 9 columnas ocupan 1227 px; la columna Estado (y la cola de Saldo) queda tras scroll horizontal dentro de la tarjeta. Cabe a partir de unos 1550 px de ventana.

P3
- **E2. Enlaces cortados en Efectivo de la ficha.** A 1400 px las tarjetas «Efectivo por entregar» y «Entregas registradas» son estrechas y «Dar por entregada» y «Deshacer» quedan tras scroll horizontal interno («Dar entre...», «Desha...», «Confir...»). Se alcanzan, pero no se leen.
- **E3.** En las fichas sin deuda (Cuarta) el desplegable «Destinar parte de su paga a la deuda» aparece igual, con un hueco vacio debajo del titulo; no tiene sentido sin deuda.
- **E4.** Eje del grafico «Ganancia por semana» con rotulos redondeados (0, 2k, 3k, 5k, 6k para saltos de 1,500), engañoso.
- **E5.** En la pestaña Servicios de la ficha las tarjetas de liquidacion recortan la etiqueta «2 servicios» a 1400 px y usan otra tipografia que el resto.
- **E6.** El servicio sembrado se rotula «SR-??????»; probablemente es del dato sembrado, no del codigo.

### Caso 9. Legibilidad

Mejora respecto a la primera ronda:
- Tarjeta movil del listado ahora trae Generado, Su ganancia, Compensado, Abono a deuda (solo si hay), Se le paga, Efectivo y Deuda: la cadena se explica sin abrir la ficha.
- El provisional de Valentina ya no compite: nota pequeña y atenuada.
- En movil la ficha abre con saldo y accion, y la cuenta queda justo debajo.
- Saldo en contra con una sola señal (signo y frase).
- La pestaña ya no duplica «Servicios».

Sigue confundiendo: en el escritorio hay que desplazarse para ver Saldo y Estado; en la ficha de efectivo los enlaces cortados (E2).

### No ejecutado

- «Deshacer la deuda entera», deshacer el abono, monto invalido de deuda y «Dar por entregada».
- «Regenerar registro» de la conciliacion.
- Contraste con `/admin/transport` y con la caja del jefe para FIN-18.
- Auditor y empleada/chofer (no se repitieron en esta ronda).
- Bloques del Centro de Mando que leen `servicios` (la siembra no pasa por servicios).
- Persona realmente fuera de jornada.

### Efectos secundarios en los datos

Camila liquidada de nuevo (400 a deuda, igual que antes); semana del chofer Gerardo reabierta (estaba por pagar); Salome con una deuda nueva de 100 y un abono de 40 (deuda total 560); entrega de Cuarta registrada y deshecha. Sesion de chofer de 127.0.0.1 cerrada y reemplazada por la del jefe 1.


## Tercera verificacion del dinero (4 de diciembre de 2026)

Codigo: HEAD `595c34d` (fix: listado de dinero sin desborde, efectivo sin recorte, eje real y tipografia del proyecto). Solo el frontend de `colombia-sexys-local` se reconstruyo, desde un worktree limpio de ese commit; el backend y la base `colombia_sexys_qa2` se conservaron. No se toco el stack `colombia-sexys`, no se uso `down -v`, sin commit ni push. Las medidas salen del DOM con `javascript_tool`: cada vista se cargo en un iframe del ancho indicado (la ventana real mide 500 px de ancho aunque el redimensionado dijo 1600) y se compararon `scrollWidth` y `clientWidth`. Los textos de los avisos se leyeron del DOM; no hay capturas legibles del escritorio.

### Resultado por punto

| Punto | Estado | Medido |
|---|---|---|
| 1 Listado de empleadas, sin desborde | PASA | Tabla de 5 columnas (Persona, Saldo, Se le paga, Efectivo por entregar, Deuda). Contenedor y tabla: 954 de 954 px a 1280, 1074 de 1074 a 1400, 1214 de 1214 a 1550; documento sin desborde (1276/1276, 1396/1396, 1546/1546). Antes: 1227 contra 1074 a 1400. Con «Abono a deuda» (semana 49, Camila 400) y sin ella (semana 48): mismas cinco columnas. Los 5 encabezados quedan dentro del contenedor (derecha de cada `th` menor o igual a la del contenedor) en las tres anchuras. |
| 1b Pie y lineas bajo el nombre | PASA con reserva | Pie con totales 878,092 / 885,852 / 5,000 / 2,760. Cero textos recortados. Tamanos: 13 px nombres e importes, 11 px lineas bajo el nombre y encabezados, 10 px solo la nota «Provisional (no cuenta)». |
| 1c Tarjetas por debajo de xl | PASA | A 390 y 1100 px cero tablas visibles, tarjeta de Camila con Saldo, Generado, Su ganancia, Compensado, Abono a deuda 400, Se le paga, Efectivo, Deuda y Provisional 1,200 (326 de 326 y 748 de 748 px). Semana 48 sin la linea de abono. Documento 386/386 y 1096/1096. |
| 2 Efectivo de la ficha | PASA | Cuarta, 1400 px: «Dar por entregada» 103 px y «Deshacer» 57 px, sin ancestro con scroll interno. A 1280: botones completos; la tabla «Entregas registradas» sobresale 10 px (276 de 266) y corta la columna Origen. |
| 3 Desplegable «Destinar parte de su paga a la deuda» | PASA | Oculto en Cuarta y en Camila (sin deuda); visible en Salome y Valentina (con deuda). |
| 4 Eje de «Ganancia por semana» | PASA | Valentina: 0, 250k, 500k, 750k, 1,000k; Salome: 0, 1.5k, 3k, 4.5k, 6k (saltos iguales y sin redondeo). A 390 px 4 fechas de 8. Documento sin desborde. |
| 5 Pestana Servicios | PASA | Tarjetas «5 SERVICIOS» (87 px, scroll 85) y «0 SERVICIOS» (88 px, scroll 86) sin recorte a 1280, 1400 y 390 px; solo fuentes Cinzel y Montserrat en la seccion. |
| 6 Auditor | PASA | `/auditor/dinero` (usuario demo.auditor) sin desborde: 938, 1058 y 1198 px de contenedor a 1280, 1400 y 1550; 390 px con tarjetas. Fichas de Cuarta, Salome y Valentina: cero botones de escritura en las cinco secciones (tambien con movimientos expandidos), cero campos, sin «Destinar». |
| 7a Dar por entregada y deshacerla | PASA | «Entrega cerrada», 0 pendientes y fila Entregada; «Deshacer» pide «Confirmar» y da «Abono deshecho: el efectivo vuelve a estar pendiente» (5,000 pendientes). |
| 7b Deshacer abono | PASA | Deuda nueva de 50, abonados 20 («Abonados 20»), «Deshacer» sin confirmar da «Abono deshecho» y la deuda vuelve a 50. |
| 7c Monto de deuda invalido | PASA | 0, -5 y vacio: «Escribe un monto valido»; el total de pendientes no cambia (560). |
| 7d Deshacer la deuda entera | PASA | «Confirmar borrado» da «Deuda deshecha»; pendientes 610 a 560. |
| 7e Regenerar registro | PASA | Con un registro corrompido por SQL (extras 7 contra 0) el dashboard muestra «1 discrepancia» y el boton; al pulsarlo sale «Registro de liquidación regenerado», la base vuelve a 0 y al recargar «Todo cuadra». |
| 7f Cruce FIN-18 | PASA parcial | Ver abajo. FALLA la pantalla `/jefe/caja`. |

### Defectos

P2
- **F1. `/jefe/caja` revienta con obligaciones de efectivo sin servicio.** Pantalla «No pudimos cargar esta seccion / Cannot read properties of null (reading 'slice')». Log del frontend: `TypeError: Cannot read properties of null (reading 'slice')`. `CashDeliveryPanel.tsx` hace `item.serviceId.slice(-6)` (lineas 122 y 139) y la columna `employee_cash_obligations.service_id` admite nulos. En la base hay tres filas con `service_id` nulo (Camila: 3,000 pagada y 1,200 provisional; Cuarta: 5,000), sembradas por SQL en rondas anteriores, pero el esquema las permite (existe `historicalServiceId`). La misma ficha de dinero ya rotula esos servicios «SR-??????». El jefe 2, que ve a Camila, no puede abrir su caja. En la sexta pasada la caja abria con otros datos. No es regresion de este commit; lo expone la siembra. Reproducir: entrar como jefe 2 y abrir `/jefe/caja`. API correcta: `GET /api/transport-operations/cash-obligations` da 200 con `serviceId: null`.

P3
- **F2. Titulo «Empleadas» aplastado entre 1024 y 1279 px.** La barra de filtros (Jefe, buscar, estado) es `sm:shrink-0` y mide 699 px: el bloque del titulo queda en 0 px a 1024, 19 px a 1100 y 198 px a 1279 (a 1280 en adelante, 199 px). El titulo y la ayuda «Abre a cualquiera...» desbordan o se ven sin espacio.
- **F3. «Cierre del servicio null».** El origen de la entrega registrada con «Dar por entregada» imprime la palabra `null` (la nota de la entrega de cierre no se rellena con el servicio cuando este no existe).
- **F4. «Regenerar registro» deja un instante la cabecera obsoleta.** Justo despues del toast y de `router.refresh` la cabecera siguio diciendo «1 discrepancia» sin boton; al recargar, «Todo cuadra».
- **F5. Fechas ISO crudas** en la pestana Servicios: «transferencias de sus servicios del 2026-11-30 al ...».
- **F6. Columna Origen cortada 10 px a 1280 px** en «Entregas registradas» de la ficha.
- Sigue: eje con «1,000k» (mezcla miles con k) y servicio sembrado como «SR-??????».

### Cruce de FIN-18 (admin contra transporte contra caja del jefe)

- Chofer Gerardo: ficha 220 de viajes menos 40 de multa = 180 se le paga; `/admin/dinero?tab=choferes` 180; `/admin/transport` (Semana) suma 220 de pago a Gerardo; dashboard «Pago a choferes 220». Hugo: 0 a pagar porque sus viajes siguen en «llegado» (150 en transporte, no finalizados).
- Efectivo de empleadas: caja del jefe 2 por API: exigible 6,219.12 (Valentina 2,969.12, Salome 3,250) = efectivo exigible del dashboard 11,219 menos los 5,000 de Cuarta, que es de otro jefe. «Compensado» del listado: Valentina 2,969 y Salome 3,250. Provisional 1,020,650 en caja e igual en el KPI del listado.
- `/admin/transport` no muestra totales de «Cortes de choferes» ni «Efectivo por entregar», solo enlaces a `/admin/dinero`; el plan decia «bloques con totales».
- Sin cruce por pantalla de `/jefe/caja` (F1).

### No ejecutado

- Captura legible del escritorio a 1280, 1400 y 1550 px: la ventana real no pasa de 500 px de ancho; las medidas son de iframes.
- `/jefe/caja` con datos sin servicio nulo, para ver la pantalla (no se tocaron las filas sembradas: la columna `service_id` es unica).
- Persona realmente fuera de jornada, empleada y chofer.

### Efectos secundarios en los datos

Cuarta: entrega de 5,000 registrada con «Dar por entregada» y deshecha (pendiente 5,000 de nuevo; quedan dos abonos marcados como deshechos). Salome: deuda «Cargo QA tercera ronda» de 50 creada, abonada 20, abono deshecho y deuda deshecha. El registro de liquidacion del servicio 05c1eb39 de Salome se corrompio por SQL y se regenero desde la interfaz (extras de nuevo en 0). La sesion de jefe de 127.0.0.1 se cerro y se reemplazo por la del auditor demo.


## Verificacion final del dinero (4 de diciembre de 2026)

Codigo: HEAD `adeeeb5` (fix: cabecera de panel que envuelve, fechas legibles, origen de entrega sin columna y tipografia de KPIs). Solo el frontend de `colombia-sexys-local` se reconstruyo, desde un worktree limpio de ese commit; el backend (construido desde `595c34d`) y la base `colombia_sexys_qa2` se conservaron. No se toco el stack `colombia-sexys`, no se uso `down -v`, sin commit ni push. Esta vez la ventana real midio 1584 x 805 (se vieron capturas de escritorio de 1543 px), pero las medidas por ancho siguen saliendo de iframes (el ancho de layout es el del iframe menos 4 px de barra: 1020, 1096, 1275, 1276, 1396 y 386).

### Resultado por punto

| Punto | Estado | Medido |
|---|---|---|
| 1 `/admin/dinero`: titulo y filtros | PASA | Titulo «Empleadas» de 347 px de ancho a 1024, 1100, 1200, 1279, 1280 y 1400 px (antes 0, 19 y 198). La barra de filtros baja de linea en todo el rango (arranca en x=309, como el titulo, y 36 a 60 px por debajo): mide 658 px a 1024 y 699 px desde 1100; a 1584 de ventana real titulo y barra comparten fila. Documento sin desborde: 1020/1020, 1096/1096, 1275/1275, 1276/1276, 1396/1396 y 386/386. |
| 2 Ficha: Servicios y Entregas | PASA con reserva | Servicios: «transferencias de sus servicios del 30 nov al 6 dic 2026», cero fechas ISO a 1280, 1400 y 390 (Cuarta y Camila). «Entregas registradas» (Cuarta, 1280): columnas Cuándo y Monto, 266 de 266 px, origen «En mano» como etiqueta bajo la fecha, sin columna Origen. Reserva 1: la nota de la entrega sigue diciendo «Cierre del servicio null» (F3). Reserva 2 (nuevo P3, F7): la tabla de arriba, «Efectivo por entregar» (Servicio, Debe, Estado), desborda su contenedor a 1280: 280 de 266 px en Cuarta, 287 en Camila, 314 en Valentina, con `overflow-x: auto` (la columna Estado queda tras scroll); a 1400 (302/302) y 390 (352/352) cabe. |
| 3 Regenerar registro | PASA | Registro de Salome (servicio 05c1eb39) corrompido por SQL con `extra_amount` 7 contra 0: el dashboard dice «1 discrepancia». Al pulsar, el aviso salio a los 0.5 s y la cabecera pasa a «Todo cuadra» entre 4.0 y 4.5 s despues, sin recargar (el tipo de navegacion sigue siendo el de la carga inicial; 8 sondeos de 500 ms con la cabecera vieja y luego el cambio). La base vuelve a 0. Reserva: unos 4 s de cabecera obsoleta tras el aviso. |
| 4 KPIs, StatCard, retos, candidatas | PASA con limitacion | `/admin/dashboard`: 7 cifras de 18 px o mas, 6 en Cinzel y 1 en Montserrat; `/admin/kpis`: 1 cifra en Cinzel. Cero cifras recortadas ni fuera del borde, y documento sin desborde a 1280 (1276/1276) y 390 (386/386) en las cuatro rutas. A 390 px el dashboard recorta con puntos suspensivos 7 textos de reportes (pensado: `truncate`). `/admin/retos` y `/admin/candidatas` no muestran ninguna cifra con los datos actuales (texto de 1173 y 1299 caracteres a 1280), asi que alli la tipografia de cifras NO se pudo comprobar. |
| 5 `/jefe/caja` con obligacion sin servicio | PASA | Jefe 2 (demo): carga sin error, titula 11,219 pendientes (Valentina 5 servicios 2,969; Salome 3,250; Cuarta 5,000), y la fila de Cuarta dice «Sin servicio asociado» (1 aparicion, de las 3 filas con `service_id` nulo en la base: las otras dos estan pagada y provisional). Documento 1580/1580, cero errores de consola. Corrige F1. |
| 6a Capturas de escritorio | PASA | Capturas reales (1543 x 784 de `/admin/dinero`; 784 x 371 de `/jefe/caja`) legibles. Ruta de la de `/admin/dinero`: `C:\Users\holaj\AppData\Local\Temp\claude-chrome-screenshots-0fpEtb\screenshot-1796373653469-3.jpg`. |
| 6b Portal de empleada | PASA | Valentina (en jornada) y Camila: las seis pestanas (Resumen, Ranking, Servicios, Reseñas, Mis Fotos, Retos) sin pantalla de error, documento 1580/1580, cero errores de consola. |
| 6c Persona realmente fuera de jornada | PASA | Camila cerro la jornada por la interfaz («Terminar mi jornada» > «Cerrar jornada»): base `en_jornada = false`, el portal dice «Fuera de jornada desde las 02:39 a.m.», «Jornada cerrada. Ya no se te van a asignar mas trabajos hoy» y «Volver a mi jornada»; tras recargar y recorrer las seis pestanas, sin error ni errores de consola. Se restauro con «Volver a mi jornada» («dentro de tu jornada»). |
| 6d Portal de chofer | PASA | Gerardo (demo.chofer1) con viaje en curso: pestanas Resumen, Ranking, Viajes, Reputación y Retos sin error, documento 1580/1580. Fuera de jornada («Fuera de jornada desde las 02:40 a.m.») sin errores de consola, y restaurado a «dentro de tu jornada». |

### Defectos

P3
- **F3 (sigue abierto). «Cierre del servicio null»** en la nota de la entrega de cierre registrada en Cuarta. El texto lo guarda el backend; no depende del frontend reconstruido.
- **F7 (nuevo). Tabla «Efectivo por entregar» de la ficha desborda a 1280 px**: 280, 287 y 314 contra 266 px (Cuarta, Camila, Valentina). La columna Estado queda tras scroll horizontal interno. Reproducir: `/admin/dinero/<id>` a 1280 px, pestana Efectivo.
- **F4 (reserva). Cabecera obsoleta unos 4 s** tras «Regenerar registro»: se actualiza sin recargar, pero tarda de 4.0 a 4.5 s tras el aviso.

Corregidos y verificados: F1, F2, F5, F6.

### No ejecutado

- Tipografia de cifras en `/admin/retos` y `/admin/candidatas`: sin cifras con los datos de la base.
- Ancho 390 px de los portales de empleada y chofer (solo escritorio) y de `/jefe/caja` (solo 1580 px).

### Efectos secundarios en los datos

El registro de liquidacion de Salome (servicio 05c1eb39) se corrompio por SQL y se regenero desde la interfaz (extras de nuevo en 0). Camila y Gerardo cerraron y reabrieron su jornada (de nuevo `en_jornada`). Sesiones de 127.0.0.1 cambiadas: auditor, jefe 2, Camila (empleada) y Gerardo (chofer); queda abierta la de Gerardo. El frontend local corre ahora desde `adeeeb5`; worktree en `scratchpad/qa8`.
