import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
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
import type { RolConGuia } from './conocimiento/tipos';
import {
  ListarConsultasDto,
  PreguntarDto,
  ValorarConsultaDto,
} from './dto/preguntar.dto';
import { ConsultaAsistentePersonal } from './entities/consulta-asistente-personal.entity';
import { StaffAssistantService } from './staff-assistant.service';
import type {
  GuiaDelRol,
  RespuestaDelAsistente,
} from './staff-assistant.types';

/**
 * Asistente de ayuda del personal. La guia es una lectura abierta tambien al
 * auditor; preguntar a la IA no lo nombra, para que su acceso siga siendo de
 * solo lectura y no necesite una excepcion en el invariante del auditor.
 */
@Controller('staff-assistant')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffAssistantController {
  constructor(private readonly asistente: StaffAssistantService) {}

  @Get('guia')
  @Roles('admin', 'jefe', 'empleada', 'chofer', 'auditor')
  guia(@GetUser() usuario: Usuarios): GuiaDelRol {
    return this.asistente.guia(usuario.rol as RolConGuia);
  }

  @Post('preguntar')
  @HttpCode(200)
  @Roles('admin', 'jefe', 'empleada', 'chofer')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  preguntar(
    @GetUser() usuario: Usuarios,
    @Body() dto: PreguntarDto,
  ): Promise<RespuestaDelAsistente> {
    return this.asistente.preguntar({ id: usuario.id, rol: usuario.rol }, dto);
  }

  @Post('consultas/:id/valoracion')
  @HttpCode(204)
  @Roles('admin', 'jefe', 'empleada', 'chofer')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async valorar(
    @GetUser() usuario: Usuarios,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ValorarConsultaDto,
  ): Promise<void> {
    await this.asistente.valorar(
      { id: usuario.id, rol: usuario.rol },
      id,
      dto.util,
    );
  }

  /** Solo el admin lee el texto de las consultas. */
  @Get('consultas')
  @Roles('admin')
  consultas(
    @Query() query: ListarConsultasDto,
  ): Promise<ConsultaAsistentePersonal[]> {
    return this.asistente.listar(query.limite);
  }
}
