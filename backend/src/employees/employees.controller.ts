import { StaffDepartureService } from '../staff-departure/staff-departure.service';
import { MotivoDeBajaDto } from '../staff-departure/dto/staff-departure.dto';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EmployeesService } from './employees.service';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Usuarios } from '../users/entities/user.entity';
import { atribuirCambiosDePerfil } from '../common/bitacora/atribuir-cambios';
import { EmployeeHistoryService } from './employee-history.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { Empleadas } from './entities/employee.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  ApiControllerDocs,
  ApiCreateDocs,
  ApiFindAllDocs,
  ApiFindOneDocs,
  ApiRemoveDocs,
  ApiUpdateDocs,
} from '../common/swagger/api-docs.decorators';

@Controller('employees')
@ApiControllerDocs('employees', true)
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'jefe')
export class EmployeesController {
  constructor(
    private readonly employeesService: EmployeesService,
    private readonly historyService: EmployeeHistoryService,
    private readonly dataSource: DataSource,
    private readonly salidaDelPersonal: StaffDepartureService,
  ) {}

  @Post()
  @ApiCreateDocs({
    tag: 'employees',
    entity: Empleadas,
    createDto: CreateEmployeeDto,
    protected: true,
  })
  create(@Body() createEmployeeDto: CreateEmployeeDto) {
    return this.employeesService.create(createEmployeeDto);
  }

  @Post('modelo-de-prueba')
  @Roles('admin')
  crearModeloDePrueba(@GetUser() actor: Usuarios) {
    return this.employeesService.crearModeloDePrueba(actor.id);
  }

  @Get()
  @ApiFindAllDocs({ tag: 'employees', entity: Empleadas, protected: true })
  findAll() {
    return this.employeesService.findAll();
  }

  @Get('kpis')
  @Roles('admin')
  getKpis() {
    return this.employeesService.getKpis();
  }

  /**
   * Todo lo que ha pasado con la modelo: servicios, viajes, conducta, dinero y
   * la linea de tiempo. Solo el admin: lleva clientes, choferes y sanciones de
   * toda su historia, no solo de su equipo.
   */
  @Get(':id/historial')
  @Roles('admin')
  historial(@Param('id', ParseUUIDPipe) id: string) {
    return this.historyService.build(id);
  }

  @Get(':id')
  @ApiFindOneDocs({ tag: 'employees', entity: Empleadas, protected: true })
  findOne(@Param('id') id: string) {
    return this.employeesService.findOne(id);
  }

  @Patch(':id')
  @ApiUpdateDocs({
    tag: 'employees',
    entity: Empleadas,
    updateDto: UpdateEmployeeDto,
    protected: true,
  })
  async update(
    @Param('id') id: string,
    @Body() updateEmployeeDto: UpdateEmployeeDto,
    @GetUser() actor: Usuarios,
  ) {
    const empleada = await this.employeesService.update(id, updateEmployeeDto);
    await atribuirCambiosDePerfil(this.dataSource, actor?.id, [
      { entidad: 'empleada', id },
      { entidad: 'usuario', id: empleada.usuarioId },
    ]);
    return empleada;
  }

  /**
   * Borra a la modelo si no dejó historial y, si lo dejó, la da de baja: la
   * respuesta dice cuál de las dos cosas pasó. Solo admin, con motivo.
   */
  @Delete(':id')
  @Roles('admin')
  @ApiRemoveDocs({ tag: 'employees', protected: true })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotivoDeBajaDto,
    @GetUser() actor: Usuarios,
  ) {
    return this.salidaDelPersonal.eliminarOBaja(
      'empleada',
      id,
      dto.motivo,
      actor.id,
    );
  }

  @Post(':id/reactivar')
  @Roles('admin')
  reactivar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotivoDeBajaDto,
    @GetUser() actor: Usuarios,
  ) {
    return this.salidaDelPersonal.reactivar(
      'empleada',
      id,
      dto.motivo,
      actor.id,
    );
  }
}
