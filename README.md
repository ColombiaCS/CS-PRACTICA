# Colombia Sexys

Monorepo de producción para el catálogo público, panel administrativo y
operación interna. Incluye:

- `catalogo-cs`: Next.js 15 y React 19.
- `backend`: NestJS 11, TypeORM y PostgreSQL.
- PostgreSQL 16 administrado por Docker Compose.
- Cloudflare R2 para imágenes e integración opcional con Groq.

## Requisitos

- Node.js 20.
- pnpm 10.34.0 mediante Corepack.
- Docker Engine y Docker Compose v2.

```bash
corepack enable
corepack prepare pnpm@10.34.0 --activate
pnpm install --frozen-lockfile
```

## Variables de entorno
l
Hay tres plantillas:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp catalogo-cs/.env.example catalogo-cs/.env.local
```

Reemplaza todos los valores `REEMPLAZAR_*`. Genera secretos diferentes:

```bash
openssl rand -base64 48
```

En Docker, `BACKEND_API_URL` debe ser `http://backend:4000`. Para desarrollo
local sin Docker debe ser `http://localhost:4000`.

Los archivos reales `.env` no se confirman en Git.

### Telegram (solo ubicacion de las modelos)

Telegram es opcional y se usa unicamente para que las modelos compartan su
ubicacion en tiempo real. Con `TELEGRAM_MODO=desactivado` (el valor por defecto)
no hay bot y el reparto usa la ubicacion del navegador.

| Variable | Para que sirve |
|---|---|
| `TELEGRAM_MODO` | `desactivado`, `webhook` (produccion) o `polling` (local, sin URL publica). |
| `TELEGRAM_BOT_TOKEN` | Token que da @BotFather. Obligatoria si el modo no es `desactivado`. |
| `TELEGRAM_BOT_USERNAME` | Usuario del bot, sin `@`. Obligatoria si el modo no es `desactivado`. |
| `TELEGRAM_WEBHOOK_SECRET` | Cadena propia de 16 a 256 caracteres `A-Za-z0-9_-`. Obligatoria en `webhook`. |
| `TELEGRAM_UBICACION_SILENCIO_MIN` | Minutos sin ubicacion antes de avisar a la modelo en jornada (3 a 14, por defecto 10). |
| `TELEGRAM_UBICACION_REAVISO_MIN` | Minutos entre avisos del mismo episodio (por defecto 10, maximo 3 avisos). |

En modo `webhook` el backend registra solo la URL `WEB_URL/api/telegram/webhook`
al arrancar (el frontend la reenvia al backend, y debe ser HTTPS y publica). No
hay que llamar a `setWebhook` a mano. Para comprobarlo:
`https://api.telegram.org/bot<TOKEN>/getWebhookInfo`.

## Desarrollo y validación

```bash
pnpm dev:backend
pnpm dev:frontend
pnpm lint
pnpm test
pnpm build
pnpm check
```

Para publicar PostgreSQL y backend sólo en loopback durante desarrollo:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db backend
```

## Producción con Docker

El Compose de producción:

- No publica PostgreSQL.
- No publica NestJS.
- Expone Next.js únicamente en `127.0.0.1:3001`.
- Espera healthchecks antes de iniciar servicios dependientes.
- Conserva PostgreSQL en `colombia_sexys_postgres_data`.

```bash
docker compose config --quiet
docker compose build
docker compose up -d --wait db
docker compose run --rm --no-deps backend \
  node node_modules/typeorm/cli.js migration:run -d dist/data-source.js
docker compose up -d --wait backend frontend
docker compose ps
```

Nunca ejecutes `docker compose down -v`: eliminaría el volumen de PostgreSQL.

## Salud

- Backend liveness: `GET /health/live`.
- Backend readiness con PostgreSQL: `GET /health/ready`.
- Frontend: `GET /api/health`.

Desde el VPS:

```bash
curl --fail http://127.0.0.1:3001/api/health
docker compose exec -T backend wget -qO- http://127.0.0.1:4000/health/ready
```

## Migrar PostgreSQL desde otro VPS

1. Comprueba versiones en origen y destino:

   ```bash
   pg_dump --version
   docker compose exec db postgres --version
   ```

2. Detén temporalmente las escrituras en el origen y genera el corte:

   ```bash
   pg_dump --format=custom --no-owner --no-acl \
     --dbname='CONNECTION_STRING_ORIGEN' \
     --file=colombia-sexys-cutover.dump
   sha256sum colombia-sexys-cutover.dump \
     > colombia-sexys-cutover.dump.sha256
   ```

3. Transfiere ambos archivos:

   ```bash
   scp colombia-sexys-cutover.dump* usuario@VPS_NUEVO:/tmp/
   ```

4. En el VPS nuevo, con los contenedores de aplicación aún detenidos:

   ```bash
   cd /opt/colombia-sexys
   ./scripts/restore-postgres.sh /tmp/colombia-sexys-cutover.dump --confirm
   docker compose run --rm --no-deps backend \
     node node_modules/typeorm/cli.js migration:run -d dist/data-source.js
   ```

5. Compara conteos de tablas críticas, inicia la aplicación y conserva el VPS
   anterior hasta completar la aceptación.

## Backups

Los scripts crean dumps custom, checksum SHA-256, bloqueo contra ejecuciones
simultáneas y rotación:

```bash
sudo PROJECT_DIR=/opt/colombia-sexys \
  BACKUP_ROOT=/var/backups/colombia-sexys \
  ./scripts/backup-postgres.sh daily
