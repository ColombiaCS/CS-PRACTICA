import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TelegramVinculoService } from './telegram-vinculo.service';

/**
 * Lo que la modelo hace desde su portal para conectar Telegram.
 *
 * Solo empleadas: es su ubicacion. El chofer y el jefe no comparten por aqui.
 */
@Controller('employee-portal/telegram')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TelegramVinculoController {
  constructor(private readonly vinculos: TelegramVinculoService) {}

  @Get()
  @Roles('empleada')
  estado(@GetUser('id') usuarioId: string) {
    return this.vinculos.estadoDeUsuario(usuarioId);
  }

  /**
   * Genera un codigo de un solo uso. Limitado porque cada llamada invalida el
   * anterior y escribe en la base.
   */
  @Post('codigo')
  @HttpCode(200)
  @Roles('empleada')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  codigo(@GetUser('id') usuarioId: string) {
    return this.vinculos.generarCodigo(usuarioId);
  }

  @Delete()
  @Roles('empleada')
  desvincular(@GetUser('id') usuarioId: string) {
    return this.vinculos.desvincularUsuario(usuarioId);
  }
}

/**
 * El admin desvincula desde la ficha de la modelo: caso tipico, un telefono
 * perdido o un chat que quedo atado a la persona equivocada.
 */
@Controller('employees')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TelegramAdminController {
  constructor(private readonly vinculos: TelegramVinculoService) {}

  @Delete(':id/telegram')
  @Roles('admin')
  desvincular(@Param('id', new ParseUUIDPipe()) empleadaId: string) {
    return this.vinculos.desvincular(empleadaId);
  }
}
