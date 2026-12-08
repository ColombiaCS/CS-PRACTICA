import type { EstadoDeAcceso } from "@/lib/acceso-cliente";
import type { CancellationReason } from "@/lib/cancellation-reasons";

export type AuthUser = {
  id: string;
  email: string;
  rol: "jefe" | "empleada" | "chofer" | "admin" | "cliente" | "auditor";
  nombre?: string | null;
  apellido?: string | null;
  /**
   * Entro con una contraseña temporal (la restablecio un admin o su jefe) y
   * tiene que poner la suya antes de usar la aplicacion. Solo el personal.
   */
  debeCambiarPassword?: boolean;
  /**
   * Solo clientes: estado de su acceso exclusivo. `null` es un cliente sin
   * ficha; ausente, un backend anterior o un rol del personal.
   */
  accesoCliente?: EstadoDeAcceso | null;
};

export type LoginResponse = {
  user: AuthUser;
};

export type ApiUser = AuthUser & {
  activo?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
  /** Sigue dentro de su jornada de hoy. Distinto de estar disponible ahora. */
  enJornada?: boolean;
  jornadaActualizadaAt?: string | null;
  /** Por qué cerró, si lo dijo o si se lo preguntaron. */
  jornadaMotivo?: string | null;
  /** Cuando se dio de baja la cuenta; con fecha, `activo` es falso y se puede reactivar. */
  dadoDeBajaAt?: string | null;
  dadoDeBajaMotivo?: string | null;
};

export type EmployeePhoto = {
  id: string;
  empleadaId: string;
  url: string;
  orden: number;
  createdAt?: string;
};

export type EmployeePrivatePhoto = {
  id: string;
  empleadaId: string;
  url: string;
  orden: number;
  createdAt?: string;
};

export type WeeklyPhotoSubmission = {
  id: string;
  empleadaId: string;
  url: string;
  estado: "pendiente" | "aprobada_publica" | "aprobada_privada" | "rechazada";
  semanaInicio: string | null;
  revisadoPorUserId?: string | null;
  revisadoAt?: string | null;
  createdAt: string;
};

export type Employee = {
  id: string;
  usuarioId: string;
  jefeId?: string | null;
  jefeSecundarioId?: string | null;
  nombreReal: string;
  nombreArtistico: string;
  slugCatalogo: string;
  fotoPerfilUrl: string | null;
  descripcion: string | null;
  precioBaseHora: string;
  disponible: boolean;
  catalogoActivo: boolean;
  availabilityStatus?: "disponible" | "ocupada" | "inactiva";
  estimatedAvailableAt?: string | null;
  canScheduleNext?: boolean;
  totalServiciosValorados: number;
  promedioCalificacion: number | null;
  clientRatingAverage?: number | null;
  clientRatingCount?: number;
  ubicacionLat: string | null;
  ubicacionLng: string | null;
  ultimaUbicacionAt?: string | null;
  /** Solo en la ficha individual: la ubicacion que comparte por Telegram. */
  ubicacionTelegram?: UbicacionTelegram | null;
  createdAt?: string;
  empleadaFotos?: EmployeePhoto[];
  fotosExclusivas?: EmployeePrivatePhoto[];
  pendingWeeklyPhotosCount?: number;
  weeklyContentStatus?: "al_dia" | "atrasado" | "pendiente_revision";
  usuario?: ApiUser;
};

export type Driver = {
  id: string;
  usuarioId: string;
  nombre: string;
  telefono: string;
  disponible: boolean;
  ubicacionLat: string | null;
  ubicacionLng: string | null;
  ultimaUbicacionAt?: string | null;
  /** Calculado por el backend: sin posicion o con mas de 15 minutos. */
  ubicacionVieja?: boolean;
  createdAt?: string;
  usuario?: ApiUser;
};

export type Client = {
  id: string;
  nombre: string | null;
  telefono?: string | null;
  createdAt?: string;
  primerContactoAt?: string;
};

export type ServiceStatus =
  "pendiente" | "agendado" | "en_curso" | "finalizado" | "cancelado";

export type ServiceOperationState =
  | "preparacion"
  | "preparado"
  | "asignado"
  | "esperando_aceptacion_empleada"
  | "aceptado"
  | "esperando_transporte_ida"
  | "transporte_ida_asignado"
  | "empleada_en_camino"
  | "empleada_llego"
  | "en_curso"
  | "preparando_regreso"
  | "transporte_regreso_asignado"
  | "empleada_de_regreso"
  | "finalizado"
  | "rechazado"
  | "cancelado"
  | "expirado";

export type Service = {
  id: string;
  serviceType?: "individual" | "grupal";
  empleadaId: string;
  clienteId: string | null;
  /** Nombre capturado por el jefe cuando el cliente no tiene cuenta. */
  clienteNombreLibre?: string | null;
  jefeId: string;
  metodoPago: "efectivo" | "tarjeta" | "transferencia" | "mixto";
  /**
   * La reserva se cerró por transferencia y el cliente todavía no ha mandado
   * el comprobante. El servicio existe y se puede autorizar: el cobro es una
   * condición para despacharlo, no para que exista.
   */
  comprobantePendiente?: boolean;
  duracionPactadaHoras: string;
  duracionFinalHoras: string | null;
  ubicacionClienteLat: string | null;
  ubicacionClienteLng: string | null;
  precioBaseHoraPactado: string;
  totalBase: string;
  totalExtras: string;
  totalFinal: string;
  totalPaid?: number;
  pendingBalance?: number;
  /** Lo pagado de mas: el trigger lo calcula junto al saldo. */
  saldoAFavor?: number;
  transportFeeSnapshot?: number;
  manualTransportAdjustment?: number;
  pendingDurationHours?: number | null;
  totalTransporte?: string;
  customerTransportCharge?: number | null;
  /** Porcentaje de la base que no se cobra al cliente. */
  descuentoClientePorcentaje?: string | number | null;
  actualTransportCost?: number;
  presetLocationId?: string | null;
  locationNameSnapshot?: string | null;
  habitacion?: string | null;
  locationAddressSnapshot?: string | null;
  /** Lugar registrado con el que se equiparo el cobro del transporte de un pin cercano. */
  cobradoComoLugarId?: string | null;
  cobradoComoLugarNombre?: string | null;
  cobradoComoDistanciaM?: number | null;
  /** El pin cayo junto a un lugar vetado: el jefe confirma la advertencia al aceptar. */
  cercaDeVetadoId?: string | null;
  cercaDeVetadoNombre?: string | null;
  cercaDeVetadoDistanciaM?: number | null;
  cercaDeVetadoAprobadoAt?: string | null;
  horaInicioServicio: string | null;
  horaFinServicio: string | null;
  horaLlegadaCasa: string | null;
  prorrogasUsadas: number;
  estado: ServiceStatus;
  /** Estado calculado por la maquina operacional del backend. */
  operationalState?: ServiceOperationState | null;
  motivoCancelacion?: CancellationReason | null;
  notaCancelacion?: string | null;
  canceladoPorUserId?: string | null;
  canceladoAt?: string | null;
  notas: string | null;
  notasJefe?: string | null;
  /** `notas` llega como extracto en el listado del jefe; el texto entero se pide aparte. */
  notasRecortada?: boolean;
  /** Igual que `notasRecortada`, para las notas internas. */
  notasJefeRecortada?: boolean;
  iaActiva: boolean;
  calificacion: number | null;
  comentariosCalificacion: string | null;
  servicioPrevioId: string | null;
  horaDisponibilidadEstimada?: string | null;
  horaInicioEstimada: string | null;
  fechaProgramada?: string | null;
  tipoAgenda?: "inmediato" | "programado";
  notificacionPreviaEnviada?: boolean;
  transporteAgendado?: "chofer" | "uber" | null;
  /**
   * Cuando la modelo avisó que ya estaba lista para salir.
   *
   * Con Uber el enlace no se entrega hasta que esta marca existe: el coche
   * llegaba mientras ella se arreglaba y esperaba cobrando.
   */
  empleadaListaAt?: string | null;
  createdAt: string;
  calculationStatus: "provisional" | "ready" | "paid";
  pendingReason: string | null;
  customerTotal: number;
  uberDeduction: number;
  updatedAt: string;
  estadoLiquidacion?: "transporte_pendiente" | "cerrada";
  viajes?: Trip[];
  participantes?: ServiceParticipant[];
  pagos?: ServicePayment[];
  receiptValidations?: PaymentReceiptValidation[];
  cliente?: Client;
  empleada?: Employee;
};

