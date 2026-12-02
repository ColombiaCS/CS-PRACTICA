import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export const Roles = (
  ...roles: ('jefe' | 'empleada' | 'chofer' | 'admin' | 'cliente' | 'auditor')[]
) => SetMetadata(ROLES_KEY, roles);
