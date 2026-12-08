import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ListDuplicatesQueryDto,
  ResolveDuplicateDto,
} from './dto/resolve-duplicate.dto';
import { ReceiptDuplicatesService } from './receipt-duplicates.service';

/**
 * Bloquear o sancionar al cliente no vive aqui: la pantalla de accion usa
 * `POST /clients/:id/bloqueo`, que ya existe para jefe y admin.
 */
@Controller('receipt-duplicates')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReceiptDuplicatesController {
  constructor(private readonly duplicados: ReceiptDuplicatesService) {}

  @Get()
  @Roles('admin', 'jefe', 'auditor')
  listar(@Req() req: any, @Query() query: ListDuplicatesQueryDto) {
    return this.duplicados.listar(req.user, query);
  }

  @Get(':id')
  @Roles('admin', 'jefe', 'auditor')
  detalle(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.duplicados.detalle(id, req.user);
  }

  @Post(':id/aprobar')
  @Roles('admin', 'jefe')
  aprobar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDuplicateDto,
    @Req() req: any,
  ) {
    return this.duplicados.resolver(id, req.user, 'aprobado', dto.nota);
  }

  @Post(':id/descartar')
  @Roles('admin', 'jefe')
  descartar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDuplicateDto,
    @Req() req: any,
  ) {
    return this.duplicados.resolver(id, req.user, 'descartado', dto.nota);
  }
}
