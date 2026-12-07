import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminServiceLifecycleService } from './admin-service-lifecycle.service';
import {
  AdminServiceReasonDto,
  CambiarEstadoFinalDto,
  CorregirExtensionDto,
  CorregirExtraDto,
  CorregirServicioDto,
  HardDeleteServiceDto,
} from './dto/admin-service-control.dto';

@Controller('admin/service-control')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminServiceLifecycleController {
  constructor(private readonly lifecycle: AdminServiceLifecycleService) {}

  @Post(':id/cancel-or-void')
  cancelOrVoid(
    @Param('id') id: string,
    @Body() dto: AdminServiceReasonDto,
    @Req() req: any,
  ) {
    return this.lifecycle.administrativelyCancel(id, req.user, dto.reason);
  }

  @Delete(':id')
  softDelete(
    @Param('id') id: string,
    @Body() dto: AdminServiceReasonDto,
    @Req() req: any,
  ) {
    return this.lifecycle.softDelete(id, req.user, dto.reason);
  }

  @Post(':id/restore')
  restore(
    @Param('id') id: string,
    @Body() dto: AdminServiceReasonDto,
    @Req() req: any,
  ) {
    return this.lifecycle.restore(id, req.user, dto.reason);
  }

  @Post(':id/hard-delete')
  hardDelete(
    @Param('id') id: string,
    @Body() dto: HardDeleteServiceDto,
    @Req() req: any,
  ) {
    return this.lifecycle.hardDelete(
      id,
      req.user,
      dto.reason,
      dto.confirmation,
    );
  }

  @Post(':id/correct')
  @UseGuards(CsrfGuard)
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorregirServicioDto,
    @Req() req: any,
  ) {
    return this.lifecycle.correct(id, req.user, dto);
  }

  @Post(':id/change-final-state')
  @UseGuards(CsrfGuard)
  changeFinalState(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CambiarEstadoFinalDto,
    @Req() req: any,
  ) {
    return this.lifecycle.changeFinalState(id, req.user, dto);
  }

  @Patch(':id/extras/:extraId')
  @UseGuards(CsrfGuard)
  updateExtra(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('extraId', ParseUUIDPipe) extraId: string,
    @Body() dto: CorregirExtraDto,
    @Req() req: any,
  ) {
    return this.lifecycle.updateExtra(id, extraId, req.user, dto);
  }

  @Delete(':id/extras/:extraId')
  @UseGuards(CsrfGuard)
  removeExtra(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('extraId', ParseUUIDPipe) extraId: string,
    @Body() dto: AdminServiceReasonDto,
    @Req() req: any,
  ) {
    return this.lifecycle.removeExtra(id, extraId, req.user, dto.reason);
  }

  @Patch(':id/extensions/:extensionId')
  @UseGuards(CsrfGuard)
  updateExtension(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('extensionId', ParseUUIDPipe) extensionId: string,
    @Body() dto: CorregirExtensionDto,
    @Req() req: any,
  ) {
    return this.lifecycle.updateExtension(id, extensionId, req.user, dto);
  }

  @Delete(':id/extensions/:extensionId')
  @UseGuards(CsrfGuard)
  removeExtension(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('extensionId', ParseUUIDPipe) extensionId: string,
    @Body() dto: AdminServiceReasonDto,
    @Req() req: any,
  ) {
    return this.lifecycle.removeExtension(
      id,
      extensionId,
      req.user,
      dto.reason,
    );
  }
}
