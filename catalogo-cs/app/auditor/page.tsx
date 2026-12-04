import { redirect } from "next/navigation";

/** El inicio del auditor es el dinero del personal, que absorbio la hoja de corte. */
export default function AuditorPage() {
  redirect("/auditor/dinero");
}