export type TripZone = "montecarlo" | "majestic" | "domicilio";

export type Trip = {
  id: string;
  servicioId: string;
  unitNumber?: number;
  choferId: string | null;
  chofer?: {
    id: string;
    nombre: string;
    vehiculoMarca: string | null;
    vehiculoModelo: string | null;
    vehiculoColor: string | null;
    vehiculoPlaca: string | null;
  } | null;
  tipo: "ida" | "regreso";
  estado:
    | "notificado"
    | "aceptado"
    | "en_camino"
    | "llegado"
    | "en_curso"
    | "finalizado"
    | "rechazado"
    | "cancelado";
  proveedorTransporte: "interno" | "uber";
  /**
   * El reparto agoto sus intentos y el viaje sigue sin chofer: nadie lo tomara
   * solo y el jefe debe reintentar o pasarlo a Uber. Lo deriva el backend.
   */
  sinChoferDisponible?: boolean;
  /**
   * El jefe o el admin detuvieron la busqueda de chofer: el viaje sigue sin
   * chofer y el reparto no lo toca hasta que se reanude, pase a Uber o se
   * asigne a mano.
   */
  repartoDetenidoAt?: string | null;
  repartoDetenidoPorNombre?: string | null;
  repartoDetenidoMotivo?: string | null;
  externalPlatform?: string | null;
  externalSharedLink?: string | null;
  zona?: TripZone;
  tarifa: string | number;
  uberScreenshotUrl?: string | null;
  uberScreenshotUploadedAt?: string | null;
  driverPayout?: number;
  fareConfirmedAt?: string | null;
  /** Se cancelo ya despachado: su costo real sigue pendiente de cerrar. */
  canceladoConCosto?: boolean;
  /** El costo de ese viaje cancelado se le cobro al cliente. */
  costoCobradoAlCliente?: boolean;
  fareConfirmationOverride?: boolean;
  driverSettlementId?: string | null;
  /**
   * Ciclo de la oferta al chofer. El backend ya los guarda en viajes y son lo
   * que permite medir cuanto tarda en aceptarse un viaje y cuantas ofertas
   * vencieron sin respuesta.
   */
  ofertaExpiraEn?: string | null;
  horaNotificacion?: string;
  horaAceptacion?: string | null;
  horaFinViaje?: string | null;
  passengers?: TripPassenger[];
};

export type ServiceParticipant = {
  id: string;
  serviceId: string | null;
  employeeId: string;
  role: "responsable" | "participante";
  status: "reservada" | "pendiente_pago" | "activa" | "retirada" | "cancelada";
  hourlyRateSnapshot: number;
  billableHours: number;
  confirmedSubtotal: number;
  holdExpiresAt: string | null;
  joinedAt: string | null;
  removedAt: string | null;
  employee?: Employee;
};

export type ServicePayment = {
  id: string;
  serviceId: string;
  amount: number;
  status: "pendiente" | "aprobado" | "rechazado";
  fingerprint: string | null;
  notes: string | null;
  createdAt: string;
  receiptValidation?: PaymentReceiptValidation | null;
};

export type PaymentReceiptValidation = {
  id: string;
  servicioId?: string | null;
  imageUrl?: string | null;
  estado?: string | null;
  monto?: number | null;
  montoEsperado?: number | null;
  bancoOrigen?: string | null;
  bancoDestino?: string | null;
  cuentaDestino?: string | null;
  clabe?: string | null;
  idSpei?: string | null;
  referencia?: string | null;
  folio?: string | null;
  fechaTransferencia?: string | null;
  pagoConfirmadoAt?: string | null;
  observaciones?: string | null;
  clienteNombre?: string | null;
  createdAt: string;
};

export type EvidenceItem = {
  id: string;
  kind: "uber" | "transferencia";
  url: string;
  status: string;
  createdAt: string;
  serviceId: string | null;
  tripId?: string;
  tripType?: "ida" | "regreso";
  clientName?: string | null;
  amount?: number | null;
  expectedAmount?: number | null;
  originBank?: string | null;
  destinationBank?: string | null;
  destinationAccount?: string | null;
  trackingKey?: string | null;
  reference?: string | null;
  folio?: string | null;
  transferDate?: string | null;
  paymentConfirmedAt?: string | null;
  serviceType?: "individual" | "grupal" | null;
  /** Grupal con la ubicacion sin aprobar: no admite revisar ni cobrar. */
  ubicacionPorAprobar?: boolean;
  observations?: string | null;
};

export type EvidencePage = {
  items: EvidenceItem[];
  nextCursor: string | null;
};

export type TripPassenger = {
  id: string;
  tripId: string;
  employeeId: string;
  employee?: Employee;
};

export type GroupRequestSelection = {
  id: string;
  requestId: string;
  employeeId: string;
  status: "seleccionada" | "reservada" | "liberada" | "confirmada";
  selectedBy: "cliente" | "jefe";
  hourlyRateSnapshot: number;
  expiresAt: string;
  employee?: Employee;
};

