# Informe de pruebas de extremo a extremo (30 de noviembre de 2026)

Código probado: `main` en `0a8bf5c` (el commit de verificación de teléfono,
referidos, zonas de tarifa, control de transferencias y encuesta de viaje).
Entorno: pila local de Docker, base `colombia_sexys_qa` vacía y migrada desde
cero, datos de demostración, navegador Chrome con sesión real de cada rol y
scripts de API con sesión y CSRF. IA, R2, SMS y push reales desactivados.

## Cobertura

| Área | Resultado |
|---|---|
| Tests unitarios del backend | 560 en 46 suites, en verde; `tsc` limpio en backend y frontend |
| Migraciones desde cero (1783... a 1900000000011) | Todas se aplican, 0 pendientes |
| 93 rutas GET sin parámetros x 6 identidades | 0 errores 5xx |
| 218 rutas que escriben x 5 roles, cuerpo vacío e id inexistente | 0 errores 5xx |
| Pantallas por SSR (84 rutas: admin, jefe, empleada, chofer, cliente) | Todas cargan, sin textos de error |
| Redirecciones por rol (21 combinaciones) | Correctas |
| Conciliación contable propia del sistema | 25 de 25 verificaciones en verde |
| Vista móvil 390 px (7 pantallas de cliente) | Sin desborde horizontal |
| Cero emojis y restos de Telegram en el código | Sin hallazgos |

Flujos de servicio probados de extremo a extremo: creación por jefe desde la
interfaz, envío a la empleada, aceptación por la empleada en su portal,
transporte interno (ida y regreso) con chofer desde su portal, transporte
externo (Uber/DiDi) con costo, extras, extensión, pánico, cierre, rechazo por
empleada y por jefe, cancelación en seis estados, reoferta entre choferes,
aceptación simultánea de dos choferes (un solo ganador), reasignación de chofer
y de empleada, corte semanal con confirmación y deshacer.

Funciones nuevas: verificación de teléfono (con bloqueo tras 5 intentos y
enfriamiento), referidos, zonas de tarifa (precio solo dentro de la zona),
encuesta de viaje (con deduplicación), retos con condiciones y control de
transferencias.

## Correcciones de los hallazgos altos

Los tres están corregidos, con pruebas, y verificados en el entorno real
(sin commitear). Suites en verde: backend 2.102 pruebas, frontend 591.

1. **Expulsión al login.** Tres cambios: `/auth/me` tiene un cupo propio de 600
   por minuto y sesión (`LIMITE_DE_CONSULTAS_DE_SESION`), que es la causa real;
   el middleware solo trata 401 y 403 como sesión inválida (un 429 o un 5xx es
   `incomunicado`, `sesionTrasRespuestaFallida`); y las precargas de Next no
   preguntan el rol (`esPrecarga`). Verificado en el navegador: 12 pantallas de
   admin seguidas sin expulsión y 0 respuestas 429. Antes caía en la tercera.
   Pruebas: `middleware.spec.ts`, `acceso-personal.spec.ts`,
   `cupo-de-auth-me.spec.ts`.
2. **Precio base.** `precioBaseHoraPactado` debe ser mayor que cero al crear
   (`@IsPositive`) y al editar (`@Min(1)`). Prueba: `precio-del-servicio.dto.spec.ts`.
3. **Avance de viaje por la empleada.** No puede avanzar un viaje con chofer
   (409 «Este viaje lo avanza el chofer desde su portal»; el jefe sí puede
   forzarlo), y el estado del servicio se valida antes de escribir el viaje, así
   que un 409 ya no deja nada movido (`resolverAvanceDeEmpleada`). El Uber de la
   empleada sigue funcionando. Pruebas: `avance-de-empleada.spec.ts` y el
   bloque nuevo de `services.transport.spec.ts` (4 de ellas fallan sin el arreglo).

## Hallazgos (ordenados por gravedad)

### Altos (corregidos)

1. **El panel expulsa al usuario al login tras unas pocas pantallas.** La barra
   lateral del admin tiene 41 enlaces y Next lanza 24 precargas al cargar el
   dashboard. Cada precarga pasa por `middleware.ts`, que llama a `/auth/me`.
   Con el límite de 100 peticiones por minuto por sesión (`app.module.ts`),
   unas cuatro pantallas seguidas dan 429, y `rolDeLaSesion` trata cualquier
   respuesta no OK como `sin-sesion` y redirige a `/ingresar`. Reproducido tres
   veces en el navegador con navegación normal. Arreglo: en `rolDeLaSesion`
   distinguir 401/403 de 429 y 5xx (estos dos como `incomunicado`), y/o excluir
   las precargas del chequeo, y/o `@SkipThrottle` en `/auth/me`. Es el hallazgo
   B del informe anterior, pero aquí se reproduce sin ningún abuso.
