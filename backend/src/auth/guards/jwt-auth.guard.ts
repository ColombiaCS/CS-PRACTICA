import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';
import { AccesoDelCliente } from './acceso-del-cliente';
import { CsrfGuard } from './csrf.guard';
import { SoloLecturaDelAuditor } from './solo-lectura-del-auditor';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly csrfGuard = new CsrfGuard();
  private readonly soloLecturaDelAuditor: SoloLecturaDelAuditor;
  private readonly accesoDelCliente: AccesoDelCliente;

  constructor(reflector: Reflector) {
    super();
    this.soloLecturaDelAuditor = new SoloLecturaDelAuditor(reflector);
    this.accesoDelCliente = new AccesoDelCliente(reflector);
  }

  // Corre despues de autenticar (hace falta `request.user`) y junto al CSRF.
  private despuesDeAutenticar(
    context: ExecutionContext,
    authenticated: boolean,
  ): boolean {
    if (!authenticated) return false;
    this.soloLecturaDelAuditor.verificar(context);
    this.accesoDelCliente.verificar(context);
    return this.csrfGuard.canActivate(context);
  }

  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    const result = super.canActivate(context);
    if (result instanceof Observable) {
      return new Observable<boolean>((subscriber) => {
        result.subscribe({
          next: (authenticated) => {
            try {
              subscriber.next(this.despuesDeAutenticar(context, authenticated));
              subscriber.complete();
            } catch (error) {
              subscriber.error(error);
            }
          },
          error: (error: unknown) => subscriber.error(error),
        });
      });
    }
    return Promise.resolve(result).then((authenticated) =>
      this.despuesDeAutenticar(context, authenticated),
    );
  }
}
