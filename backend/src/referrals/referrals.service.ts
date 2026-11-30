import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomInt } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import {
  cicloCompleto,
  cupoDelCiclo,
  DIAS_DE_VIGENCIA_REFERIDOS,
  generarCodigo,
  normalizarCodigo,
  prefijoDeBeneficio,
  REFERIDOS_POR_CICLO,
} from './reglas-de-referidos';

export type ResultadoDeVinculo = 'vinculado' | 'codigo_invalido' | 'sin_cupo';

export type ResumenDeReferidos = {
  codigo: string;
  cupo: { usados: number; maximo: number; disponibles: number };
  referidos: Array<{
    estado: 'registrado' | 'servicio_cuadrado';
    desde: string;
  }>;
  /** Servicios gratis ya ganados (ciclos completos). */
  premiosGanados: number;
};

export type ReferidosDeUnCliente = {
  /** Cuantos amigos ha referido en total. */
  total: number;
  /** De esos, cuantos ya realizaron su servicio. */
  cuadrados: number;
  /** Los del ciclo en curso, que todavia no cuentan para un premio. */
  enCiclo: number;
  premiosGanados: number;
};

/**
 * Referidos entre clientes.
 *
 * Un cliente comparte su codigo; quien se registra con el queda enlazado a el.
 * Cuando tres referidos de un mismo ciclo terminan su primer servicio, el
 * referidor gana un servicio gratis (un beneficio de `beneficios_cliente`). Un
 * ciclo admite tres referidos y no se abre otro hasta que se premie: es lo que
 * impide acumular amigos que nunca llegan a consumir.
 */
