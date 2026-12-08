"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, Eye, Flag, LogOut, MessageSquareWarning, Star, UserRound } from "lucide-react";
import { logoutAction } from "@/lib/actions/auth";
import SessionKeeper from "@/components/auth/session-keeper";
import ComprobarVersion from "@/components/ui/ComprobarVersion";
import { broadcastLogout } from "@/lib/client-session";
import PanelDeAyuda from "@/components/ayuda/PanelDeAyuda";

/*
 * Marco del area de solo lectura del auditor. Mismo esqueleto que el del jefe
 * (barra lateral en escritorio, cabecera y barra inferior en movil) pero con
 * destinos de lectura (dinero, reportes, quejas y calificaciones) y su cuenta.
 * Aqui no hay nada que operar, asi que no hay accesos a servicios, chats ni mapa.
 */
const links = [
  { href: "/auditor/dinero", label: "Dinero", corto: "Dinero", icon: Banknote },
  { href: "/auditor/reportes", label: "Reportes", corto: "Reportes", icon: Flag },
  { href: "/auditor/quejas", label: "Quejas", corto: "Quejas", icon: MessageSquareWarning },
  { href: "/auditor/calificaciones", label: "Calificaciones", corto: "Puntajes", icon: Star },
  { href: "/auditor/cuenta", label: "Cuenta", corto: "Cuenta", icon: UserRound },
];

function esActivo(href: string, pathname: string | null): boolean {
  return pathname === href || Boolean(pathname?.startsWith(`${href}/`));
}

export default function AuditorLayoutClient({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  async function signOut() {
    await logoutAction();
    broadcastLogout();
    // Navegacion completa: con router.replace el panel quedaba a veces en
    // pantalla con la sesion ya cerrada (QA).
    window.location.replace("/ingresar");
  }

  return (
    <div className="min-h-dvh bg-black font-body text-white lg:flex">
      <SessionKeeper />
      <ComprobarVersion />
      <aside className="hidden w-64 shrink-0 border-r border-zinc-800 bg-[#050505] pt-[env(safe-area-inset-top)] lg:flex lg:flex-col">
        <div className="border-b border-zinc-800 p-7">
          <Image src="/logo-horizontal.webp" alt="Colombia Sexys" width={190} height={70} className="h-auto w-full" />
          <div className="mt-5 flex items-center justify-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#C5A55A]">
            <Eye size={14} /> Auditoría
          </div>
        </div>
        <nav aria-label="Auditoría" className="flex-1 space-y-2 p-4">
          {links.map(({ href, label, icon: Icon }) => {
            const active = esActivo(href, pathname);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 px-4 py-4 text-xs font-semibold uppercase tracking-[0.12em] transition-colors ${active ? "bg-[#C5A55A] text-black" : "text-zinc-400 hover:bg-zinc-900 hover:text-white"}`}
              >
                <Icon size={17} /> {label}
              </Link>
            );
          })}
        </nav>
        <PanelDeAyuda
          conRotulo
          className="mx-4 flex items-center justify-center border border-zinc-800 px-4 py-3 text-zinc-400 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
        />
        <button onClick={signOut} className="m-4 flex items-center justify-center gap-2 border border-[#C5A55A]/50 px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black">
          <LogOut size={15} /> Cerrar sesión
        </button>
      </aside>

      <div className="min-w-0 flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0">
        <header className="flex items-center justify-between border-b border-zinc-800 bg-[#050505] px-4 pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] lg:hidden">
          <Image src="/logo-horizontal.webp" alt="Colombia Sexys" width={140} height={52} className="h-7 w-auto" />
          <div className="flex items-center gap-2">
            <PanelDeAyuda />
            <button onClick={signOut} aria-label="Cerrar sesión" className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]">
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-10">{children}</main>
      </div>

      <nav aria-label="Auditoría" className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 gap-0.5 border-t border-zinc-800 bg-[#050505]/95 px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        {links.map(({ href, corto, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={esActivo(href, pathname) ? "page" : undefined}
            className={`flex h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[10px] font-semibold ${esActivo(href, pathname) ? "bg-[#C5A55A]/10 text-[#C5A55A]" : "text-zinc-500"}`}
          >
            <Icon size={19} />
            <span className="max-w-full truncate">{corto}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
