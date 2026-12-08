import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { SinExigirAccesoDeCliente } from '../auth/decorators/sin-exigir-acceso-de-cliente.decorator';
import { SesionActual } from '../auth/decorators/sesion-actual.decorator';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Usuarios } from '../users/entities/user.entity';
import {
  ClientAccountsService,
  PerfilDelCliente,
} from './client-accounts.service';
import { ChangeClientPasswordDto } from './dto/change-client-password.dto';
import { UpdatePhoneDto, VerifyPhoneDto } from './dto/phone.dto';
import { UpdateClientProfileDto } from './dto/update-client-profile.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import {
  EstadoDelTelefono,
  TelefonoDelClienteService,
} from './telefono-del-cliente.service';

/**
 * El registro vive en `AuthController` (`POST /auth/register`) porque abre
 * sesion y las cookies se emiten alli. Aqui queda lo que hace la cuenta ya
 * creada.
 *
 * Todo el controller queda abierto al cliente sin acceso concedido: es donde
 * ve el estado de su solicitud y donde verifica su telefono y su correo.
 */
@Controller('client-accounts')
@SinExigirAccesoDeCliente()
export class ClientAccountsController {
  constructor(
    private readonly clientAccountsService: ClientAccountsService,
    private readonly telefonoDelCliente: TelefonoDelClienteService,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('cliente')
  me(@GetUser() actor: Usuarios) {
    return this.clientAccountsService.me(actor.id);
  }

  @Get('me/perfil')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('cliente')
  perfil(@GetUser() actor: Usuarios): Promise<PerfilDelCliente> {
    return this.clientAccountsService.perfil(actor.id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch('me')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  actualizar(
    @GetUser() actor: Usuarios,
    @Body() dto: UpdateClientProfileDto,
  ): Promise<{ nombre: string }> {
    return this.clientAccountsService.actualizarNombre(actor.id, dto.nombre);
  }

  // `@SesionActual()` depende de que JwtAuthGuard ya haya verificado el token.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('me/password')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cambiarPassword(
    @GetUser() actor: Usuarios,
    @SesionActual() sesion: SesionActual,
    @Body() dto: ChangeClientPasswordDto,
  ): Promise<void> {
    await this.clientAccountsService.cambiarPassword(actor.id, sesion, dto);
  }

  @Get('me/phone')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('cliente')
  estadoDelTelefono(@GetUser() actor: Usuarios): Promise<EstadoDelTelefono> {
    return this.telefonoDelCliente.estado(actor.id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Patch('me/phone')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  cambiarTelefono(
    @GetUser() actor: Usuarios,
    @Body() dto: UpdatePhoneDto,
  ): Promise<EstadoDelTelefono> {
    return this.telefonoDelCliente.cambiar(actor.id, dto.telefono);
  }

  // Cada SMS cuesta dinero: el tope de aquí se suma al cooldown y al límite
  // diario del servicio.
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('me/phone/send-code')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  @HttpCode(HttpStatus.NO_CONTENT)
  async enviarCodigoDelTelefono(@GetUser() actor: Usuarios): Promise<void> {
    await this.telefonoDelCliente.enviarCodigo(actor.id);
  }

  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('me/phone/verify')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verificarTelefono(
    @GetUser() actor: Usuarios,
    @Body() dto: VerifyPhoneDto,
  ): Promise<void> {
    await this.telefonoDelCliente.verificar(actor.id, dto.codigo);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    await this.clientAccountsService.verify(dto.token);
  }

  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @Post('resend-verification')
  @UseGuards(JwtAuthGuard, RolesGuard, CsrfGuard)
  @Roles('cliente')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(@GetUser() actor: Usuarios): Promise<void> {
    await this.clientAccountsService.resend(actor.id);
  }
}
