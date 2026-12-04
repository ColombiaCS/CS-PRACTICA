import type { Metadata } from "next";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import AdminLayoutClient from "@/components/admin/AdminLayoutClient";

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
      <AdminLayoutClient>{children}</AdminLayoutClient>
      <ToasterDelPanel />
    </>
  );
}

