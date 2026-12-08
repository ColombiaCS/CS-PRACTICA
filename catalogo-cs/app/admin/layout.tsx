import type { Metadata } from "next";
import AvisoDeNotificaciones from "@/components/pwa/AvisoDeNotificaciones";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import AdminLayoutClient from "@/components/admin/AdminLayoutClient";
import AvisosDeDuplicados from "@/components/erp/duplicados/avisos-de-duplicados";
import BloqueDeDuplicados from "@/components/erp/duplicados/bloque-de-duplicados";

export const metadata: Metadata = {
  title: "Panel de Administración -- Colombia Sexys",
  description: "Panel de gestión de modelos para Colombia Sexys.",
  robots: "noindex, nofollow",
  manifest: "/manifest-admin.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Admin CS",
    statusBarStyle: "black-translucent",
  },
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <AdminLayoutClient>
        <AvisoDeNotificaciones className="max-w-none px-0" />
        <BloqueDeDuplicados base="/admin" />
        <AvisosDeDuplicados base="/admin" />
        {children}
      </AdminLayoutClient>
      <ToasterDelPanel />
    </>
  );
}

