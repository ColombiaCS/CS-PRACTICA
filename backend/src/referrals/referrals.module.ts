import { Module } from '@nestjs/common';
import { ReferralsController } from './referrals.controller';
import { ReferralsService } from './referrals.service';

/**
 * No depende de ningun otro modulo de dominio a proposito: lo importan el
 * registro de clientes y el cierre de servicios, y solo necesita la base.
 */
@Module({
  controllers: [ReferralsController],
  providers: [ReferralsService],
  exports: [ReferralsService],
})
export class ReferralsModule {}