export type GroupServiceRequest = {
  /** Presente cuando la solicitud nace de un chat web. */
  conversationId?: string | null;
  id: string;
  clientId: string;
  bossId: string;
  initialEmployeeId: string | null;
  serviceId: string | null;
  status:
    | "esperando_jefe"
    | "seleccionando"
    | "reservada"
    | "esperando_pago"
    | "confirmada"
    | "vencida"
    | "cancelada";
  durationHours: number | null;
  paymentMethod: "efectivo" | "tarjeta" | "transferencia" | "mixto" | null;
  locationLat: number | null;
  locationLng: number | null;
  locationReference: string | null;
  catalogVersion: number;
  holdExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  client?: Client;
  boss?: ApiUser;
  initialEmployee?: Employee;
  selections: GroupRequestSelection[];
  service?: Service | null;
};

export type ConversationAttachment =
  | {
      type: "photo";
      url: string;
      width?: number;
      height?: number;
    }
  | {
      type: "location";
      latitude: number;
      longitude: number;
      title?: string;
      address?: string;
    };

export type ConversationMessage = {
  id: string;
  clienteId: string;
  servicioId: string | null;
  groupRequestId?: string | null;
  bookingSessionId?: string | null;
  intendedEmployeeId?: string | null;
  emisor: "ia" | "jefe" | "cliente" | "sistema";
  mensaje: string;
  attachment?: ConversationAttachment | null;
  iaActiva?: boolean;
  enviadoAt: string;
};

export type PreServiceConversation = {
  conversationId: string;
  bookingSessionId: string;
  client: {
    id: string;
    name: string | null;
  };
  intendedEmployee: {
    id: string;
    name: string;
  } | null;
  service: null;
  messages: ConversationMessage[];
  mode: "AI_ACTIVE" | "HUMAN_ACTIVE";
  lastMessage: string;
  lastAt: string;
  needsReply: boolean;
  createdAt: string;
  bookingData: {
    durationHours: number | null;
    openEndedDuration: boolean;
    paymentMethod: string | null;
    locationName: string | null;
    locationAddress: string | null;
    locationNotes: string | null;
    presetLocationId?: string | null;
    locationLat?: number | null;
    locationLng?: number | null;
    manualLocationConfirmed?: boolean;
    placeType?: string | null;
    room?: string | null;
    scheduleType?: string | null;
    scheduledAt?: string | null;
    currentRequirement?: string | null;
    status?: string;
    version?: number;
  };
  bookingDraft?: {
    id: string;
    clientId: string;
    intendedEmployeeId: string | null;
    ownerBossId: string | null;
    status: string;
    mode: "AI_ACTIVE" | "HUMAN_ACTIVE";
    serviceId: string | null;
    version: number;
    bookingData: PreServiceConversation["bookingData"];
    bossNotes?: string | null;
    room: string | null;
    metadata: Record<string, unknown>;
    updatedAt: string;
  } | null;
};

export type CashObligation = {
  id: string;
  serviceId: string | null;
  employeeId: string;
  amount: number;
  paidAmount: number;
  status: "pending" | "paid";
  calculationStatus: "provisional" | "ready" | "paid";
  pendingReason: string | null;
  customerTotal: number;
  uberDeduction: number;
  createdAt: string;
};

export type CashObligationSummary = {
  obligations: CashObligation[];
  employees: Array<{ id: string; name: string }>;
  /** Efectivo exigible: solo las obligaciones calculadas, igual que el portal. */
  total: number;
  /** Lo que aun depende de confirmar un Uber y puede cambiar. No se abona. */
  provisionalTotal?: number;
};

export type EmployeeReportCategory =
  | "trato_inadecuado"
  | "demora_impuntualidad"
  | "incumplimiento"
  | "cobro"
  | "seguridad"
  | "otro";

export type EmployeeReportOrigin = "cliente" | "chofer";
export type EmployeeReportPriority = "normal" | "alta" | "urgente";
export type EmployeeReportStatus =
  "nuevo" | "en_revision" | "resuelto" | "descartado";

export type ServiceExtension = {
  id: string;
  servicioId: string;
  numeroProrroga: number;
  minutosSolicitados: number;
  solicitadaAt: string;
  aprobada: boolean;
};

export type EmployeeReportHistory = {
  id: string;
  reportId: string;
  actorUserId: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  note: string | null;
  createdAt: string;
  actor?: ApiUser | null;
};

export type EmployeeReport = {
  id: string;
  serviceId: string;
  employeeId: string;
  bossId: string;
  origin: EmployeeReportOrigin;
  clientId: string | null;
  driverId: string | null;
  category: EmployeeReportCategory;
  description: string;
  priority: EmployeeReportPriority;
  status: EmployeeReportStatus;
  assignedAdminId: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  employee?: Employee;
  client?: Client | null;
  driver?: Driver | null;
  assignedAdmin?: ApiUser | null;
  service?: Service & { prorrogases?: ServiceExtension[] };
  history?: EmployeeReportHistory[];
};

export type EmployeeReportsPage = {
  items: EmployeeReport[];
  total: number;
  page: number;
  limit: number;
  pages: number;
};

export type EmployeeReportSummary = {
  newCases: number;
  urgentCases: number;
  employeesOverTolerance: number;
};

export type EmployeeTolerance = {
  employeeId: string;
  employeeName: string;
  reports90Days: number;
  reportsHistorical: number;
  extensions30Days: number;
  extensionsHistorical: number;
  reportsOverTolerance: boolean;
  extensionsOverTolerance: boolean;
  reportTolerance: number;
  extensionTolerance: number;
};

export type DriverPortalTripItem = {
  id: string;
  fecha: string;
  tipo: "ida" | "regreso";
  zona: string;
  proveedorTransporte: string;
  driverPayout: number;
};

/**
 * De donde a donde va un viaje.
 *
 * El portal solo decia la zona y el chofer tenia que buscar el mensaje del bot
 * para dar con el enlace al mapa, justo cuando va conduciendo. En un viaje de
 * ida recoge a la modelo y la lleva con el cliente; en uno de regreso es al
 * reves, y esa regla ya viene resuelta desde el backend.
 */
export type DriverPortalTripPoints = {
  recogidaLat: string | null;
  recogidaLng: string | null;
  destinoLat: string | null;
  destinoLng: string | null;
  /** Del servicio: solo existe si el cliente eligio un sitio preestablecido. */
  lugar: string | null;
  direccion: string | null;
  habitacion: string | null;
};

export type DriverPortalActiveTrip = DriverPortalTripPoints & {
  id: string;
  tipo: "ida" | "regreso";
  estado: string;
  zona: string;
  proveedorTransporte: string;
};

