# Propuesta de rediseño: dinero y seguimiento de personas en el panel admin

Fecha: 3 de diciembre de 2026. Documento de diseño; no modifica código.
Alcance: `/admin/dashboard`, `/admin/dinero` y su ficha, `/admin/liquidations` y su
detalle, `/admin/driver-settlements`, el expediente de la modelo y las vistas
`/auditor/*`, que montan los mismos componentes con `soloLectura`.

Objetivo: que el admin lea con claridad a cada persona (empleada, chofer, jefe)
por separado y entienda su dinero como una cuenta que cuadra: lo que generó, lo
que se le descuenta, lo que se le paga y lo que queda pendiente.

---

## 1. Diagnóstico por pantalla

### 1.1 El dinero de una empleada se lee en cuatro sitios distintos

| Dónde | Qué muestra | Componente |
|---|---|---|
| `/admin/dinero/[id]` | Saldo, 8 KPI, tendencia, mezcla de pago, efectivo, deudas | `components/erp/dinero-ficha.tsx` |
| `/admin/liquidations/[id]` | 4 KPI, simulación, oficina frente a empleada, comprobantes, conciliación | `components/erp/liquidacion-empleada.tsx` |
| `/admin/liquidations` (abajo) | Selector por chips, 4 métricas, comparación, resumen, desglose, deudas | `components/liquidations/liquidations-client.tsx` |
| `/admin/modelos/[id]` | Neto, deuda abierta, tabla de deudas, enlaces a las dos anteriores | `components/erp/expediente-modelo.tsx:179,345,355,372` |

