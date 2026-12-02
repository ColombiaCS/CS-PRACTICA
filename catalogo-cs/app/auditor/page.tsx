import { redirect } from "next/navigation";

/** El inicio del auditor es la hoja de corte semanal. */
export default function AuditorPage() {
  redirect("/auditor/cortes");
}
