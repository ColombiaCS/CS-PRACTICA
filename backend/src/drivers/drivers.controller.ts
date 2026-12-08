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
import { DriversService } from './drivers.service';
import { DriverHistoryService } from './driver-history.service';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Usuarios } from '../users/entities/user.entity';
import { atribuirCambiosDePerfil } from '../common/bitacora/atribuir-cambios';
import { CreateDriverDto } from './dto/create-driver.dto';
import { UpdateDriverDto } from './dto/update-driver.dto';
import { Choferes } from './entities/driver.entity';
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

@Controller('drivers')
@ApiControllerDocs('drivers', true)
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'jefe')
export class DriversController {
  constructor(
    private readonly driversService: DriversService,
    private readonly historyService: DriverHistoryService,
    private readonly dataSource: DataSource,
    private readonly salidaDelPersonal: StaffDepartureService,
  ) {}

  @Post()
  @ApiCreateDocs({
    tag: 'drivers',
    entity: Choferes,
    createDto: CreateDriverDto,
    protected: true,
  })
  create(@Body() createDriverDto: CreateDriverDto) {
    return this.driversService.create(createDriverDto);
  }

  @Get()
  @ApiFindAllDocs({ tag: 'drivers', entity: Choferes, protected: true })
  findAll() {
    return this.driversService.findAll();
  }

  @Get('kpis')
  @Roles('admin')
  getKpis() {
    return this.driversService.getKpis();
  }

  /** Todo lo que ha pasado con el chofer. Solo el admin, como su dinero. */
  @Get(':id/historial')
  @Roles('admin')
  historial(@Param('id', ParseUUIDPipe) id: string) {
    return this.historyService.build(id);
  }

  @Get(':id')
  @ApiFindOneDocs({ tag: 'drivers', entity: Choferes, protected: true })
  findOne(@Param('id') id: string) {
    return this.driversService.findOne(id);
  }

  @Patch(':id')
  @ApiUpdateDocs({
    tag: 'drivers',
    entity: Choferes,
    updateDto: UpdateDriverDto,
    protected: true,
  })
  async update(
    @Param('id') id: string,
    @Body() updateDriverDto: UpdateDriverDto,
    @GetUser() actor: Usuarios,
  ) {
    const chofer = await this.driversService.update(id, updateDriverDto);
    await atribuirCambiosDePerfil(this.dataSource, actor?.id, [
      { entidad: 'chofer', id },
      { entidad: 'usuario', id: chofer.usuarioId },
    ]);
    return chofer;
  }

  /**
   * Borra al chofer si no dejó historial y, si lo dejó, lo da de baja: la
   * respuesta dice cuál de las dos cosas pasó. Solo admin, con motivo.
   */
  @Delete(':id')
  @Roles('admin')
  @ApiRemoveDocs({ tag: 'drivers', protected: true })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotivoDeBajaDto,
    @GetUser() actor: Usuarios,
  ) {
    return this.salidaDelPersonal.eliminarOBaja(
      'chofer',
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
    return this.salidaDelPersonal.reactivar('chofer', id, dto.motivo, actor.id);
  }
}
