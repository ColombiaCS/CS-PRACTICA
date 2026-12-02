import Link from "next/link";

/**
 * 404 propio del panel: el global manda al catalogo publico, que desde dentro
 * del panel es un salto fuera de contexto. Aqui se vuelve al tablero.
 */
export default function AdminNotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-5 px-6 py-20 text-center">
      <span className="text-[10px] font-semibold uppercase tracking-[0.35em] text-[#C5A55A]/60">
        Error 404
      </span>
      <h1 className="font-heading text-3xl font-semibold tracking-wide text-white">
        Esta página no existe
      </h1>
      <p className="max-w-md text-sm font-light leading-relaxed text-zinc-500">
        El enlace no lleva a ninguna sección del panel o el registro ya no está
        disponible.
      </p>
      <Link
        href="/admin/dashboard"
        className="border border-[#C5A55A] px-6 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black"
      >
        Volver al tablero
      </Link>
    </div>
  );
}
