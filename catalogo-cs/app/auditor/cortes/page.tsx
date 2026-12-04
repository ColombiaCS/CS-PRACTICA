import { redirect } from "next/navigation";

/** La hoja de corte del auditor es ahora su listado de dinero. */
export default function CortesAuditorPage() {
  redirect("/auditor/dinero");
}
