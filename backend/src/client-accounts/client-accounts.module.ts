import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthSession } from '../auth/entities/auth-session.entity';
import { Clientes } from '../clients/entities/client.entity';
import { ReferralsModule } from '../referrals/referrals.module';
import { Usuarios } from '../users/entities/user.entity';
import { ClientAccountsController } from './client-accounts.controller';
import { ClientAccountsService } from './client-accounts.service';
import { VerificacionCorreo } from './entities/email-verification.entity';
import { VerificacionTelefono } from './entities/phone-verification.entity';
import { NivelDelClienteService } from './nivel-del-cliente.service';
import { TelefonoDelClienteService } from './telefono-del-cliente.service';

@Module({
  imports: [
    ReferralsModule,
    TypeOrmModule.forFeature([
      Usuarios,
      Clientes,
      VerificacionCorreo,
      VerificacionTelefono,
      AuthSession,
    ]),
  ],
  controllers: [ClientAccountsController],
  providers: [
    ClientAccountsService,
    NivelDelClienteService,
    TelefonoDelClienteService,
  ],
  exports: [ClientAccountsService, TelefonoDelClienteService],
})
export class ClientAccountsModule {}
