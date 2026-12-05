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

  @Delete(':id')
  @ApiRemoveDocs({ tag: 'drivers', protected: true })
  remove(@Param('id') id: string) {
    return this.driversService.remove(id);
  }
}
