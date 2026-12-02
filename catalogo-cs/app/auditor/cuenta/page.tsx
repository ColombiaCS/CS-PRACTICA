import { redirect } from "next/navigation";

import SeccionSeguridad from "@/components/cuenta/SeccionSeguridad";
import { ErpPageHeader } from "@/components/erp/primitives";
import { getCurrentUser } from "@/lib/auth";

export const metadata = {
  title: "Cuenta -- Auditoría",
};

/**
 * La unica escritura del auditor: cambiar su propia contraseña. Los avisos y la
 * jornada no aparecen porque el perfil no los usa y el backend los cierra.
 */
export default async function CuentaAuditorPage() {
  const usuario = await getCurrentUser();
  if (!usuario) redirect("/ingresar");

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader title="Cuenta" description={usuario.email} />
      <SeccionSeguridad email={usuario.email} />
    </div>
  );
}
