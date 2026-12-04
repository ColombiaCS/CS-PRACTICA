import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import TeamOperations from "@/components/jefe/TeamOperations";
import { aligerarServicios } from "@/lib/aligerar-servicios";
import { optionalSource } from "@/lib/optional-source";
import type {
  CashObligationSummary,
  GroupServiceRequest,
  Service,
} from "@/lib/types";
import {
  getGroupChatRequests,
  getGroupServiceRequests,
  getJefeCashObligations,
  getJefeEmployees,
  getJefeServices,
} from "@/lib/actions/jefe-panel";

export type JefeOperationsSection =
  | "activos"
  | "equipo"
  | "efectivo"
  | "historial"
  | "grupos";

/** Lo que ve una seccion que no muestra el efectivo; el refresco lo completa. */
const CAJA_SIN_CARGAR: CashObligationSummary = {
  obligations: [],
  employees: [],
  total: 0,
  provisionalTotal: 0,
};

export default async function JefeOperationsSectionPage({
  section,
}: {
  section: JefeOperationsSection;
}) {
  /*
   * Cada seccion pide solo lo que pinta. `TeamOperations` guarda todo en estado
   * y lo refresca en segundo plano, pero lo que va como prop viaja dentro del
   * HTML: /jefe/caja y /jefe/equipo cargaban igual los 200 servicios (mas de
   * 300 KB) para mostrar un panel de efectivo y una lista de empleadas.
   */
  const necesita = {
    servicios: section === "activos" || section === "historial",
    efectivo: section === "efectivo",
    grupos: section === "grupos" || section === "activos",
    pedidosDelChat: section === "grupos",
  };
  const [employees, services, cashSummary, groupRequests, groupChatRequests] =
    await Promise.all([
      getJefeEmployees(),
      necesita.servicios
        ? getJefeServices().then(aligerarServicios)
        : Promise.resolve([] as Service[]),
      necesita.efectivo
        ? getJefeCashObligations()
        : Promise.resolve(CAJA_SIN_CARGAR),
      necesita.grupos
        ? getGroupServiceRequests()
        : Promise.resolve([] as GroupServiceRequest[]),
      // Sin esta fuente el organizador sigue sirviendo; solo faltan los pedidos del chat.
      necesita.pedidosDelChat
        ? optionalSource(getGroupChatRequests(), [], "operaciones del jefe")
        : Promise.resolve([]),
    ]);

  return (
    <>
      <Link
        href="/jefe"
        className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-800 px-3.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400 hover:border-[#C5A55A] hover:text-[#C5A55A]"
      >
        <ArrowLeft size={14} /> Volver a Hoy
      </Link>
      <TeamOperations
        initialEmployees={employees}
        initialServices={services}
        initialCashSummary={cashSummary}
        initialGroupRequests={groupRequests}
        initialGroupChatRequests={groupChatRequests}
        fixedTab={section}
      />
    </>
  );
}