/**
 * Una oferta de viaje que espera respuesta.
 *
 * Vive aparte de `activeTrip` porque son cosas distintas: el viaje activo es el
 * que ya acepto, y esto es lo que todavia puede aceptar o rechazar. Antes no
 * llegaba al portal en absoluto, asi que la unica forma de aceptar un viaje era
 * ver el mensaje del bot a tiempo.
 */
export type DriverPortalOffer = DriverPortalTripPoints & {
  id: string;
  tipo: "ida" | "regreso";
  zona: string;
  proveedorTransporte: string;
  /** Cuando deja de valer la oferta, para poder mostrar la cuenta atras. */
  expiraEn: string | null;
};

export type DriverPortalData = {
  profile: {
    id: string;
    nombre: string;
    telefono: string;
    disponible: boolean;
    availabilityStatus: "disponible" | "inactiva";
    vehiculo: {
      marca: string | null;
      modelo: string | null;
      color: string | null;
      placa: string | null;
    };
  };
  ranking: {
    myPosition: number;
    totalDrivers: number;
    leaderboard: Array<{ position: number; nombre: string; isMe: boolean }>;
  };
  earnings: {
    todayNet: number;
    weekNet: number;
    monthNet: number;
    totalHistoricalNet: number;
    todayTrips: number;
    weekTrips: number;
    monthTrips: number;
    totalHistoricalTrips: number;
    weeklySettlementStatus: "preview" | "pending" | "paid";
  };
  activeTrip: DriverPortalActiveTrip | null;
  /** Ofertas que esperan su respuesta. */
  pendingOffers: DriverPortalOffer[];
  recentTrips: DriverPortalTripItem[];
  reputation: {
    ratingAverage: number;
    ratingCount: number;
    kpiScore: number;
    confirmedReports90Days: number;
    reviews: Array<{
      id: string;
      fecha: string;
      estrellas: number;
      comentario: string;
    }>;
  };
};

export type ScreeningQuestionOption = {
  id?: string;
  text: string;
  isCorrect?: boolean;
};

export type ScreeningQuestion = {
  id: string;
  text: string;
  active: boolean;
  order: number;
  options?: ScreeningQuestionOption[];
  createdAt: string;
};

export type CandidateScreeningStatus =
  "pendiente" | "en_progreso" | "completado";

export type CandidateScreeningAnswer = {
  id: string;
  questionId: string;
  questionText: string;
  answerText: string;
  selectedOptionText?: string;
  answeredAt: string;
};

export type CandidateScreening = {
  id: string;
  candidateName: string;
  candidatePhone: string | null;
  token: string;
  status: CandidateScreeningStatus;
  questionIds: string[];
  createdByUserId: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  promotedEmployeeId: string | null;
  createdBy?: { id: string; email: string };
  promotedEmployee?: { id: string; nombreArtistico: string } | null;
  answers?: CandidateScreeningAnswer[];
};

export type EmployeeKpi = {
  id: string;
  nombreArtistico: string;
  fotoPerfilUrl: string | null;
  promedioCalificacion: number | null;
  totalServiciosValorados: number;
  confirmedReports90Days: number;
  revenue90Days?: number;
  disponible?: boolean;
  score: number | null;
  position: number | null;
};

export type DriverKpi = {
  id: string;
  nombre: string;
  fotoPerfilUrl: null;
  ratingAverage: number | null;
  confirmedReports90Days: number;
  revenue90Days?: number;
  disponible?: boolean;
  score: number | null;
  position: number | null;
};

export type EmployeeRatingComment = {
  stars: number;
  comment: string;
  createdAt: string;
  /** Quien la califico: el cliente o el chofer (encuesta de fin de viaje). */
  origen?: "cliente" | "chofer";
};

export type EmployeeReportFilters = {
  page?: number;
  limit?: number;
  status?: EmployeeReportStatus;
  priority?: EmployeeReportPriority;
  category?: EmployeeReportCategory;
  origin?: EmployeeReportOrigin;
  employeeId?: string;
  bossId?: string;
  from?: string;
  to?: string;
};

export type EmployeeRankingEntry = {
  position: number;
  nombreArtistico: string;
  isMe: boolean;
};

export type EmployeePortalRanking = {
  myPosition: number;
  totalModels: number;
  leaderboard: EmployeeRankingEntry[];
};

export type EmployeePortalEarnings = {
  todayNet: number;
  weekNet: number;
  monthNet: number;
  totalHistoricalNet: number;
  todayHours: number;
  weekHours: number;
  monthHours: number;
  totalHistoricalHours: number;
  percentageRate: number;
};

export type EmployeePortalServiceItem = {
  id: string;
  fecha: string;
  duracionHoras: number;
  metodoPago: string;
  estado: string;
  extrasTotal: number;
  gananciaNeta: number;
  calificacion?: number | null;
  comentarioCliente?: string | null;
  transporteTipo?: string | null;
  transporteEstado?: string | null;
};

export type EmployeePortalActiveService = {
  id: string;
  estado: string;
  estadoOperativo:
    | "preparacion"
    | "preparado"
    | "asignado"
    | "esperando_aceptacion_empleada"
    | "aceptado"
    | "esperando_transporte_ida"
    | "transporte_ida_asignado"
    | "empleada_en_camino"
    | "empleada_llego"
    | "en_curso"
    | "preparando_regreso"
    | "transporte_regreso_asignado"
    | "empleada_de_regreso"
    | "finalizado"
    | "rechazado"
    | "cancelado"
    | "expirado";
  accionesDisponibles: Array<
    | "aceptar_servicio"
    | "rechazar_servicio"
    | "marcar_en_camino"
    | "marcar_llegada"
    | "iniciar_servicio"
    | "finalizar_servicio"
    | "extender_servicio"
    | "registrar_extra"
    | "activar_panico"
    | "marcar_regreso"
    | "marcar_llegada_regreso"
  >;
  aceptacionExpiraAt?: string | null;
  duracionHoras: number;
  tarifaHora: number;
  metodoPago: string;
  horaInicio?: string | null;
  horaFinEstimada?: string | null;
  gananciaEstimada: number;
  /** Prorrogas de espera ya gastadas, de un maximo de tres. */
  prorrogasUsadas?: number;
  /** Notas que dejó el jefe al autorizar: es lo que tiene que leer antes de salir. */
  notasJefe?: string | null;
  /** Habitación, cuando el cliente la dio. */
  habitacion?: string | null;
  /** A dónde va, si la reserva se hizo sobre una ubicación conocida. */
  destino?: string | null;
  destinoDireccion?: string | null;
  /**
   * Se está esperando a que avise de que ya puede salir, y hasta entonces no
   * se le pide el Uber. Solo pasa con Uber en el viaje de ida.
   */
  esperandoAlistado?: boolean;
  /** Cuándo avisó de que estaba lista, si ya lo hizo. */
  empleadaListaAt?: string | null;
  /** Es un grupal de otra: ve lo suyo y quién es la responsable. */
  esParticipante?: boolean;
  /** Nombre artístico de la responsable del grupal. */
  responsable?: string | null;
  transporte?: {
    /** Id del viaje: es lo que el portal necesita para marcar el avance. */
    id: string;
    tipo: string;
    proveedor: string;
    estado: string;
    choferNombre?: string;
    /** Captura del Uber, cuando el jefe ya la subio. */
    uberScreenshotUrl?: string;
    externalPlatform?: string;
    externalSharedLink?: string;
  } | null;
};

