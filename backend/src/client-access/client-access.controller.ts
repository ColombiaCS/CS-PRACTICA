import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Usuarios } from '../users/entities/user.entity';
import { EstadoDeAcceso } from './acceso-del-cliente.constants';
import {
  AjustesDeAcceso,
  ClientAccessService,
  EventoDeAcceso,
  ModoPublico,
  SolicitudDeAcceso,
} from './client-access.service';
import { ActualizarAjustesDeAccesoDto } from './dto/actualizar-ajustes-de-acceso.dto';
import { CambiarAccesoDto } from './dto/cambiar-acceso.dto';
import { ListarSolicitudesDto } from './dto/listar-solicitudes.dto';

/**
 * Acceso exclusivo de clientes. Escribe solo el admin; el auditor lee estados y
 * bitacora (`SoloLecturaDelAuditor` ya le corta cualquier escritura) y el jefe
 * ve el estado en la ficha del cliente, sin cambiarlo.
 */
@Controller('client-access')
export class ClientAccessController {
  constructor(private readonly clientAccess: ClientAccessService) {}

  /** Publico: el formulario de registro lo usa para ajustar sus textos. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('modo')
  modo(): Promise<ModoPublico> {
    return this.clientAccess.modoPublico();
  }

  @Get('ajustes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'auditor')
  ajustes(): Promise<AjustesDeAcceso> {
    return this.clientAccess.ajustes();
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch('ajustes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  actualizarAjustes(
    @Body() dto: ActualizarAjustesDeAccesoDto,
    @GetUser() actor: Usuarios,
  ): Promise<AjustesDeAcceso> {
    return this.clientAccess.actualizarAjustes(dto, actor);
  }

  @Get('solicitudes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'auditor')
  solicitudes(
    @Query() query: ListarSolicitudesDto,
  ): Promise<{ items: SolicitudDeAcceso[]; total: number }> {
    return this.clientAccess.solicitudes(query);
  }

  @Get('clientes/:id/historial')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'auditor')
  historial(@Param('id', ParseUUIDPipe) id: string): Promise<EventoDeAcceso[]> {
    return this.clientAccess.historial(id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('clientes/:id/conceder')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  conceder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CambiarAccesoDto,
    @GetUser() actor: Usuarios,
  ): Promise<{ estado: EstadoDeAcceso }> {
    return this.clientAccess.cambiarEstado(id, 'conceder', dto, actor);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('clientes/:id/rechazar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  rechazar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CambiarAccesoDto,
    @GetUser() actor: Usuarios,
  ): Promise<{ estado: EstadoDeAcceso }> {
    return this.clientAccess.cambiarEstado(id, 'rechazar', dto, actor);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('clientes/:id/revocar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  revocar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CambiarAccesoDto,
    @GetUser() actor: Usuarios,
  ): Promise<{ estado: EstadoDeAcceso }> {
    return this.clientAccess.cambiarEstado(id, 'revocar', dto, actor);
  }
}
