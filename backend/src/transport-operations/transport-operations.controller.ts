import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
  HttpCode,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ImportZonesDto,
  SavePresetLocationDto,
  SaveZoneDto,
  UpdateCoverageAreaDto,
  UpdateTransportSettingDto,
  VetoLocationDto,
} from './dto/transport-operation.dto';
import { TransportOperationsService } from './transport-operations.service';
import {
  CashPaymentDto,
  DriverReportQueryDto,
  RevertCashPaymentDto,
  SettlementPeriodDto,
  DeshacerLiquidacionDto,
  AjusteDeChoferDto,
} from './dto/settlement.dto';
import { SettlementsService } from './settlements.service';
import { opcionesDeValidacion } from '../common/validation/mensajes-de-validacion';

@Controller('transport-operations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@UsePipes(
  new ValidationPipe(opcionesDeValidacion({ forbidNonWhitelisted: false })),
)
export class TransportOperationsController {
  constructor(
    private readonly service: TransportOperationsService,
    private readonly settlements: SettlementsService,
  ) {}
  @Get('configuration') configuration() {
    return this.service.getConfiguration();
  }
  @Patch('configuration') update(
    @Body() dto: UpdateTransportSettingDto,
    @Req() req: any,
  ) {
    return this.service.updateFee(dto.externalLocationFee, req.user.id);
  }
  /*
   * La cobertura va por su propio endpoint y no dentro del PATCH de la tarifa:
   * son dos ajustes con consecuencias distintas --uno cambia cuanto se cobra,
   * el otro a quien se le puede vender-- y meterlos en el mismo cuerpo obligaba
   * a mandar los dos para tocar uno.
   */
  @Patch('configuration/coverage') updateCoverage(
    @Body() dto: UpdateCoverageAreaDto,
    @Req() req: any,
  ) {
    return this.service.updateCoverage(
      {
        ciudad: dto.coverageCity.trim(),
        centroLat: dto.coverageCenterLat,
        centroLng: dto.coverageCenterLng,
        radioKm: dto.coverageRadiusKm,
      },
      req.user.id,
    );
  }
  /* Zonas con precio de traslado: el precio se asigna por las coordenadas del pin. */
  @Get('zones') zones() {
    return this.service.listZones();
  }
  @Post('zones') createZone(@Body() dto: SaveZoneDto) {
    return this.service.createZone(dto);
  }
  @Post('zones/import') importZones(@Body() dto: ImportZonesDto) {
    return this.service.importZones(dto.zonas);
  }
  @Patch('zones/:id') editZone(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveZoneDto,
  ) {
    return this.service.updateZone(id, dto);
  }
  @Delete('zones/:id') removeZone(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeZone(id);
  }
  @Get('locations/active')
  @Roles('admin', 'jefe')
  activeLocations() {
    return this.service.activeLocations();
  }
  @Post('locations') create(@Body() dto: SavePresetLocationDto) {
    return this.service.createLocation(dto);
  }
  @Patch('locations/:id') edit(
    @Param('id') id: string,
    @Body() dto: SavePresetLocationDto,
  ) {
    return this.service.updateLocation(id, dto);
  }
  @Post('locations/:id/veto') vetar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VetoLocationDto,
    @Req() req: any,
  ) {
    return this.service.vetarLugar(id, dto.motivo, req.user.id);
  }
  @Post('locations/:id/quitar-veto') quitarVeto(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VetoLocationDto,
    @Req() req: any,
  ) {
    return this.service.quitarVetoDeLugar(id, dto.motivo, req.user.id);
  }
  @Delete('locations/:id') remove(@Param('id') id: string) {
    return this.service.removeLocation(id);
  }
  @Get('cash-obligations') @Roles('admin', 'jefe') cash(
    @Req() req: any,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.settlements.cashSummary(req.user, employeeId);
  }
  @Post('cash-payments') @Roles('admin', 'jefe') cashPayment(
    @Body() dto: CashPaymentDto,
    @Req() req: any,
  ) {
    return this.settlements.registerCashPayment(
      dto.employeeId,
      dto.amount,
      dto.note,
      req.user,
    );
  }
  /*
   * Deshacer un abono lo reserva el admin, aunque registrarlo pueda hacerlo el
   * jefe: revertir mueve un saldo hacia arriba, que es la direccion en la que un
   * error no se nota hasta el corte.
   */
  @Post('cash-payments/:id/revert') @Roles('admin') revertCashPayment(
    @Param('id') id: string,
    @Body() dto: RevertCashPaymentDto,
    @Req() req: any,
  ) {
    return this.settlements.revertCashPayment(id, req.user, dto.reason);
  }
  @Get('cash-payments') @Roles('admin', 'jefe') cashPaymentsOf(
    // Sin el pipe, un employeeId ausente llegaba como undefined al where de
    // TypeORM y la peticion terminaba en 500 en vez de 400.
    @Query(
      'employeeId',
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new BadRequestException('employeeId debe ser un UUID valido'),
      }),
    )
    employeeId: string,
    @Req() req: any,
  ) {
    return this.settlements.cashPayments(employeeId, req.user);
  }
  @Post('cash-obligations/:id/close') @Roles('admin', 'jefe') closeCash(
    @Param('id') id: string,
    @Req() req: any,
  ) {
    return this.settlements.closeCashObligation(id, req.user);
  }
  @Get('driver-settlements') driverReport(
    @Query() period: SettlementPeriodDto,
  ) {
    return this.settlements.driverReport(period.startDate, period.endDate);
  }
  @Post('driver-settlements/:driverId/pay') settleDriver(
    @Param('driverId') driverId: string,
    @Body() period: SettlementPeriodDto,
    @Req() req: any,
  ) {
    return this.settlements.settleDriver(
      driverId,
      period.startDate,
      period.endDate,
      req.user.id,
    );
  }
  /**
   * Reabre una semana ya pagada.
   *
   * La de la modelo se podia deshacer desde el principio; esta no, y el caso es
   * el mismo: aparece un viaje que faltaba, o se cerro el periodo equivocado.
   * Solo admin, porque deshacer mueve dinero.
   */
  @Post('driver-settlements/:driverId/undo')
  @Roles('admin')
  @HttpCode(200)
  undoDriverSettlement(
    @Param('driverId') driverId: string,
    @Body() dto: DeshacerLiquidacionDto,
    @Req() req: any,
  ) {
    return this.settlements.undoDriverSettlement(
      driverId,
      dto.startDate,
      req.user,
      dto.motivo,
    );
  }
  /**
   * Ajuste manual al pago de un chofer, a su favor o en contra, con motivo.
   * Solo admin: mueve dinero y el auditor es de solo lectura.
   */
  @Post('driver-settlements/:driverId/adjustments')
  @Roles('admin')
  createDriverAdjustment(
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Body() dto: AjusteDeChoferDto,
    @Req() req: any,
  ) {
    return this.settlements.createDriverAdjustment(driverId, dto, req.user);
  }
  /** Una fila por chofer con sus viajes de ida y regreso y lo que se le paga. */
  @Get('driver-settlements/overview')
  @Roles('admin', 'auditor')
  driversOverview(@Query() period: SettlementPeriodDto) {
    return this.settlements.getDriversOverview(
      period.startDate,
      period.endDate,
    );
  }
  @Get('driver-settlements/active-drivers')
  @Roles('admin', 'auditor')
  activeDrivers(@Query() period: SettlementPeriodDto) {
    return this.settlements.getActiveDrivers(period.startDate, period.endDate);
  }
  @Get('driver-settlements/report')
  @Roles('admin', 'auditor')
  driverIndividualReport(@Query() query: DriverReportQueryDto) {
    return this.settlements.getDriverReport(
      query.driverId,
      query.startDate,
      query.endDate,
    );
  }
}