@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** El codigo del cliente; la primera vez que lo pide se le genera. */
  async miCodigo(usuarioId: string): Promise<string> {
    const clienteId = await this.clienteDe(usuarioId);
    return this.codigoDe(clienteId);
  }

  async resumen(usuarioId: string): Promise<ResumenDeReferidos> {
    const clienteId = await this.clienteDe(usuarioId);
    const [codigo, filas, premios] = await Promise.all([
      this.codigoDe(clienteId),
      this.dataSource.query(
        `SELECT estado, created_at AS "desde", recompensa_otorgada_at
           FROM referidos WHERE referidor_id = $1 ORDER BY created_at DESC`,
        [clienteId],
      ) as Promise<
        Array<{
          estado: 'registrado' | 'servicio_cuadrado';
          desde: Date;
          recompensa_otorgada_at: Date | null;
        }>
      >,
      this.premiosGanados(clienteId),
    ]);
    const enCiclo = filas.filter(
      (f) => f.recompensa_otorgada_at === null,
    ).length;
    return {
      codigo,
      cupo: cupoDelCiclo(enCiclo),
      referidos: filas.map((f) => ({
        estado: f.estado,
        desde: f.desde.toISOString(),
      })),
      premiosGanados: premios,
    };
  }

  /** Conteo para la ficha del cliente que ven el admin y el jefe. */
  async deUnCliente(clienteId: string): Promise<ReferidosDeUnCliente> {
    const filas: Array<{
      total: number;
      cuadrados: number;
      en_ciclo: number;
    }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE estado = 'servicio_cuadrado')::int AS cuadrados,
              COUNT(*) FILTER (WHERE recompensa_otorgada_at IS NULL)::int AS en_ciclo
         FROM referidos WHERE referidor_id = $1`,
      [clienteId],
    );
    const fila = filas[0] ?? { total: 0, cuadrados: 0, en_ciclo: 0 };
    return {
      total: fila.total,
      cuadrados: fila.cuadrados,
      enCiclo: fila.en_ciclo,
      premiosGanados: await this.premiosGanados(clienteId),
    };
  }

  /**
   * Enlaza a un cliente recien creado con quien lo refirio, en la misma
   * transaccion del registro. Un codigo malo o sin cupo no impide registrarse:
   * se ignora, porque la cuenta nueva no tiene la culpa.
   */
  async vincular(
    manager: EntityManager,
    referidoId: string,
    codigoCrudo: string,
  ): Promise<ResultadoDeVinculo> {
    const codigo = normalizarCodigo(codigoCrudo);
    if (!codigo) return 'codigo_invalido';
    const referidores: Array<{ id: string }> = await manager.query(
      `SELECT id FROM clientes WHERE codigo_referido = $1 FOR UPDATE`,
      [codigo],
    );
    const referidorId = referidores[0]?.id;
    if (!referidorId || referidorId === referidoId) return 'codigo_invalido';

    const enCiclo: Array<{ total: number }> = await manager.query(
      `SELECT COUNT(*)::int AS total FROM referidos
        WHERE referidor_id = $1 AND recompensa_otorgada_at IS NULL`,
      [referidorId],
    );
    if (cupoDelCiclo(enCiclo[0]?.total ?? 0).disponibles === 0) {
      return 'sin_cupo';
    }
    await manager.query(
      `INSERT INTO referidos (referidor_id, referido_id)
       VALUES ($1, $2) ON CONFLICT (referido_id) DO NOTHING`,
      [referidorId, referidoId],
    );
    return 'vinculado';
  }

  /**
   * Un servicio termino: si su cliente fue referido y es su primer servicio
   * cumplido, el referido cuenta. Con el tercero del ciclo se otorga el premio.
   * Nunca lanza: es accesorio del cierre del servicio.
   */
  async alFinalizarServicio(
    clienteId: string | null | undefined,
    servicioId: string,
  ): Promise<void> {
    if (!clienteId) return;
    try {
      await this.dataSource.transaction(async (manager) => {
        const marcados: Array<{ referidor_id: string }> = await manager.query(
          `UPDATE referidos
              SET estado = 'servicio_cuadrado', servicio_id = $2, cuadrado_at = now()
            WHERE referido_id = $1 AND estado = 'registrado'
        RETURNING referidor_id`,
          [clienteId, servicioId],
        );
        const referidorId = marcados[0]?.referidor_id;
        if (!referidorId) return;
        await this.premiarSiCorresponde(manager, referidorId);
      });
    } catch (error) {
      this.logger.error(
        `No se pudo contar el referido del servicio ${servicioId}: ${describeError(error)}`,
      );
    }
  }

  private async premiarSiCorresponde(
    manager: EntityManager,
    referidorId: string,
  ): Promise<void> {
    // La fila del referidor se bloquea: dos referidos que cierran a la vez no
    // pueden premiar dos veces el mismo ciclo.
    await manager.query(`SELECT id FROM clientes WHERE id = $1 FOR UPDATE`, [
      referidorId,
    ]);
    const listos: Array<{ id: string }> = await manager.query(
      `SELECT id FROM referidos
        WHERE referidor_id = $1 AND estado = 'servicio_cuadrado'
          AND recompensa_otorgada_at IS NULL
        ORDER BY cuadrado_at LIMIT $2`,
      [referidorId, REFERIDOS_POR_CICLO],
    );
    if (!cicloCompleto(listos.length)) return;

    await manager.query(
      `UPDATE referidos SET recompensa_otorgada_at = now()
        WHERE id = ANY($1::uuid[])`,
      [listos.map((fila) => fila.id)],
    );
    const premiados: Array<{ total: number }> = await manager.query(
      `SELECT COUNT(*)::int AS total FROM referidos
        WHERE referidor_id = $1 AND recompensa_otorgada_at IS NOT NULL`,
      [referidorId],
    );
    const ciclo = Math.floor((premiados[0]?.total ?? 0) / REFERIDOS_POR_CICLO);
    await manager.query(
      `INSERT INTO beneficios_cliente (cliente_id, tipo, porcentaje, caduca_at)
       VALUES ($1, $2, 100, now() + ($3::int * interval '1 day'))
       ON CONFLICT (cliente_id, tipo) DO NOTHING`,
      [
        referidorId,
        `${prefijoDeBeneficio}${ciclo}`,
        DIAS_DE_VIGENCIA_REFERIDOS,
      ],
    );
  }

  private async premiosGanados(clienteId: string): Promise<number> {
    const filas: Array<{ total: number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM referidos
        WHERE referidor_id = $1 AND recompensa_otorgada_at IS NOT NULL`,
      [clienteId],
    );
    return Math.floor((filas[0]?.total ?? 0) / REFERIDOS_POR_CICLO);
  }

  private async codigoDe(clienteId: string): Promise<string> {
    const actual: Array<{ codigo_referido: string | null }> =
      await this.dataSource.query(
        `SELECT codigo_referido FROM clientes WHERE id = $1`,
        [clienteId],
      );
    if (actual[0]?.codigo_referido) return actual[0].codigo_referido;

    // Un choque con el indice unico es rarisimo con 31^8 combinaciones; se
    // reintenta unas pocas veces antes de rendirse.
    for (let intento = 0; intento < 5; intento++) {
      const candidato = generarCodigo((n) => randomInt(0, n));
      try {
        const filas: Array<{ codigo_referido: string }> =
          await this.dataSource.query(
            `UPDATE clientes SET codigo_referido = $2
              WHERE id = $1 AND codigo_referido IS NULL
          RETURNING codigo_referido`,
            [clienteId, candidato],
          );
        if (filas[0]) return filas[0].codigo_referido;
        // Otra peticion se le adelanto: se lee el que quedo.
        const ahora: Array<{ codigo_referido: string }> =
          await this.dataSource.query(
            `SELECT codigo_referido FROM clientes WHERE id = $1`,
            [clienteId],
          );
        if (ahora[0]?.codigo_referido) return ahora[0].codigo_referido;
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error;
      }
    }
    throw new Error('No se pudo generar un código de referido único');
  }

  private async clienteDe(usuarioId: string): Promise<string> {
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM clientes WHERE usuario_id = $1`,
      [usuarioId],
    );
    if (!filas[0]) throw new NotFoundException('Cuenta no encontrada');
    return filas[0].id;
  }
}
