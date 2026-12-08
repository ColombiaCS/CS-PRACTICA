import { Module } from '@nestjs/common';
import { UploadModule } from '../upload/upload.module';
import { StaffDepartureService } from './staff-departure.service';

/**
 * Aparte de `UsersModule`, `EmployeesModule` y `DriversModule` a proposito: las
 * tres rutas de borrado (`/users`, `/employees`, `/drivers`) terminan aqui, y
 * si el servicio viviera en una de ellas las otras dos tendrian que importarla
 * y heredarian sus ciclos de dependencias.
 */
@Module({
  imports: [UploadModule],
  providers: [StaffDepartureService],
  exports: [StaffDepartureService],
})
export class StaffDepartureModule {}
