import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ChallengeConditionsService } from './challenge-conditions.service';
import { ChallengesService } from './challenges.service';
import { CreateChallengeDto, MarkConditionDto } from './dto/challenges.dto';

@ApiTags('challenges')
@ApiBearerAuth('jwt')
@Controller('challenges')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'jefe')
export class ChallengesController {
  constructor(
    private readonly challenges: ChallengesService,
    private readonly conditions: ChallengeConditionsService,
  ) {}

  // Antes de ':id': si no, "mine" se tomaria por un uuid. El rol del metodo
  // anula el de clase (RolesGuard usa getAllAndOverride).
  @Get('mine')
  @Roles('empleada', 'chofer')
  mine(@Req() req: any) {
    return this.challenges.misRetos(req.user);
  }

  @Get()
  list(@Req() req: any) {
    return this.challenges.listChallenges(req.user);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.challenges.getChallenge(id, req.user);
  }

  @Post()
  create(@Body() dto: CreateChallengeDto, @Req() req: any) {
    return this.challenges.createChallenge(dto, req.user);
  }

  /** Condiciones del reto y lo que ha cumplido cada participante. */
  @Get(':id/progress')
  async progress(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    // Pasa por getChallenge para reutilizar la comprobacion de alcance del jefe.
    await this.challenges.getChallenge(id, req.user);
    return this.conditions.avance(id);
  }

  @Post(':id/participants/:participantId/unlock')
  @Roles('admin')
  async unlock(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Req() req: any,
  ) {
    await this.conditions.desbloquear(id, participantId, req.user);
    return this.conditions.avance(id);
  }

  @Post(':id/participants/:participantId/conditions/:conditionId')
  @Roles('admin')
  async mark(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Param('conditionId', ParseUUIDPipe) conditionId: string,
    @Body() dto: MarkConditionDto,
    @Req() req: any,
  ) {
    await this.conditions.marcarCondicion(
      id,
      participantId,
      conditionId,
      dto.cumplida !== false,
      req.user,
    );
    return this.conditions.avance(id);
  }

  @Post(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.challenges.cancelChallenge(id, req.user);
  }
}