export type EmployeePortalReputation = {
  ratingAverage: number;
  ratingCount: number;
  trustScore: number;
  reviews: {
    id: string;
    fecha: string;
    estrellas: number;
    comentario: string;
  }[];
};

export type EmployeePortalCashObligationItem = {
  id: string;
  serviceId: string;
  amount: number;
  paidAmount: number;
  pendingAmount: number;
  calculationStatus: "provisional" | "ready" | "paid";
  pendingReason: string | null;
  customerTotal: number;
  uberDeduction: number;
  serviceDate: string;
  createdAt: string;
};

export type EmployeePortalCashDelivery = {
  /** Solo el efectivo exigible; lo provisional va aparte. */
  totalPending: number;
  provisionalPending?: number;
  pendingServicesCount: number;
  hasProvisional: boolean;
  obligations: EmployeePortalCashObligationItem[];
};

/**
 * Estado del ciclo de fotos de la semana tal y como lo ve la modelo.
 *
 * `weeklyContentStatus` se queda en la etiqueta; esto es lo que permite al
 * portal decirle cuantos avisos lleva, cuantos le quedan y cuanto le costaria
 * dejar pasar el ultimo.
 */
export type EmployeeWeeklyContent = {
  /** Primera semana sin ciclo previo: no se cobra multa. */
  semanaDeGracia?: boolean;
  semanaInicio: string;
  estado: "al_dia" | "atrasado" | "pendiente_revision" | "sin_solicitar";
  recordatoriosEnviados: number;
  maxRecordatorios: number;
  recordatoriosRestantes: number;
  entregoEstaSemana: boolean;
  fotosPendientesDeRevision: number;
  multaAplicadaAt: string | null;
  importeMulta: number;
};

export type WeeklyPhotoSubmissionItem = {
  id: string;
  url: string;
  estado: "pendiente" | "aprobada_publica" | "aprobada_privada" | "rechazada";
  createdAt: string;
  revisadoAt: string | null;
  /** Por que no se aprobo. Solo lo llevan las rechazadas, y no siempre. */
  motivoRechazo: string | null;
};

export type EmployeePortalData = {
  profile: {
    id: string;
    nombreArtistico: string;
    fotoPerfilUrl: string | null;
    precioBaseHora: number;
    disponible: boolean;
    catalogoActivo: boolean;
    availabilityStatus: string;
    weeklyContentStatus: string;
    pendingWeeklyPhotosCount: number;
    weeklyContent: EmployeeWeeklyContent;
    publicPhotosCount: number;
    privatePhotosCount: number;
    publicPhotos: string[];
    privatePhotos: string[];
  };
  ranking: EmployeePortalRanking;
  earnings: EmployeePortalEarnings;
  cashDelivery?: EmployeePortalCashDelivery;
  activeService: EmployeePortalActiveService | null;
  recentServices: EmployeePortalServiceItem[];
  reputation: EmployeePortalReputation;
  /**
   * Mensajes de coordinación que todavía no ha abierto.
   *
   * Viaja con el resto del portal y no en una petición aparte porque enciende
   * la marca del botón fijo: pedirlo por separado lo dejaría sin marca durante
   * el primer instante, que es justo cuando ella mira.
   */
  canalSinLeer?: number;
};

export type ChallengeParticipantType = "employee" | "driver";
export type ChallengeMetric = "kpi_score" | "services" | "revenue";
export type ChallengeStatus = "scheduled" | "active" | "finished" | "cancelled";

export type ChallengeSummary = {
  id: string;
  title: string;
  participantType: ChallengeParticipantType;
  metric: ChallengeMetric;
  status: ChallengeStatus;
  startsAt: string;
  endsAt: string;
  createdByUserId: string;
  winnerParticipantId: string | null;
  winnerValue: string | null;
  participantsCount: number;
  /** Con condiciones, los participantes quedan bloqueados hasta que el admin los desbloquea. */
  requiereDesbloqueo?: boolean;
  /** Retos de choferes: encuestas de fin de viaje que tienen que contestar. */
  metaEncuestas?: number | null;
  createdAt: string;
};

export type ChallengeCondition = { id: string; texto: string; orden: number };

export type ChallengeParticipantProgress = {
  participantId: string;
  nombre: string;
  desbloqueado: boolean;
  desbloqueadoAt: string | null;
  cumplidas: string[];
  encuestas: { respondidas: number; meta: number; cumplida: boolean } | null;
};

export type ChallengeProgress = {
  condiciones: ChallengeCondition[];
  participantes: ChallengeParticipantProgress[];
};

export type ChallengeStanding = {
  participantId: string;
  name: string;
  value: number;
  position: number;
};

export type ChallengeDetail = ChallengeSummary & {
  standings: ChallengeStanding[];
};

export type DriverShift = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  daysOfWeek: number[];
  capacity: number | null;
  active: boolean;
  createdByUserId: string;
  createdAt: string;
};

export type DriverShiftSummary = DriverShift & { assignedCount: number };

export type DriverShiftPerson = {
  id: string;
  nombre: string;
  score: number;
  /**
   * Estado de despacho del chofer ahora mismo. Es informativo: no decide quien
   * puede tomar un turno, porque asignar turnos es planear la semana.
   */
  disponible?: boolean;
};

export type DriverShiftDetail = DriverShift & {
  assignedDrivers: DriverShiftPerson[];
};

/** Turnos de un chofer concreto: los que tiene y los que puede tomar. */
export type DriverShiftsForDriver = {
  driverId: string;
  assigned: DriverShiftSummary[];
  available: DriverShiftSummary[];
};

export type DriverShiftCandidates = {
  shiftId: string;
  capacity: number | null;
  assignedCount: number;
  candidates: DriverShiftPerson[];
};

export type PresetServiceLocation = {
  id: string;
  name: string;
  address?: string | null;
  latitude: number | string;
  longitude: number | string;
  active: boolean;
  sortOrder?: number;
  /** Cargo al cliente por ir a este lugar; 0 o ausente es sin cargo. */
  transportCharge?: number;
};

