import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AuthShell from "@/components/cliente/AuthShell";
import RegistroForm from "@/components/cliente/RegistroForm";
import { getCurrentUser } from "@/lib/auth";
import { destinoSeguroDelCliente } from "@/lib/destino-cliente";
import { codigoDeInvitacion } from "@/lib/referidos";
import { inicioParaRol } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Crear cuenta | Colombia Sexys",
  robots: { index: false },
};

export default async function RegistroPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string; ref?: string }>;
}) {
  const parametros = await searchParams;
  const destino = destinoSeguroDelCliente(parametros.siguiente);
  const codigoReferido = codigoDeInvitacion(parametros.ref);
  // Un enlace con `ref` que no es un codigo valido se ignoraba sin decir nada:
  // quien lo uso creia estar vinculado a quien lo invito.
  const codigoInvalido = Boolean(parametros.ref?.trim()) && !codigoReferido;
  const usuario = await getCurrentUser();
  if (usuario) {
    redirect(
      (usuario.rol === "cliente" ? destino : null) ?? inicioParaRol(usuario.rol),
    );
  }

  return (
    <AuthShell etiqueta="Acceso exclusivo" titulo="Crear cuenta">
      <RegistroForm
        siguiente={destino}
        codigoReferido={codigoReferido}
        codigoInvalido={codigoInvalido}
      />
    </AuthShell>
  );
}
