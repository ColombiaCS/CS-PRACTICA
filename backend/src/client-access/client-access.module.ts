import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Clientes } from '../clients/entities/client.entity';
import { Usuarios } from '../users/entities/user.entity';
import { ClientAccessController } from './client-access.controller';
import { ClientAccessScheduler } from './client-access.scheduler';
import { ClientAccessService } from './client-access.service';
import { AccesoDeCliente } from './entities/client-access-log.entity';
import { AjustesDeAccesoCliente } from './entities/client-access-settings.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AjustesDeAccesoCliente,
      AccesoDeCliente,
      Clientes,
      Usuarios,
    ]),
  ],
  controllers: [ClientAccessController],
  providers: [ClientAccessService, ClientAccessScheduler],
  exports: [ClientAccessService],
})
export class ClientAccessModule {}