```

Instala la programación de 7 diarios y 4 semanales:

```bash
sudo install -m 644 deploy/cron/colombia-sexys-backup \
  /etc/cron.d/colombia-sexys-backup
```

Estos backups permanecen en el mismo VPS y no protegen frente a pérdida total
del servidor. Deben migrarse a almacenamiento externo en una segunda fase.

Prueba una restauración antes del lanzamiento usando una base temporal o una
ventana controlada. `restore-postgres.sh` reemplaza el contenido actual.

## Reiniciar la base de datos (empezar de cero)

`backend/src/scripts/reiniciar-base-datos.ts` deja la base como nueva: borra toda
la operacion y conserva las cuentas de acceso y la configuracion. Es
destructivo e irreversible salvo desde un respaldo. Hace lo contrario de
`limpiar-base-datos.ts` (que conserva modelos, jefes y choferes).

**Se conserva:** usuarios `admin` y `auditor` (todos) con sus preferencias y
sesiones; los clientes con cuenta de acceso (fila de `clientes`, su usuario con
rol `cliente`, sesiones y verificaciones de correo y telefono); la configuracion
(`preset_service_locations`, `zonas_tarifa`, `transport_settings`,
`authorized_bank_accounts`, `employee_regulations`, `regulation_questions`,
`regulation_options`, `screening_questions`) y, aunque no se pidieron,
`liquidation_settings` y `loyalty_tiers`: el corte semanal y la lealtad no
funcionan sin ellas y ninguna migracion las vuelve a sembrar. Las tablas de
sistema (`migrations`, `typeorm_*`) nunca se tocan.

**Se borra:** todo lo demas, incluidos modelos, jefes, choferes, empleadas,
servicios, viajes, dinero, reportes, chats, lealtad y puntos de los clientes, y
los clientes que no tienen cuenta de acceso. El criterio es una lista blanca
(`reiniciar-base-datos.plan.ts`): una tabla nueva que se anada despues se trata
como borrable salvo que se registre alli.

**Como lo hace:** lee tablas y llaves foraneas del catalogo de PostgreSQL, borra
con `DELETE` en orden topologico (hojas primero) dentro de una sola transaccion
(nunca `TRUNCATE ... CASCADE`), bloquea las tablas y toma un advisory lock
(`ADVISORY_LOCKS.reinicioDeBase`). Si una tabla que se conserva apunta a filas
que se borran, pone esa columna en `NULL` si admite NULL (hoy:
`liquidation_settings.updated_by_user_id` y `transport_settings.updated_by_user_id`)
y, si no la admite, aborta sin tocar nada. Los ciclos de llaves se rompen
anulando una columna anulable de filas que igualmente se borran (hoy no hay
ciclos; `liquidation_records.adjusts_record_id` es una autorreferencia RESTRICT y
se anula igual). Antes de confirmar verifica cuentas, configuracion y tablas en
cero, y revierte si algo no cuadra. Reinicia la secuencia `realtime_outbox_id_seq`;
no hay folios ni contadores globales mas (el folio de un servicio sale de su id y
las prorrogas se numeran por servicio).

### Procedimiento

Todo desde la raiz del proyecto en el servidor. Nunca uses `docker compose down -v`.

1. **Mantenimiento.** Detén el trafico y deja solo PostgreSQL:

   ```bash
   docker compose stop frontend backend
   docker compose up -d --wait db
   ```

2. **Respaldo y prueba de restauracion** (obligatorio):

   ```bash
   sudo PROJECT_DIR=/opt/colombia-sexys BACKUP_ROOT=/var/backups/colombia-sexys \
     ./scripts/backup-postgres.sh daily
   DUMP=$(ls -t /var/backups/colombia-sexys/daily/*.dump | head -1)
   (cd "$(dirname "$DUMP")" && sha256sum --check "$(basename "$DUMP").sha256")

   # Restaurar en una base temporal, sin tocar la real, y comprobar que tiene datos
   docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" verificacion_reinicio'
   docker compose exec -T db sh -c \
     'pg_restore --no-owner --no-acl --exit-on-error -U "$POSTGRES_USER" -d verificacion_reinicio' < "$DUMP"
   docker compose exec -T db sh -c \
     'psql -U "$POSTGRES_USER" -d verificacion_reinicio -c "SELECT count(*) FROM usuarios"'
   docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" verificacion_reinicio'
   ```

   Copia el `.dump` fuera del VPS antes de seguir.

3. **Ensayo** (no escribe nada; imprime por tabla filas y filas a borrar, tablas
   conservadas, cuentas que se quedan, columnas que pasan a NULL y avisos):

   ```bash
   docker compose run --rm --no-deps backend node dist/scripts/reiniciar-base-datos.js
   ```

   Revisa que la lista de admins, auditores y clientes sea la esperada. Termina
   imprimiendo el comando exacto de la ejecucion. Desde un checkout local:
   `corepack pnpm --filter backend db:reset:ensayo` (compila primero).

4. **Ejecucion real.** Hacen falta todas estas condiciones o el script aborta sin
   conectarse: `--confirmar`, `--en-produccion` (siempre en el contenedor, porque
   el host es `db`, que no es local), `--respaldo-hecho` (declaras que hiciste y
   verificaste el respaldo), `--base=<nombre>` igual a la base a la que se conecta
   y `--frase="REINICIAR PRODUCCION"` (o la variable `REINICIO_FRASE`):

   ```bash
   docker compose run --rm --no-deps backend node dist/scripts/reiniciar-base-datos.js \
     --confirmar --en-produccion --respaldo-hecho \
     --base="$DATABASE_NAME" --frase="REINICIAR PRODUCCION"
   ```

   Aborta ademas si no queda al menos un admin y un auditor activos. Es
   idempotente: repetirlo no rompe nada. El script `db:reset:prod` de
   `backend/package.json` equivale a `node dist/scripts/reiniciar-base-datos.js`
   para entornos con pnpm.

5. **Verificacion.** Levanta y comprueba:

   ```bash
   docker compose up -d --wait backend frontend
   curl -fsS http://127.0.0.1:3001/api/health
   ```

   Entra con un admin y con un auditor, crea una modelo y un servicio de prueba,
   y entra con una cuenta de cliente.

6. **Limpieza de archivos (aparte).** Las fotos y comprobantes en Cloudflare R2 NO
   se borran y quedan huerfanos. La aplicacion escribe bajo los prefijos
   `modelos/`, `posts/`, `evidencias/` y `chat/`; se vacian a mano (consola de R2
   o `rclone`) solo despues de comprobar que el reinicio quedo bien.

**Efectos a tener en cuenta:** las cookies y sesiones de los usuarios borrados
(jefes, choferes, empleadas) dejan de funcionar; las de admins, auditores y
clientes siguen. Cualquier peticion que escriba durante el reinicio espera al
bloqueo de tablas o falla, por eso se para el trafico.

### Rollback

- Si el script falla o la verificacion no cuadra, la transaccion se revierte sola y
  no queda ningun cambio.
- Si ya confirmo y hay que volver atras, restaura el respaldo del paso 2 (reemplaza
  el contenido actual y detiene frontend y backend):

  ```bash
  sudo ./scripts/restore-postgres.sh "$DUMP" --confirm
  docker compose up -d --wait backend frontend
  ```

## Nginx y dominio

Primero audita el VPS:

```bash
docker ps --format 'table {{.Names}}\t{{.Ports}}'
docker compose ls
sudo ss -lntp
sudo nginx -T
```

Cuando exista dominio, sustituye `APP_DOMAIN` en
`deploy/nginx/colombia-sexys.conf.template`, instala el archivo como un virtual
host independiente, y valida antes de recargar:

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d APP_DOMAIN
```

No reinicies ni elimines la aplicación que ya ocupa el VPS.

## GitHub Actions

`CI` valida pull requests y `main` con instalación congelada, lint, pruebas,
build y Compose. Tras un CI exitoso en `main`, `Deploy production` se conecta
por SSH y despliega el commit validado.

Configura estos secretos:

- `VPS_HOST`
- `VPS_PORT`
- `VPS_USER`
- `VPS_SSH_KEY`
- `VPS_PROJECT_PATH`, normalmente `/opt/colombia-sexys`

El VPS conserva las variables de aplicación; no se almacenan en GitHub.
El usuario SSH necesita acceso a Docker, al repositorio y al directorio de
backups.

El despliegue crea un backup antes de migrar. Si una migración falla, no
actualiza backend/frontend ni intenta revertir automáticamente la base.

## Rollback y diagnóstico

Para volver al código anterior sin revertir migraciones:

```bash
git log --oneline -n 10
./scripts/deploy.sh COMMIT_ANTERIOR
```

Antes del rollback verifica que el código anterior sea compatible con el
esquema ya migrado.

Diagnóstico:

```bash
docker compose ps
docker compose logs --tail=200 db backend frontend
docker inspect colombia_sexys_postgres_data
df -h
free -h
```