export type CreateManualServiceInput = {
  clienteId: string;
  empleadaId: string;
  duracionPactadaHoras: number;
  metodoPago: "efectivo" | "tarjeta" | "transferencia";
  ubicacionClienteLat: number;
  ubicacionClienteLng: number;
  precioBaseHoraPactado: number;
  notas?: string;
  fechaProgramada?: string;
  tipoAgenda?: "inmediato" | "programado";
  presetLocationId?: string;
};

/**
 * Nombres de las personas del sistema, indexados por tipo e id.
 *
 * Los reportes de conducta y las sanciones guardan a quien senalan como un par
 * de tipo e id, sin nombre, asi que el panel disciplinario necesita esta
 * traduccion para no mostrar UUIDs.
 */
export type Directorio = Record<
  "client" | "employee" | "driver" | "boss",
  Record<string, string>
>;

/** Reglamento vigente de un rol, tal como lo publica el panel. */
export type Regulation = {
  id: string;
  targetRole: "empleada" | "chofer" | "jefe";
  title: string;
  content: string;
  passingScore: number;
  publicationKey: string;
  publishedAt: string;
  updatedAt?: string;
  /** El endpoint de admin devuelve el cuestionario junto al reglamento. */
  questions?: Array<{ id: string; text: string }>;
};

/**
 * Estado del reglamento de una persona del staff.
 *
 * `onboarding` es null mientras no se le haya asignado ninguno; cuando existe,
 * `status` avanza de pending a completed y `bestScore` guarda el mejor intento.
 */
export type StaffOnboarding = ApiUser & {
  onboarding: {
    id: string;
    userId: string;
    employeeId: string | null;
    status: "pending" | "in_progress" | "completed";
    active: boolean;
    isRenewal: boolean;
    attemptCount: number;
    bestScore: number;
    trustScore: number;
    assignedAt: string;
    regulationSentAt: string | null;
    readAt: string | null;
    completedAt: string | null;
    lastDeliveryError: string | null;
  } | null;
};

/**
 * Un servicio que ocurrio fuera del sistema y que la empleada pide dejar
 * registrado. Vive en su propia tabla hasta que el jefe lo autoriza: solo
 * entonces nace el servicio de verdad.
 */
export interface SolicitudServicioManual {
  id: string;
  /**
   * `pasado`: ya ocurrio y solo falta asentarlo para el corte.
   * `inmediato`: la empleada lo acaba de cuadrar y espera autorizacion para
   * hacerlo, asi que al aprobarlo nace un servicio pendiente, no uno cerrado.
   */
  tipo: "pasado" | "inmediato";
  empleadaId: string;
  jefeId: string;
  clienteId: string | null;
  clienteNombreLibre: string | null;
  fechaServicio: string;
  duracionHoras: number;
  metodoPago: "efectivo" | "tarjeta" | "transferencia" | "mixto";
  montoCobrado: number;
  ubicacion: string | null;
  /** Lugar registrado elegido de la lista; null si la ubicacion fue texto libre. */
  presetLocationId?: string | null;
  locationNameSnapshot?: string | null;
  locationAddressSnapshot?: string | null;
  motivo: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  servicioId: string | null;
  notaResolucion: string | null;
  resueltoAt: string | null;
  createdAt: string;
  empleada?: { id: string; nombreArtistico: string } | null;
  cliente?: { id: string; nombre: string | null } | null;
}

/** Un cliente tal y como lo lista el panel. */
export interface ClienteResumen {
  id: string;
  nombre: string | null;
  primerContactoAt: string;
  createdAt: string;
  /** Acceso exclusivo; solo significa algo si el cliente tiene cuenta web. */
  accesoEstado?: EstadoDeAcceso;
  usuarioId?: string | null;
}

export interface ClientesPage {
  items: ClienteResumen[];
  total: number;
  limit: number;
  offset: number;
}

/** Todo lo que sabemos de un cliente, tal y como lo arma el backend. */
export interface ClientDossier {
  cliente: {
    id: string;
    nombre: string | null;
    primerContactoAt: string;
    createdAt: string;
    diasDesdePrimerContacto: number;
  };
  bloqueo: {
    bloqueado: boolean;
    tipo: string | null;
    motivo: string | null;
    desde: string | null;
    hasta: string | null;
  };
  resumen: {
    serviciosTotales: number;
    finalizados: number;
    cancelados: number;
    enCurso: number;
    gastoTotal: number;
    ticketPromedio: number;
    horasTotales: number;
    primerServicioAt: string | null;
    ultimoServicioAt: string | null;
    diasDesdeUltimoServicio: number | null;
    calificacionPromedioQueDio: number | null;
    calificacionPromedioQueRecibio: number | null;
  };
  /** Cuantos amigos ha referido y cuantos ya consumieron: mide el valor del cliente. */
  referidos: {
    total: number;
    cuadrados: number;
    enCiclo: number;
    premiosGanados: number;
    referidoPor: string | null;
  };
  /** Acceso exclusivo: estado vigente y ultimos cambios con quien y por que. */
  acceso: {
    tieneCuenta: boolean;
    estado: EstadoDeAcceso;
    origen: string;
    actualizadoAt: string | null;
    actualizadoPor: string | null;
    eventos: Array<{
      estadoAnterior: EstadoDeAcceso | null;
      estadoNuevo: EstadoDeAcceso;
      origen: string;
      motivo: string;
      actor: string | null;
      createdAt: string;
    }>;
  };
  porMes: Array<{ mes: string; servicios: number; gasto: number }>;
  porMetodoPago: Array<{ metodo: string; servicios: number; gasto: number }>;
  porEmpleada: Array<{
    empleadaId: string;
    nombre: string;
    servicios: number;
    gasto: number;
  }>;
  lealtad: { puntos: number; nivel: string | null } | null;
  servicios: Array<{
    id: string;
    fecha: string | null;
    estado: string;
    empleada: string | null;
    total: number;
    metodoPago: string;
    calificacion: number | null;
    registroManual: boolean;
  }>;
  reportesRecibidos: Array<{
    id: string;
    categoria: string;
    descripcion: string;
    estado: string;
    outcome: string | null;
    createdAt: string;
  }>;
  sanciones: Array<{
    id: string;
    tipo: string;
    motivo: string;
    estado: string;
    startsAt: string;
    endsAt: string | null;
  }>;
  /** Comprobantes con clave de rastreo repetida; el cliente no lo sabe. */
  comprobantesDuplicados: Array<{
    id: string;
    estado: "pendiente" | "aprobado" | "descartado";
    claveRastreo: string;
    servicioId: string | null;
    monto: number | null;
    nota: string | null;
    resueltoPor: string | null;
    createdAt: string;
    resueltoAt: string | null;
  }>;
  alertas: Array<{
    id: string;
    emocion: string;
    score: number | null;
    mensaje: string;
    atendida: boolean;
    createdAt: string;
  }>;
  verificacion: {
    tieneCuenta: boolean;
    correoAt: string | null;
    telefonoAt: string | null;
    mayorDeEdadAt: string | null;
    terminosAt: string | null;
  };
  ia: { llamadasHoy: number; ultimaLlamadaAt: string | null };
  chat: {
    conversaciones: number;
    mensajesDelCliente: number;
    mensajesDelEquipo: number;
    ultimoMensajeAt: string | null;
  };
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: "cliente" | "empleada" | "operacion" | "ninguno";
    cantidad: number;
  }>;
  opinionesDeModelos: Array<{
    empleada: string | null;
    estrellas: number;
    comentario: string | null;
    createdAt: string;
  }>;
  lugares: Array<{ lugar: string; servicios: number; ultimoAt: string | null }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/**
 * Un mensaje del canal entre la modelo y quien la coordina, tal y como lo ve
 * ella: sin autor.
 *
 * El canal es anónimo de su lado a propósito. El backend nunca manda quién
 * escribió; aquí no hay campo donde guardarlo aunque llegara.
 */