2. **Se puede crear un servicio con precio base negativo o cero.**
   `POST /services` con `precioBaseHoraPactado: -100` da `totalFinal: -200`; con
   0 da 0. Falta `@IsPositive()`/`@Min(1)` en `CreateServiceDto`.
3. **El endpoint de estado de la empleada se salta al chofer.**
   `POST /employee-portal/trips/:id/status` (`en_camino`/`llegue`) funciona sobre
   viajes internos, que deberían avanzar solo por el chofer: la interfaz no
   ofrece esos botones, pero la API sí. Con el viaje sin chofer responde 409 y
   aun así deja el viaje en `en_curso` y luego `finalizado` (escritura sin
   transacción), el servicio queda atascado en `esperando_transporte_ida`, y si
   había chofer asignado este queda con `disponible=false` y sus botones dan 409.

### Medios

4. **El botón «Nuevo servicio» del admin no sirve.** `operacion-client.tsx:781`
   abre `CreateServiceDialog` sin `initialEmployees`, el selector de empleada
   queda vacío y es obligatorio. En las pantallas del jefe sí funciona.
5. **`POST /services` con empleada inexistente devuelve 500**
   (`EntityNotFoundError`); debería ser 404.
6. **Se crean servicios para empleadas ocupadas o inactivas**, sin aviso. Un
   mismo portal acaba con varios servicios abiertos y `activeService` muestra
   uno pendiente de aceptar en lugar del que está en curso. Además el formulario
   del jefe etiqueta como «(Disponible)» a una empleada ocupada y a una inactiva.
7. **La siembra de demostración no se puede repetir** sobre una base con datos:
   el borrado falla con `FK_viajes_driver_settlement` (se borra `driver_settlements`
   antes que `viajes`). Corregir el orden de limpieza en `sembrar-datos-demo.ts`.
8. **Extra con tarjeta a cualquier precio** (hallazgo A anterior, sigue abierto).
   Probado con 500.000: el servicio factura 510.500 y la empleada queda debiendo
   522.765 en efectivo, que absorbe toda su paga del corte. Además, en un
   servicio en efectivo la obligación de efectivo incluye los extras pagados con
   tarjeta; la conciliación lo da por bueno, así que es una decisión de negocio
   que conviene confirmar.

### Bajos

9. `jefe2` pudo cancelar un servicio en curso de `jefe1`. Confirmar si cualquier
   jefe debe poder operar servicios ajenos.
10. `POST /services` acepta latitud y longitud fuera de rango, cita programada en
    el pasado, notas de 100 KB y un servicio sin cliente ni nombre.
11. La encuesta de viaje no muestra ningún mensaje cuando se marca «Mal» y se
    envía sin el comentario obligatorio: el formulario no hace nada.
12. Textos: «agregar asignar chofer interno» (diálogo de aceptar servicio) y
    «tres amigos que te invitaste» (tarjeta de referidos).
13. Se pueden marcar condiciones de un reto ya cancelado.
14. En la lista del jefe, el botón «Confirmar y enviar a empleada» aparece activo
    en servicios en curso y agendados (el backend responde 409 y no cambia nada;
    los datos demo traen `en_curso` con estado operativo `preparacion`).
15. `POST /driver-portal/trips/:id/accept` con un id que no existe responde
    «Otro chofer tomó este viaje primero» (hallazgo E anterior).
16. `POST /staff-onboarding/me/questionnaire` acepta un cuerpo vacío.
17. Un código de referido inexistente se ignora en silencio al registrarse.

### Entorno (no es un fallo de `main`)

18. La rama `local-docker` comprime las migraciones en un `EsquemaBase` y no es
    compatible con la cadena de `main` (1783... a 1900000000011). Una base
    creada con esa rama falla al migrar con `main` («relation already exists»).
    `docker-compose.local.yml` y el `CMD` que migra al arrancar no están en
    `main`.

## Lo que no se pudo probar

- **Reserva con IA:** no hay clave de xAI, así que no se generan borradores de
  reserva. Se probó el chat, el relevo al jefe, la toma de control y el rechazo
  sin borrador.
- **Servicios grupales, registros a mano (creación), turnos, mapa, evidencias,
  onboarding y candidatas:** solo se comprobó que cargan y que sus rutas no dan
  500; no se recorrieron sus flujos completos.
- **Subida de archivos (fotos, audio, comprobantes), push, tiempo real (SSE) y
  SMS real:** no probados; el SMS se leyó del log del proveedor de desarrollo.
- **Vista móvil del admin, jefe, empleada y chofer:** no medida (sí la del
  cliente).
- **Carga y rendimiento bajo concurrencia:** fuera de alcance.