Ninguna de las cuatro tiene la cuenta completa y cada una nombra las cifras de
otra manera ("Bruto de la empleada", "Pago bruto semanal", "Su ganancia";
"Efectivo retenido", "Efectivo compensado"; "Deuda remanente", "Efectivo
pendiente posterior", "Efectivo por entregar").

### 1.2 `/admin/dinero` (listado) — `components/erp/dinero-listado.tsx`

- Las columnas no suman al saldo. "Efectivo" pinta `cashOutstanding` (todo el
  efectivo exigible, antes de compensar) y "Deuda" pinta
  `debtOutstanding + remainingCashDebt` (`:221-239`). El resto del efectivo que
  no alcanza a compensarse sale en las dos columnas a la vez; el saldo
  (`employee-money.service.ts:243-247`) lo cuenta una sola vez. Quien intenta
  cuadrar la fila a mano no puede.
- No tiene selector de semana: la página acepta `?start&end`
  (`app/admin/dinero/page.tsx:29-32`) pero ninguna pantalla los ofrece.
- 8 columnas en `ErpTable`, que solo hace `overflow-x-auto`
  (`components/erp/primitives.tsx:281`): en 390 px se lee una columna y media.
- Lo provisional (Uber sin confirmar) no aparece en ningún lado del listado.
- No hay forma de ver el equipo de un jefe: el backend no manda el jefe en la fila
  (`components/erp/dinero/types.ts:16-44`).

### 1.3 `/admin/dinero/[id]` (ficha) — `components/erp/dinero-ficha.tsx`

- El saldo grande de la ficha y el de su fila en el listado son cuentas
  distintas. Ficha: `neto - deuda` (`employee-money.service.ts:419`). Listado:
  `neto - deuda - efectivo por entregar` (`:243-247`). Con efectivo sin compensar,
  la misma persona sale "Debe" en el listado y "A favor de ella" en su ficha. Es
  un defecto, no de presentación.
- Las cuatro filas del bloque Saldo (`:240-260`) no suman el total: el neto ya
  trae restado lo compensado, "Efectivo que no ha entregado" es el total antes de
  compensar y las multas ya están dentro del bruto. Parecen sumandos y no lo son.
- Información repetida: efectivo y deuda salen en el bloque Saldo (`:246-255`),
  otra vez como KPI (`:306-315`) y otra vez en `PanelEfectivo` y `PanelDeudas`.
- "Cómo entró el dinero" (`:326-355`) mezcla la forma de pago (efectivo,
  transferencia, tarjeta) con el reparto (extras, comisión de la casa,
  transporte): dos preguntas en una lista.
- Falta la fórmula: no se ve "servicios por su porcentaje", ni la comisión de
  tarjeta sobre extras, ni el reembolso de Uber, ni el descuento a deuda.
- "Marcar como pagada" (`:196-204`) llama a `marcarComoPagada`
  (`app/admin/dinero/actions.ts:143-145`) sin `porcentajeADeuda`: desde la ficha
  siempre se confirma con 0 % a deuda. El único sitio que deja elegirlo es el
  selector de `/admin/liquidations` (`liquidations-client.tsx:370-383`).
- No hay navegación entre semanas.
- No muestra los servicios de la semana: para verlos hay que ir a
  `/admin/liquidations/[id]`.

### 1.4 `/admin/liquidations` (hoja de corte)

- Dos pantallas apiladas con dos cabeceras: `ErpPageHeader` "Hoja de corte
  semanal" (`app/admin/liquidations/page.tsx:32-35`) y `PageHeader` "Hoja de
  corte" (`liquidations-client.tsx:293`).
- Dos semanas independientes: la tabla está fija en la semana en curso
  (`page.tsx:17-18`) y el selector de abajo tiene su propio `WeekSelector`.
  Moviendo el de abajo, la tabla de arriba sigue en otra semana.
- Modo chofer con semana natural (`liquidations-client.tsx:64-65`) mientras
  `/admin/driver-settlements` usa la semana operativa: dos cortes del mismo chofer
  con rangos distintos.
- Una empleada con dos jefes sale en los dos grupos de chips
  (`liquidations-client.tsx:236-244`).
- Las 4 métricas del selector (`:364-367`) repiten las KPI de la tabla de arriba
  para una persona; `LiquidationSummary` y `LiquidationBreakdown` repiten el
  corte con otras etiquetas; `DebtManager` (`:404`) duplica `PanelDeudas`.
- `CorteSemanal` (`components/erp/corte-semanal.tsx`): 9 columnas (`:118-131`), la
  multa va como subtítulo de la persona (`:146-150`) y además en un panel aparte
  (`:219-254`). La fila enlaza al corte (`:151`), no a la ficha de dinero.
- `getWeeklySummary` solo devuelve a quien tiene registros en la semana
  (`backend/src/liquidations/liquidations.service.ts:297`): quien debe y no
  trabajó no está en la hoja (la tarjeta de deuda lo compensa a medias).
- `LiquidationBreakdown` (`components/liquidations/liquidation-breakdown.tsx:15-29`)
  pone "Pagos electrónicos" y "Membresías" bajo "Descuentos y salidas" y
  "Efectivo pendiente de entrega" (`employeeCashDue`, una tercera medida del
  efectivo) bajo "A favor de la empresa". No es un desglose que cuadre.
- `font-serif` en `liquidations-client.tsx:361,453`, fuera de los tokens.

### 1.5 `/admin/liquidations/[id]` — `components/erp/liquidacion-empleada.tsx`

- La KPI "Deuda remanente" (`:133-142`) pinta `remainingCashDebt`, que es
  efectivo, no deuda. Es justo la confusión que el cierre Z4 corrigió en la tabla
  ("Efectivo por entregar") y aquí sigue.
- No hay desglose: 4 KPI y directamente la comparación oficina frente a empleada.
- `Fila` (`:174-208`) está declarada y no se usa.

### 1.6 `/admin/driver-settlements` — `components/erp/driver-settlements-client.tsx`

- La página deja entrar al jefe (`app/admin/driver-settlements/page.tsx:11`) pero
  `GET transport-operations/driver-settlements` solo admite admin (el `@Roles` de
  clase en `backend/src/transport-operations/transport-operations.controller.ts:41`)
  y la llamada no va envuelta en `optionalSource` (`page.tsx:14`): un jefe ve la
  pantalla de error.
- Fija en la semana en curso, sin navegación.
- No hay ficha de chofer con su dinero: `/admin/drivers/[id]` es solo perfil y
  mapa. El detalle por chofer vive en el modo chofer de `/admin/liquidations`.
- "Payout" (`:158,:202`) es un anglicismo en la interfaz.

### 1.7 `/admin/dashboard` (Centro de Mando)

- Dos cifras de efectivo pendiente en la misma pantalla con cálculos distintos:
  la KPI "Efectivo en calle" (`components/erp/centro-de-mando.tsx:392-414`, todas
  las empleadas, `resumirEfectivoPendiente`) y "Efectivo por recaudar" del bloque
  Cierre semanal (`components/erp/semana-en-curso.tsx:211-214`, solo quien trabajó
  esa semana y antes de compensar).
- El subtítulo del Cierre semanal es el nombre de una tabla:
  "liquidaciones_semanales - estado del corte" (`semana-en-curso.tsx:368`).
- "Facturado en la semana" (SQL de `god-eye.service.ts` sobre servicios) e
  "Ingreso de la semana" de `/admin/dinero` (`totalCollected` de los registros de
  liquidación) se llaman distinto, salen de fuentes distintas y nadie explica la
  diferencia. La conciliación tiene un tercer "Desglose del dinero".
- No dice a quién hay que atender: muestra totales, no personas.

### 1.8 Menú

"Hoja de corte" está en Uso diario (`components/admin/AdminLayoutClient.tsx:74`) y
"Dinero del Personal" en Finanzas (`:92`). Son la misma población y la misma
semana vistas con columnas distintas.

### 1.9 Cálculo que condiciona el desglose

`backend/src/liquidations/liquidation-calculator.ts`:

- La parte de la empleada por servicios (`employeeShareTotal`, `:84,:223`) se
  calcula pero no se devuelve: la pantalla no puede escribir "servicios por su
  porcentaje".
- `employeeGrossPay = max(0, -result)` (`:255`): si las multas superan lo
  generado, el exceso desaparece del bruto y no pasa a deuda.
- La promoción entra en ventas y en la comisión de la casa, pero no en la parte de
  la empleada (`:136-140,:219-223`): ventas menos comisión menos parte de ella deja
  un residuo de (100 - %) de 300 por promoción. Un desglose que cuadra lo enseña.
- Uber: con pago electrónico se reembolsa a la empleada en el corte; con efectivo
  ya se resta del efectivo a entregar
  (`backend/src/liquidations/office-liquidation-sync.service.ts:213-219`).

---

## 2. Principios de jerarquía

1. **Una persona, una cuenta.** Cada persona tiene una sola ficha, y en ella la
   cuenta se lee de arriba abajo con signos (+, -, =) y subtotales que cuadran.
2. **Lo primero que se ve es la decisión.** Arriba de cada pantalla, en este
   orden: cuánto hay que pagar o cobrar, a quién y qué falta por hacer
   (liquidar, abonar, revisar).
3. **Un concepto, un nombre, una cuenta.** Vocabulario fijo en toda el área:

   | Término | Qué es | Campo |
   |---|---|---|
   | Generado | Lo que cobró al cliente en la semana | `totalCollected` |
   | Su ganancia | Bruto de la semana para ella | `employeeGrossPay` |
   | Efectivo compensado | Efectivo que se descuenta de su ganancia | `cashOffset` |
   | Abono a deuda | Lo que el corte destina a su deuda | `debtOffset` |
   | Se le paga | Neto del corte | `netEmployeePay` |
   | Efectivo por entregar | Efectivo exigible que sigue en su poder | `remainingCashDebt` |
   | Efectivo provisional | Pendiente de confirmar Uber; no cuenta | `provisional` |
   | Deuda | Préstamos y cargos vivos | `debtOutstanding` |
   | Saldo | Se le paga, menos deuda, menos efectivo por entregar | `balance` |

   Desaparecen "bruto", "retenido", "remanente", "payout" y "pendiente posterior".
4. **Las columnas de una tabla siguen el orden de la fórmula** y la última es el
   resultado. Ninguna cifra aparece en dos columnas.
5. **Móvil primero:** por debajo de `md` cada persona es una tarjeta con el saldo
   grande y tres cifras; la tabla solo desde `md`.
6. **Totales siempre**, y la semana siempre visible y navegable con el mismo
   selector en todas las pantallas.
7. **Sin duplicados:** cada cifra vive en un sitio y las demás pantallas enlazan.

---

## 3. Propuesta por pantalla

### 3.1 Dinero del personal (listado único)

Se fusionan `/admin/dinero` y `/admin/liquidations` en una sola pantalla
(pregunta P1). La ruta vieja redirige, igual que ya hace `/admin/cartera`.

- Se quita: el `LiquidationsClient` de debajo, las 4 KPI que repiten la tabla, el
  panel de multas aparte y la columna "Deuda" que suma efectivo.
- Se agrega: selector de semana, pestañas Empleadas / Choferes / Equipos, progreso
  del cierre, filtro por jefe, efectivo provisional, tarjetas en móvil.
- Se reordena: columnas en orden de la fórmula.

Móvil (390 px):

```
+--------------------------------------+
| DINERO DEL PERSONAL                  |
| < Sem 48 - 23 nov a 29 nov >         |
| [Empleadas] [Choferes] [Equipos]     |
+--------------------------------------+
| Por pagar        $ 42,300            |
| Por cobrar       $ 18,150            |
| Cierre  7 de 11 liquidadas  [====  ] |
+--------------------------------------+
| [Buscar]  [Todas v]  [Jefe: todos v] |
+--------------------------------------+
| Valentina                 Por pagar  |
| Saldo              $ 6,400           |
| Ganó 9,800 - Compensó 2,400          |
| Deuda 1,000 - Efectivo 0             |
+--------------------------------------+
| Camila                       Debe    |
| Saldo             -$ 4,150           |
| Ganó 0 - Efectivo por entregar 4,150 |
+--------------------------------------+
```

Escritorio:

```
+--------------------------------------------------------------------------------------------+
| Dinero del personal                              < Sem 48 - 23 nov a 29 nov >               |
| [Empleadas] [Choferes] [Equipos]                                                            |
+----------------+----------------+-------------------+---------------------------------------+
| Por pagar      | Por cobrar     | Deuda viva        | Cierre: 7 de 11 liquidadas            |
| $ 42,300       | $ 18,150       | $ 9,600           | [==========          ]                |
| 6 personas     | efectivo y     | 4 personas        | Provisional: $ 1,200 (no cuenta)      |
|                | deuda          |                   |                                       |
+----------------+----------------+-------------------+---------------------------------------+
| Persona    Serv Generado Ganancia Compensado SeLePaga Efectivo Deuda  Saldo  Estado          |
| Valentina    6   18,500    9,800     2,400     7,400        0 1,000  6,400  Por pagar       |
| Camila       0        0        0         0         0    4,150     0 -4,150  Debe            |
| ...                                                                                         |
| Total 11    41  212,000  104,300    22,000    82,300   13,150 9,600 59,550                  |
+--------------------------------------------------------------------------------------------+
```

Regla: Se le paga, menos Efectivo, menos Deuda, igual a Saldo, en cada fila y en
el total. Las tarjetas superiores son totales de esas columnas. "Por cobrar" es
efectivo por entregar más deuda de quien tiene saldo negativo.

Pestaña Equipos (jefes): una fila por jefe con los totales de su equipo; abre el
listado filtrado por ese jefe.

```
| Jefe       Modelos  Generado  Comisión casa  Se le paga  Por cobrar  Liquidadas |
| Andrés        5      98,000      39,200        41,000      6,150       3 de 5   |
```

### 3.2 Ficha de empleada (una sola)

Sustituye `dinero-ficha.tsx` y absorbe `/admin/liquidations/[id]`, que redirige
a la ficha en la sección Servicios. Detalle de la cuenta en la sección 4.

- Se quita: la segunda fila de KPI, las KPI que repiten efectivo y deuda,
  "Cómo entró el dinero" como lista mezclada, el botón de confirmar sin porcentaje.
- Se agrega: la cuenta lineal, el selector de semana, la confirmación con
  porcentaje a deuda (reutiliza `DeudaEnElCorte`), los servicios de la semana con
  la comparación oficina frente a empleada (`CutComparison`), los comprobantes.
- Se reordena: saldo y acción arriba; cuenta; movimientos; rendimiento al final.

Móvil:

```
+--------------------------------------+
| < Volver        Valentina            |
| < Sem 48 - 23 nov a 29 nov >         |
| Jefe: Andrés          [Sin liquidar] |
+--------------------------------------+
| SALDO                                |
| $ 6,400                              |
| A favor de ella: hay que pagarle.    |
| Abono a deuda [ 0 % v]               |
| [ Liquidar semana ]                  |
+--------------------------------------+
| [Cuenta] [Servicios] [Efectivo]      |
| [Deudas] [Rendimiento]               |
+--------------------------------------+
| (cuenta lineal, sección 4)           |
+--------------------------------------+
```

Escritorio: dos columnas. Izquierda (60 %) la cuenta lineal; derecha (40 %) el
saldo con la acción, "Pendiente después del corte" y la tendencia de ocho
semanas. Debajo, las demás secciones como pestañas.

```
+--------------------------------------------------+-------------------------------+
| Valentina - Jefe Andrés   < Sem 48 >             | SALDO           $ 6,400       |
|                                                  | A favor de ella               |
| CUENTA DE LA SEMANA                              | Abono a deuda [ 0 % v]        |
|  ...                                             | [Liquidar semana]             |
|  = Su ganancia                    9,800          +-------------------------------+
|  - Efectivo compensado            2,400          | PENDIENTE DESPUÉS DEL CORTE   |
|  - Abono a deuda                      0          | Efectivo por entregar     0   |
|  = Se le paga                     7,400          | Deuda viva            1,000   |
|                                                  | Provisional (no cuenta) 300   |
|                                                  +-------------------------------+
|                                                  | Ganancia, 8 semanas  [barras] |
+--------------------------------------------------+-------------------------------+
| [Servicios 6] [Efectivo] [Deudas] [Rendimiento]                                  |
+----------------------------------------------------------------------------------+
```

### 3.3 Ficha de chofer (nueva)

Fuente: `GET transport-operations/driver-settlements/report` (ya existe, admin y
auditor). Ubicación: pregunta P5.

```
+--------------------------------------+
| < Volver        Jorge (chofer)       |
| < Sem 48 - 23 nov a 29 nov >         |
+--------------------------------------+
| SE LE PAGA          $ 3,120  [Pagado]|
+--------------------------------------+
| CUENTA                               |
|  Viajes de ida       8          1,680|
|  Viajes de regreso   6          1,440|
|  = Se le paga                   3,120|
+--------------------------------------+
| VIAJES                               |
| lun 24  Ida      Zona Centro     210 |
| lun 24  Regreso  Juriquilla      240 |
+--------------------------------------+
```

`/admin/driver-settlements` pasa a ser la pestaña Choferes del listado 3.1, con
columnas Chofer, Ida, Regreso, Viajes, Se le paga y Estado, y enlace a la ficha.
El modo chofer de `LiquidationsClient` desaparece.

### 3.4 Ficha de jefe (equipo)

El jefe no cobra en el modelo actual (no hay comisión de jefe en `backend/src`),
así que su ficha es la de su equipo: las filas del listado filtradas por su
`jefeId` o `jefeSecundarioId`, con sus totales. Si se decide (pregunta P4), se le
suman los servicios aceptados y rechazados de la semana.

### 3.5 Centro de Mando, zona Dinero

- Se quita: "Efectivo por recaudar" del bloque Cierre semanal y el subtítulo con el
  nombre de la tabla.
- Se agrega: "A quién atender", las cinco personas con mayor saldo en contra o
  sin liquidar, con enlace a su ficha.
- Se reordena: una sola fila con las cifras canónicas (Generado, Por pagar, Por
  cobrar, Cierre x de y) que enlazan al listado.

```
+--------------------------------------------------------------+
| DINERO - Semana 48                       [Abrir el dinero]   |
| Generado     Por pagar     Por cobrar     Cierre             |
| $ 212,000    $ 42,300      $ 18,150       7 de 11            |
+--------------------------------------------------------------+
| A QUIÉN ATENDER                                              |
| Camila     Debe 4,150 en efectivo                  [Abrir]   |
| Sofía      Sin liquidar - se le paga 5,200         [Abrir]   |
+--------------------------------------------------------------+
```

"Facturado hoy" se queda (es operación del día). "Facturado en la semana" pasa a
llamarse igual que en el listado y sale de la misma fuente, o lleva una ayuda que
explique la diferencia (pregunta P3).

### 3.6 Expediente de la modelo

Se quitan la tabla de deudas y las cifras sueltas (`expediente-modelo.tsx:339-415`);
queda una tarjeta "Dinero de la semana" con Saldo y Estado y un enlace a la ficha.

### 3.7 Auditor

Las mismas pantallas con `soloLectura`: sin Liquidar, sin selector de porcentaje,
sin registrar ni deshacer. La pestaña Equipos va sin nombres de jefe ("Equipo 1",
"Equipo 2") porque el auditor no recibe nombres de jefes (pregunta P6). El menú
del auditor queda en Dinero (listado y fichas); `/auditor/cortes` redirige.

---

## 4. Ficha individual: la cuenta paso a paso

Componente genérico `CuentaLineal`: filas con signo, etiqueta, ayuda opcional e
importe; subtotales con `=` y borde dorado; una fila solo aparece si su importe no
es cero (los subtotales siempre). En móvil la ayuda va debajo de la etiqueta.

```
CUENTA DE LA SEMANA - Valentina - 23 nov a 29 nov

A. LO QUE GENERÓ
   Servicios (6, base por hora)                     15,000
 + Promociones (1)                                     300
 + Extras cobrados                                   2,500
 + Transporte cobrado al cliente                       700
 = Generado                                         18,500
   Cómo se cobró: efectivo 6,000 - transferencia 9,500 - tarjeta 3,000

B. SU GANANCIA
   Su parte de los servicios (60 % de 15,000)        9,000
 + Extras                                            2,500
 - Comisión de tarjeta sobre extras (15 %)            -225
 + Reembolso de Uber                                   150
 - Multas (1)                                         -500
 = Su ganancia                                      10,925
   Si las multas superan lo generado: "Multa no cubierta" (ver P2)

C. EL CORTE
   Su ganancia                                      10,925
 - Efectivo compensado                              -2,400
     de 2,400 de efectivo exigible que tenía
 - Abono a deuda (20 %)                             -1,705
 = Se le paga                                        6,820

D. LO QUE QUEDA PENDIENTE
   Efectivo por entregar                                 0
   Deuda viva tras el abono                          1,000
   Efectivo provisional (no cuenta hasta confirmar)    300

E. SALDO
   Se le paga                                        6,820
 - Efectivo por entregar                                 0
 - Deuda viva                                       -1,000
 = Saldo                                             5,820
   A favor de ella.

   Para la casa: comisión 6,120 - transporte neto 120
```

Reglas de la cuenta:

- En semana sin liquidar, C usa el porcentaje que elige el admin en ese momento
  (simulación); al liquidar se congela con lo guardado en la liquidación semanal.
- Cada subtotal se calcula en el backend; el frontend no suma importes (regla
  Heavy DB y `common/money.ts`). `CuentaLineal` recibe filas ya calculadas y un
  test comprueba que cada `=` coincide con la suma de sus filas en centavos.
- Las secciones Servicios, Efectivo y Deudas son el detalle de B, C y D: cada fila
  de la cuenta enlaza a su sección.
- Las cifras del ejemplo son ilustrativas; los bocetos de 3.1 y 3.2 usan otras.

---

## 5. Datos que faltan en el backend

| # | Qué | Dónde | Por qué |
|---|---|---|---|
| D1 | `balance.total` de la ficha igual que el listado: neto menos deuda menos efectivo por entregar | `backend/src/liquidations/employee-money.service.ts:415-420` | Hoy la ficha y el listado dan saldos distintos |
| D2 | Exponer `employeeServiceShare`, `servicesBase` (ventas menos promociones) y `uncoveredFines` en `CutResult` | `liquidation-calculator.ts:22-51,240-284` | Para escribir B sin restas en el cliente; aditivo |
| D3 | `cashProvisional` por persona en el listado y en `balance` de la ficha | `employee-money.service.ts:97-117,127-259`, con `resumirEfectivoPendiente` | Lo provisional hoy solo sale dentro de `PanelEfectivo` |
| D4 | `jefes: {id, nombre}[]` en cada fila del listado (auditor: `nombre` null) | `employee-money.service.ts:217-256`, `liquidations/alcance.ts` | Pestaña Equipos y filtro por jefe |
| D5 | Bloque `cuenta` ya armado en la ficha (secciones A a E con importes) | `employee-money.service.ts#detail` | Una sola fuente de la cuenta para ficha, auditor y, más adelante, portal |
| D6 | `porcentajeADeuda` enviado desde la ficha | ya lo acepta `confirmWeeklySettlement`; falta en `app/admin/dinero/actions.ts:137-150` | Confirmar con abono desde la ficha |
| D7 | Corte de choferes agregado por chofer (hoy el cliente agrupa trayectos) | `backend/src/transport-operations/settlements.service.ts` | Pestaña Choferes con totales y tendencia |

Sin migraciones: todo se deriva de tablas existentes. D1 cambia una cifra visible
y debe anotarse en `docs/PLAN-REESCRITURA.md`.

---

## 6. Plan por pasos

Cada paso se puede implementar, probar y desplegar por separado.

**Paso 1. Saldo único (D1).**
`employee-money.service.ts`: `balance.total` resta `remainingCashDebt`, y
`balance` añade `remainingCashDebt`. Test nuevo en `employee-money.service.spec.ts`:
para la misma persona, `detail().balance.total` igual a `overview()[0].balance`.
Frontend: `components/erp/dinero/types.ts`.
Verificación: `corepack pnpm --filter backend exec jest employee-money` en verde.

**Paso 2. Cifras de la cuenta (D2, D3, D5).**
`liquidation-calculator.ts` añade los tres campos; `employee-money.service.ts`
añade `cashProvisional` y el bloque `cuenta`. Actualizar
`components/liquidations/types.ts` y `components/erp/dinero/types.ts`.
Consumidores de `CutResult` a revisar: `liquidations/conciliacion.service.ts`,
`employees/employees.service.ts:1098-1110`.
Verificación: `corepack pnpm --filter backend exec jest liquidation-calculator`,
`... jest employee-money`, `... jest conciliacion`, y
`corepack pnpm --filter catalogo-cs exec tsc --noEmit` sin errores.

**Paso 3. Componentes genéricos.**
`components/erp/cuenta-lineal.tsx` (con spec de cuadre),
`components/erp/selector-de-semana.tsx` (enlaces con `?start&end`, usa
`shiftOperationalWeek` de `lib/week-range.ts`) y `components/erp/lista-de-personas.tsx`
(tarjetas por debajo de `md`, `ErpTable` desde `md`, pie de totales).
Verificación: `corepack pnpm --filter catalogo-cs exec jest cuenta-lineal`; tsc.

**Paso 4. Ficha de empleada.**
Reescribir `components/erp/dinero-ficha.tsx` con `CuentaLineal`, el selector y las
secciones; mover `CutComparison` y `ComprobantesTransferencia` a la sección
Servicios; confirmar con `DeudaEnElCorte` y `porcentajeADeuda` (D6) en
`app/admin/dinero/actions.ts#marcarComoPagada`. Las páginas
`app/admin/dinero/[employeeId]/page.tsx` y `app/auditor/dinero/[employeeId]/page.tsx`
cargan además el reporte del corte y, solo admin, los comprobantes.
Verificación: `corepack pnpm --filter catalogo-cs exec jest dinero-ficha` y
`... jest modo-lectura` adaptados, con casos nuevos "la cuenta cuadra" y
"confirmar envía el porcentaje"; tsc.

**Paso 5. Redirecciones del corte individual.**
`app/admin/liquidations/[id]/page.tsx` y `app/auditor/cortes/[id]/page.tsx`
redirigen a la ficha con `seccion=servicios`; `lib/rutas-de-dinero.ts#corte`
apunta a la ficha; `expediente-modelo.tsx:179` también. `liquidacion-empleada.tsx`
queda sin uso y se borra.
Verificación: `corepack pnpm --filter catalogo-cs exec jest period` (reescribir sus
casos del detalle); tsc.

**Paso 6. Listado único (D4).**
Backend D4 con test en `liquidations.alcance-auditor.spec.ts`. Frontend:
`dinero-listado.tsx` con selector, columnas en orden de fórmula,
`ListaDePersonas`, filtro por jefe y pestaña Equipos. `app/admin/liquidations/page.tsx`
y `app/auditor/cortes/page.tsx` redirigen a Dinero; el menú
(`AdminLayoutClient.tsx:74,92`) deja una sola entrada "Dinero" en Uso diario.
`corte-semanal.tsx` se retira y su spec ("la tarjeta de deuda usa la deuda
pendiente") pasa al listado.
Verificación: `corepack pnpm --filter backend exec jest employee-money` y
`... jest liquidations.alcance-auditor`; en frontend `jest dinero-listado`; tsc.

**Paso 7. Choferes (D7).**
Pestaña Choferes con selector; ficha de chofer sobre `getDriverReport`;
`app/admin/driver-settlements/page.tsx` solo admin y con `optionalSource`, o
redirección a la pestaña. `payDriverSettlement` (`app/admin/transport/actions.ts:162`)
revalida también la ruta nueva. Se borra el modo chofer de
`liquidations-client.tsx` y, si ya nadie lo importa, el componente con su spec y
`DebtManager`.
Verificación: `corepack pnpm --filter catalogo-cs exec jest modo-lectura`
(`DriverSettlementPanel`); tsc; en navegador, un jefe ya no ve pantalla de error.

**Paso 8. Centro de Mando.**
`semana-en-curso.tsx`: fuera "Efectivo por recaudar" y el subtítulo de tabla.
Bloque "A quién atender" desde `getMoneyOverview`. `centro-de-mando.tsx` con las
cifras canónicas.
Verificación: `corepack pnpm --filter catalogo-cs exec jest conciliacion-dinero`;
tsc; revisión a 390 px.

**Paso 9. Cierre.**
`corepack pnpm --filter backend exec prettier --write <archivos tocados>`, luego
`corepack pnpm run lint:backend`, `corepack pnpm run lint:frontend`,
`corepack pnpm test`, `corepack pnpm build`, y actualizar `docs/PLAN-REESCRITURA.md`.

### Riesgos

- D1 cambia el saldo visible de la ficha: quien ya lo usaba verá otra cifra.
  Anotarlo en el plan y en la nota del despliegue.
- Retirar `/admin/liquidations` rompe marcadores y enlaces: mantener redirecciones,
  como ya se hizo con `/admin/cartera`.
- `LiquidationsClient` tiene specs de carrera de peticiones
  (`liquidations-client.spec.tsx:48-66`); la ficha nueva se resuelve en servidor
  por URL y no tiene ese problema, pero hay que confirmar que nadie más lo importa
  antes de borrarlo.
- El auditor recibe registros recortados (`recortarReporteParaAuditor`): la
  sección Servicios debe funcionar con `{id, nombre}`.
- Para un corte confirmado, el listado usa el `remainingCashDebt` guardado
  (`employee-money.service.ts:213-215`), que no baja si después la empleada entrega
  efectivo en mano. Verificarlo con un e2e antes del paso 6 y, si se confirma,
  usar el efectivo vivo.
- Las tarjetas móviles deben ofrecer las mismas acciones que la fila de la tabla.

---

## 7. Preguntas de producto

- **P1. ¿Se fusionan "Hoja de corte" y "Dinero del personal" en una sola pantalla?**
  Recomendación: sí. Son la misma población y la misma semana; hoy se diferencian
  en columnas que no cuadran entre sí.
- **P2. Multas mayores que lo generado.** Hoy el exceso se pierde
  (`liquidation-calculator.ts:255`). Recomendación: mostrarlo como "Multa no
  cubierta" y, si el negocio lo quiere cobrar, crear una deuda al liquidar.
- **P3. "Facturado" frente a "Generado".** ¿El tablero debe usar la cifra de los
  registros de liquidación (la del corte) o la de servicios? Recomendación: la del
  corte, para que el tablero y el listado digan lo mismo.
- **P4. ¿Qué debe ver el admin de un jefe?** Recomendación: la ficha del equipo
  (3.4) más aceptados y rechazados de la semana; sin dinero propio mientras el jefe
  no cobre comisión.
- **P5. Ficha de chofer:** ¿ruta propia o sección dentro de `/admin/drivers/[id]`?
  Recomendación: sección dentro del perfil, para no crear otra ficha.
- **P6. Auditor y equipos:** ¿puede ver la pestaña Equipos con nombres de jefe?
  Recomendación: anónimos ("Equipo 1"), coherente con la decisión vigente de no
  enviarle nombres de jefes.
- **P7. Promoción:** la parte de la promoción que no va a la empleada
  ((100 - %) de 300) no se asigna a nadie en el cálculo. ¿Es de la casa?
  Recomendación: confirmarlo y que la cuenta la muestre como "Promoción, parte de
  la casa".
- **P8. Exportar:** ¿hace falta exportar la cuenta de una persona (PDF o imagen)
  para enviársela? Recomendación: dejarlo para después del paso 6.