export type MensajeDelCanal = {
  id: string;
  emisor: "empleada" | "coordinacion";
  cuerpo: string;
  tipo: "duda" | "jornada";
  createdAt: string;
};

/** El mismo mensaje visto por el jefe, que sí sabe con quién habla. */
export type MensajeDelCanalJefe = {
  id: string;
  emisor: "empleada" | "jefe";
  autor: string | null;
  cuerpo: string;
  tipo: "duda" | "jornada";
  leidoAt: string | null;
  createdAt: string;
};

/**
 * Un reporte de conducta levantado contra quien mira su portal.
 *
 * Lleva su propia versión dentro cuando ya la escribió: el portal tiene que
 * poder enseñársela y dejarle corregirla, no un formulario en blanco que no
 * recuerda nada.
 */
export type ReporteSobreMi = {
  id: string;
  category: string;
  description: string;
  status: "nuevo" | "en_revision" | "cerrado";
  outcome: "confirmado" | "no_sustentado" | null;
  createdAt: string;
  subjectStatement: string | null;
  subjectStatementAt: string | null;
  serviceId: string | null;
};

export type PedidoGrupalDelChat = {
  conversationId: string;
  clientId: string;
  clientNombre: string | null;
  employeeId: string;
  nombreArtistico: string;
  lastMessageAt: string | null;
};

/* Historial completo de una modelo: `GET /employees/:id/historial` (solo admin). */

export type CategoriaDelEvento =
  | "servicio"
  | "viaje"
  | "conducta"
  | "calificacion"
  | "dinero"
  | "contenido"
  | "reglamento"
  | "reto"
  | "jornada"
  | "perfil"
  | "chat"
  | "equipo"
  | "acceso";

export type TonoDelEvento = "neutro" | "bueno" | "atencion" | "grave";

export interface EventoDelHistorial {
  at: string;
  categoria: CategoriaDelEvento;
  titulo: string;
  detalle: string | null;
  servicioId: string | null;
  monto: number | null;
  tono: TonoDelEvento;
}

export interface EmployeeHistory {
  empleada: {
    id: string;
    vinculadaEl: string;
    diasEnLaEmpresa: number;
    cuentaActiva: boolean | null;
    ultimoAccesoAt: string | null;
    jefe: string | null;
    jefeSecundario: string | null;
  };
  resumen: {
    serviciosTotales: number;
    finalizados: number;
    cancelados: number;
    enCurso: number;
    manuales: number;
    grupales: number;
    tasaDeCancelacion: number;
    canceladosPorElla: number;
    ingresoGenerado: number;
    ticketPromedio: number;
    horasTrabajadas: number;
    clientesDistintos: number;
    clientesQueRepitieron: number;
    primerServicioAt: string | null;
    ultimoServicioAt: string | null;
    diasDesdeUltimoServicio: number | null;
    aceptados: number;
    rechazados: number;
    sinResponder: number;
    reasignadosAOtra: number;
    botonDePanico: number;
    extensiones: number;
    horasExtendidas: number;
    extrasVendidos: number;
    montoDeExtras: number;
    viajes: number;
    viajesExternos: number;
    reportesRecibidos: number;
    reportesAbiertos: number;
    quejas: number;
    sancionesTotales: number;
    sancionesVigentes: number;
    multas: number;
    mensajesConCoordinacion: number;
    calificacionDeClientes: number | null;
    opinionesDeClientes: number;
    calificacionDeChoferes: number | null;
    opinionesDeChoferes: number;
  };
  porMes: Array<{
    mes: string;
    finalizados: number;
    cancelados: number;
    ingreso: number;
  }>;
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: "cliente" | "empleada" | "operacion" | "ninguno";
    quien: string;
    cantidad: number;
  }>;
  choferes: Array<{
    choferId: string;
    nombre: string;
    viajes: number;
    completados: number;
    ultimoAt: string | null;
    calificacionQueLeDio: number | null;
    calificacionQueElla: number | null;
  }>;
  clientes: Array<{
    clienteId: string;
    nombre: string;
    servicios: number;
    cancelados: number;
    ingreso: number;
    ultimoAt: string | null;
  }>;
  servicios: Array<{
    id: string;
    fecha: string;
    estado: string;
    estadoOperativo: string | null;
    tipo: string;
    registroManual: boolean;
    comoParticipante: boolean;
    cliente: string | null;
    clienteId: string | null;
    total: number | null;
    metodoPago: string;
    horas: number | null;
    lugar: string | null;
    motivoCancelacion: string | null;
    notaCancelacion: string | null;
    canceladoPor: string | null;
    calificacion: number | null;
    viajes: Array<{
      tipo: string;
      estado: string;
      chofer: string | null;
      externo: string | null;
    }>;
  }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/* Bitacora comun de las fichas: jornada, ubicaciones y cambios de perfil. */

export interface Bitacora {
  jornada: {
    diasConJornada: number;
    horasEnJornada: number;
    cierres: number;
    registrosDesde: string | null;
    dias: Array<{
      dia: string;
      abrio: string | null;
      cerro: string | null;
      horas: number;
      motivo: string | null;
    }>;
  } | null;
  ubicaciones: Array<{ at: string; lat: number; lng: number }>;
  cambios: Array<{
    at: string;
    titulo: string;
    antes: string | null;
    despues: string | null;
    autor: string | null;
  }>;
}

