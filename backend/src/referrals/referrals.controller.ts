import { Controller, Get, UseGuards } from '@nestjs/common';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Usuarios } from '../users/entities/user.entity';
import { ReferralsService, ResumenDeReferidos } from './referrals.service';

/** Lo que el cliente ve de sus referidos: su codigo, su cupo y su progreso. */
@Controller('referrals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('cliente')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  @Get('me')
  resumen(@GetUser() actor: Usuarios): Promise<ResumenDeReferidos> {
    return this.referrals.resumen(actor.id);
  }
}
