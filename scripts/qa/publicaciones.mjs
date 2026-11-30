#!/usr/bin/env node
/**
 * Crea publicaciones de prueba para ver el feed del cliente.
 *
 * Genera imagenes de ejemplo (degradados negro y dorado, sin personas) y las
 * sube por la API real como administrador: crea el borrador de cada publicacion
 * a nombre de una modelo demo, le agrega las fotos y la publica. Cada corrida
 * añade publicaciones nuevas; para quitarlas, archivalas desde el panel.
 *
 *   node scripts/qa/publicaciones.mjs
 *
 * Requiere el entorno local con datos de demostracion (`pnpm local:up` y
 * `pnpm local:demo`).
 */
import { deflateSync, crc32 } from 'node:zlib';

const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const CLAVE = process.env.CLAVE_DEMO ?? 'Demo-Local-2026!';
const id = (n) => `deadbeef-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ---------------------------------------------------------------- imagen PNG
function chunk(tipo, datos) {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const suma = Buffer.alloc(4);
  suma.writeUInt32BE(crc32(cuerpo) >>> 0);
  return Buffer.concat([largo, cuerpo, suma]);
}

/** Degradado diagonal entre dos colores con un resplandor suave. */
function imagen(ancho, alto, [r1, g1, b1], [r2, g2, b2], brillo = [0.7, 0.3]) {
  const filas = Buffer.alloc((ancho * 3 + 1) * alto);
  const cx = ancho * brillo[0];
  const cy = alto * brillo[1];
  const radio = Math.hypot(ancho, alto) * 0.45;
  for (let y = 0; y < alto; y += 1) {
    const base = y * (ancho * 3 + 1);
    filas[base] = 0;
    for (let x = 0; x < ancho; x += 1) {
      const t = (x / ancho + y / alto) / 2;
      const d = Math.min(1, Math.hypot(x - cx, y - cy) / radio);
      const luz = (1 - d) ** 2 * 0.55;
      const mezcla = (a, b) => Math.min(255, Math.round(a + (b - a) * t + 255 * luz * 0.25));
      const o = base + 1 + x * 3;
      filas[o] = mezcla(r1, r2);
      filas[o + 1] = mezcla(g1, g2);
      filas[o + 2] = mezcla(b1, b2);
    }
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera[8] = 8; // profundidad
  cabecera[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', cabecera),
    chunk('IDAT', deflateSync(filas, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PALETAS = [
  [[8, 8, 8], [197, 165, 90]],
  [[20, 14, 6], [139, 118, 53]],
  [[5, 5, 5], [232, 213, 163]],
  [[30, 24, 12], [60, 60, 60]],
  [[10, 10, 10], [212, 175, 55]],
  [[0, 0, 0], [110, 90, 40]],
];

// ---------------------------------------------------------------- publicaciones
const PUBLICACIONES = [
  { modelo: 20, fotos: 3, texto: 'Una tarde tranquila y con ganas de consentir a alguien especial.' },
  { modelo: 21, fotos: 1, texto: 'Nuevo look para esta semana. ¿Qué opinan?' },
  { modelo: 22, fotos: 2, texto: 'Domingo de descanso, café y buena música.' },
  { modelo: 20, fotos: 1, texto: 'Gracias por tantos mensajes bonitos. Esta semana tengo espacios disponibles.' },
  { modelo: 21, fotos: 4, texto: 'Un recuerdo de la última sesión de fotos.' },
  { modelo: 22, fotos: 1, texto: 'Hoy me siento especialmente coqueta.' },
];

// ---------------------------------------------------------------- sesion
const cookies = new Map();
async function pedir(metodo, ruta, cuerpo, formulario) {
  const cabeceras = {};
  if (!formulario) cabeceras['content-type'] = 'application/json';
  if (cookies.size) cabeceras.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const csrf = cookies.get('csrf_token');
  if (csrf && metodo !== 'GET') cabeceras['x-csrf-token'] = csrf;
  const res = await fetch(API + ruta, {
    method: metodo,
    headers: cabeceras,
    body: formulario ?? (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)),
  });
  for (const linea of res.headers.getSetCookie?.() ?? []) {
    const [par] = linea.split(';');
    const i = par.indexOf('=');
    cookies.set(par.slice(0, i), par.slice(i + 1));
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  await new Promise((r) => setTimeout(r, 400)); // el limite por minuto es bajo
  return { status: res.status, json };
}

const login = await pedir('POST', '/auth/login', {
  email: 'demo.admin@ejemplo.local',
  password: CLAVE,
});
if (login.status !== 200) throw new Error(`login: ${login.status}`);

let n = 0;
let creadas = 0;
for (const p of PUBLICACIONES) {
  const borrador = await pedir('POST', '/staff/posts', { employeeId: id(p.modelo), caption: p.texto });
  if (borrador.status !== 201) {
    console.log(`  FALLA al crear (${borrador.status}) ${JSON.stringify(borrador.json)}`);
    continue;
  }
  const postId = borrador.json.id;
  let subidas = 0;
  for (let i = 0; i < p.fotos; i += 1) {
    const [a, b] = PALETAS[n % PALETAS.length];
    n += 1;
    const png = imagen(720, 900, a, b, [0.25 + ((n * 0.17) % 0.5), 0.25 + ((n * 0.23) % 0.4)]);
    const f = new FormData();
    f.append('file', new Blob([png], { type: 'image/png' }), `foto-${n}.png`);
    f.append('width', '720');
    f.append('height', '900');
    const m = await pedir('POST', `/staff/posts/${postId}/media`, undefined, f);
    if (m.status === 201) subidas += 1;
    else console.log(`  FALLA al subir foto (${m.status}) ${JSON.stringify(m.json)}`);
  }
  const pub = await pedir('POST', `/staff/posts/${postId}/publish`);
  const ok = pub.status === 200;
  if (ok) creadas += 1;
  console.log(`  ${ok ? 'ok  ' : 'FALLA'} modelo ${p.modelo}: ${subidas} foto(s), ${ok ? 'publicada' : `publicar ${pub.status} ${JSON.stringify(pub.json)}`}`);
}
console.log(`\n${creadas} de ${PUBLICACIONES.length} publicaciones creadas. Míralas en http://localhost:3000/feed`);
process.exit(creadas === PUBLICACIONES.length ? 0 : 1);