/* Historial de un chofer: `GET /drivers/:id/historial` (solo admin). */
export interface DriverHistory {
  chofer: {
    id: string;
    altaEl: string;
    diasEnLaEmpresa: number;
    cuentaActiva: boolean | null;
    ultimoAccesoAt: string | null;
    vehiculo: string | null;
    placa: string | null;
    rechazosSeguidos: number;
  };
  resumen: {
    viajesTotales: number;
    completados: number;
    cancelados: number;
    enCurso: number;
    ofertasRecibidas: number;
    ofertasNoTomadas: number;
    tasaDeAceptacion: number | null;
    minutosParaAceptar: number | null;
    minutosDeViaje: number | null;
    viajesQuitados: number;
    viajesRecibidos: number;
    ganancia: number;
    tarifaPromedio: number;
    semanasPagadas: number;
    pendienteDePago: number;
    modelosDistintas: number;
    primerViajeAt: string | null;
    ultimoViajeAt: string | null;
    diasDesdeUltimoViaje: number | null;
    reportesRecibidos: number;
    reportesAbiertos: number;
    reportesHechos: number;
    sancionesTotales: number;
    sancionesVigentes: number;
    multas: number;
    calificacionDeModelos: number | null;
    opinionesDeModelos: number;
    encuestasHechas: number;
    turnosAsignados: number;
  };
  porMes: Array<{ mes: string; completados: number; cancelados: number; ganancia: number }>;
  modelos: Array<{
    empleadaId: string;
    nombre: string;
    viajes: number;
    ultimoAt: string | null;
    calificacionQueLeDio: number | null;
    calificacionQueEl: number | null;
  }>;
  turnos: Array<{ titulo: string; inicio: string; fin: string; dias: number[]; activo: boolean }>;
  viajes: Array<{
    id: string;
    servicioId: string;
    fecha: string | null;
    tipo: string;
    estado: string;
    zona: string;
    modelos: string | null;
    empleadaId: string | null;
    tarifa: number | null;
    pago: number | null;
    minutosParaAceptar: number | null;
    minutosDeViaje: number | null;
    externo: string | null;
    seLoQuitaron: boolean;
    motivoCorreccion: string | null;
  }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/* Historial de una persona de la oficina: `GET /users/:id/historial` (solo admin). */
export interface StaffHistory {
  persona: {
    id: string;
    nombre: string | null;
    rol: string;
    activo: boolean;
    enJornada: boolean;
    altaEl: string;
    diasEnLaEmpresa: number;
    ultimoAccesoAt: string | null;
  };
  resumen: {
    equipo: number;
    equipoSecundario: number;
    solicitudes: number;
    completados: number;
    cancelados: number;
    enCurso: number;
    ingresoGestionado: number;
    canceladosPorEl: number;
    rechazados: number;
    minutosParaAtender: number | null;
    chatsTomados: number;
    comprobantesRevisados: number;
    pagosConfirmados: number;
    efectivoRegistrado: number;
    entregasDeshechas: number;
    manualesResueltos: number;
    deudasRegistradas: number;
    sancionesAplicadas: number;
    perfilesEditados: number;
  };
  porMes: Array<{ mes: string; solicitudes: number; completados: number; cancelados: number; ingreso: number }>;
  equipo: Array<{
    empleadaId: string;
    nombre: string;
    principal: boolean;
    enJornada: boolean | null;
    completados30: number;
    cancelados30: number;
    ingreso30: number;
    sancionesVigentes: number;
  }>;
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: "cliente" | "empleada" | "operacion" | "ninguno";
    cantidad: number;
  }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/* Expediente de un servicio: `GET /services/:id/expediente` (solo admin). */
export interface PersonaDelServicio {
  id: string;
  nombre: string;
}

export interface ServiceRecord {
  personas: {
    modelo: PersonaDelServicio | null;
    modeloAnterior: PersonaDelServicio | null;
    cliente: (PersonaDelServicio & { serviciosAntes: number }) | null;
    clienteLibre: string | null;
    jefe: (PersonaDelServicio & { rol: string }) | null;
    atendidoPor: string | null;
    canceladoPor: string | null;
    reasignadoPor: string | null;
    cerradoPor: string | null;
    anuladoPor: string | null;
  };
  tiempos: {
    minutosParaAtender: number | null;
    minutosParaQueAceptaraLaModelo: number | null;
    minutosDeRetrasoAlEmpezar: number | null;
  };
  cancelacion: {
    motivo: string;
    atribuidaA: "cliente" | "empleada" | "operacion" | "ninguno";
  } | null;
  participantes: Array<{
    empleadaId: string;
    nombre: string;
    rol: string;
    estado: string;
    horas: number | null;
    subtotal: number | null;
  }>;
  viajes: Array<{
    id: string;
    tipo: string;
    estado: string;
    chofer: (PersonaDelServicio & { placa: string | null }) | null;
    choferAnterior: string | null;
    motivoCorreccion: string | null;
    externo: string | null;
    choferesNotificados: number;
    notificadoAt: string | null;
    aceptadoAt: string | null;
    inicioAt: string | null;
    finAt: string | null;
    minutosParaAceptar: number | null;
    pasajeras: string[];
  }>;
  extras: Array<{
    id: string;
    at: string;
    nombre: string;
    precio: number;
    metodoPago: string | null;
    modelo: string | null;
  }>;
  extensiones: Array<{
    id: string;
    at: string;
    horas: number;
    monto: number;
    aceptadaPor: string | null;
  }>;
  conducta: {
    reportes: Array<{
      at: string;
      categoria: string;
      deQuien: string;
      sobreQuien: string;
      estado: string;
      descripcion: string | null;
    }>;
    calificaciones: Array<{
      at: string;
      de: string;
      para: string;
      estrellas: number;
      comentario: string | null;
      apelacion: string | null;
    }>;
    encuestas: Array<{
      at: string;
      chofer: string | null;
      vestimenta: string | null;
      trato: string | null;
      comentario: string | null;
    }>;
    alertas: Array<{ at: string; mensaje: string; emocion: string | null; atendida: boolean }>;
  };
  chat: {
    conversacionId: string;
    mensajes: number;
    tomadoPor: string | null;
    tomadoAt: string | null;
  } | null;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/** Como va la ubicacion por Telegram de una modelo (lo calcula el backend). */
export type UbicacionTelegram = {
  /** Hay un bot configurado; si no, no se ofrece conectar. */
  disponible: boolean;
  botUsername: string | null;
  estado: "sin_vincular" | "bloqueado" | "compartiendo" | "sin_compartir";
  motivo: "detenida" | "vencida" | "sin_noticias" | "nunca" | null;
  vinculadoAt: string | null;
  ultimoUpdateAt: string | null;
  minutosSinNoticias: number | null;
};

/** Codigo de un solo uso para vincular Telegram. */
export type CodigoTelegram = {
  enlace: string;
  enlaceApp: string;
  expiraAt: string;
};
