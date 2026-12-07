import type { EmployeeReport } from './entities/employee-report.entity';
import type { EmployeeReportHistory } from './entities/employee-report-history.entity';

/**
 * Los reportes cargan a cliente, chofer, empleada y servicio completos (con
 * telefono, email, ubicacion, importes) y a quien los gestiona. Para el
 * auditor solo queda lo que la pantalla pinta: el nombre de la persona y los
 * datos del servicio que sirven para juzgar el caso. Ni emails ni telefonos de
 * nadie, ni la cuenta del admin responsable; el historial conserva la nota y el
 * rol de quien actuo.
 */
export function recortarReporteParaAuditor(
  report: EmployeeReport,
): EmployeeReport {
  const {
    employee,
    client,
    driver,
    assignedAdmin,
    service,
    history,
    boss,
    ...resto
  } = report;
  void boss;
  void assignedAdmin;
  return {
    ...resto,
    employee: employee
      ? { id: employee.id, nombreArtistico: employee.nombreArtistico }
      : employee,
    client: client ? { id: client.id, nombre: client.nombre } : client,
    driver: driver ? { id: driver.id, nombre: driver.nombre } : driver,
    assignedAdmin: null,
    service: service
      ? {
          id: service.id,
          estado: service.estado,
          calificacion: service.calificacion,
          prorrogasUsadas: service.prorrogasUsadas,
          prorrogases: service.prorrogases,
        }
      : service,
    history: history?.map(recortarEventoParaAuditor),
  } as unknown as EmployeeReport;
}

export function recortarEventoParaAuditor(
  evento: EmployeeReportHistory,
): EmployeeReportHistory {
  const { actor, ...resto } = evento;
  return {
    ...resto,
    actor: actor ? { rol: actor.rol } : null,
  } as unknown as EmployeeReportHistory;
}
