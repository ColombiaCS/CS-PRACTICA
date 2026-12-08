import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ESTADOS_DE_LA_BANDEJA,
  ReceiptAuthorizationsService,
  type EstadoDeLaBandeja,
} from './receipt-authorizations.service';

export class ListReceiptAuthorizationsQueryDto {
  @ApiPropertyOptional({ enum: ESTADOS_DE_LA_BANDEJA })
  @IsOptional()
  @IsIn(ESTADOS_DE_LA_BANDEJA)
  estado?: EstadoDeLaBandeja;
}

/**
 * Solo lectura: autorizar o rechazar un comprobante se hace con las rutas que
 * ya existen (`PATCH /services/receipts/:id/confirm-cep` y `.../mark`), que
 * ya admiten al jefe acotado a sus modelos. El auditor solo lee.
 */
@Controller('receipt-authorizations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReceiptAuthorizationsController {
  constructor(private readonly autorizaciones: ReceiptAuthorizationsService) {}

  @Get()
  @Roles('admin', 'jefe', 'auditor')
  listar(@Req() req: any, @Query() query: ListReceiptAuthorizationsQueryDto) {
    return this.autorizaciones.listar(req.user, query.estado);
  }
}
