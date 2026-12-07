import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { metrosEntre } from '../common/geo';
import { Choferes } from '../drivers/entities/driver.entity';
import { Empleadas } from '../employees/entities/employee.entity';
import { RealtimeEventsService } from '../realtime/realtime.service';

/** Quien esta detras de una posicion: la persona operativa, no su usuario. */
type Sujeto = { rol: 'chofer' | 'empleada'; id: string; nombre: string };

/** Lo ultimo que se guardo de alguien, para no escribir en cada latido. */
type UltimaUbicacion = Sujeto & {
  lat: number;
  lng: number;
  guardadoEn: number;
};

/**
 * Cada cuanto se escribe como mucho, y cuanto hay que moverse para escribir
 * antes de que pase ese rato.
 *
 * Frenan la escritura de un telefono quieto sobre una fila que ademas se lee
 * en el reparto por cercania.
 */
const MINIMO_ENTRE_ESCRITURAS_MS = 60 * 1000;
const METROS_QUE_SALTAN_LA_ESPERA = 50;

/**
 * Donde estan las modelos y los choferes.
 *
 * Los portales son aplicaciones instaladas en el telefono y mandan la posicion
 * ellos: sin ella el mapa del jefe se queda con la ultima posicion escrita a
 * mano y el reparto por cercania elige sobre datos viejos.
 */
@Injectable()
export class LocationsService {
  private readonly logger = new Logger(LocationsService.name);

  /*
   * Cache por usuario. Es local a la replica y se puede perder sin consecuencia:
   * lo peor que pasa es una escritura de mas. Por eso no vive en Redis ni en la
   * base, que serian mas caros que el problema que resuelven.
   */
  private readonly ultimas = new Map<string, UltimaUbicacion>();

  constructor(
    @InjectRepository(Choferes)
    private readonly choferes: Repository<Choferes>,
    @InjectRepository(Empleadas)
    private readonly empleadas: Repository<Empleadas>,
    private readonly realtime: RealtimeEventsService,
  ) {}

  /**
   * Anota donde esta quien manda la peticion.
   *
   * Devuelve si llego a escribirse en base: quien llama puede querer saber que
   * su latido no hizo nada, y sobre todo hace visible en las pruebas que la
   * espera entre escrituras funciona.
   */
  async registrar(
    usuarioId: string,
    lat: number,
    lng: number,
  ): Promise<{ guardada: boolean }> {
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      throw new BadRequestException('Coordenadas fuera de rango');
    }

    const sujeto = await this.sujetoDe(usuarioId);
    if (!sujeto) {
      // Un jefe o un admin con el portal abierto no tiene donde anotarse. No es
      // un error suyo: simplemente no hay nada que guardar.
      return { guardada: false };
    }
    return this.registrarSujeto(usuarioId, sujeto, lat, lng);
  }

  /**
   * Anota la posicion que una modelo comparte por Telegram.
   *
   * Pasa por el mismo camino que la del portal --`ultima_ubicacion_at`, la
   * espera de 60 s o 50 m, el historial y el evento al mapa del jefe-- para que
   * el reparto y el mapa no distingan por donde llego. La clave de la cache
   * lleva el chat y no el usuario, para que las dos vias no se pisen entre si.
   *
   * No comprueba la jornada: la posicion se guarda siempre y es el aviso el que
   * decide cuando importa.
   */
  async registrarEmpleadaPorTelegram(
    empleadaId: string,
    lat: number,
    lng: number,
    chatId: string,
  ): Promise<{ guardada: boolean }> {
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      throw new BadRequestException('Coordenadas fuera de rango');
    }

    const empleada = await this.empleadas.findOne({
      where: { id: empleadaId },
      select: { id: true, nombreArtistico: true },
    });
    if (!empleada) return { guardada: false };

    // Si el chat cambio de modelo, el rastro de la anterior no debe decidir a
    // quien se le escribe la posicion.
    const clave = `tg:${chatId}`;
    const previa = this.ultimas.get(clave);
    if (previa && previa.id !== empleada.id) this.ultimas.delete(clave);

    return this.registrarSujeto(
      clave,
      { rol: 'empleada', id: empleada.id, nombre: empleada.nombreArtistico },
      lat,
      lng,
    );
  }

  /**
   * El registro en si, ya sabiendo de quien es la posicion.
   *
   * La clave de la cache la pone quien llama --el id de usuario, o el chat con
   * un prefijo-- para que las dos vias no se pisen si alguien usa las dos.
   */
  private async registrarSujeto(
    clave: string,
    sujeto: Sujeto,
    lat: number,
    lng: number,
  ): Promise<{ guardada: boolean }> {
    const ahora = Date.now();
    const previa = this.ultimas.get(clave);

    if (previa) {
      const desdeLaUltima = ahora - previa.guardadoEn;
      const metros = metrosEntre(previa.lat, previa.lng, lat, lng);
      /*
       * Un telefono quieto manda su posicion cada pocos segundos. Sin esta
       * espera, cada modelo en jornada seria un UPDATE por segundo sobre una
       * fila que ademas se lee en el reparto por cercania.
       */
      if (
        desdeLaUltima < MINIMO_ENTRE_ESCRITURAS_MS &&
        metros < METROS_QUE_SALTAN_LA_ESPERA
      ) {
        /*
         * La espera vale para la base, no para el mapa. Quien lo mira quiere
         * ver moverse el punto ahora, y publicar un evento no cuesta una
         * escritura; lo que se guarda puede ir hasta un minuto por detras.
         */
        this.publicar(previa.rol, previa.id, lat, lng);
        this.ultimas.set(clave, { ...previa, lat, lng });
        return { guardada: false };
      }
      await this.escribir(previa.rol, previa.id, lat, lng);
      this.ultimas.set(clave, { ...previa, lat, lng, guardadoEn: ahora });
      return { guardada: true };
    }

    await this.escribir(sujeto.rol, sujeto.id, lat, lng);
    this.ultimas.set(clave, { ...sujeto, lat, lng, guardadoEn: ahora });
    return { guardada: true };
  }

  /** Quien es esta persona en el mapa: una modelo, un chofer, o nadie. */
  private async sujetoDe(usuarioId: string): Promise<Sujeto | null> {
    const chofer = await this.choferes.findOne({
      where: { usuarioId },
      select: { id: true, nombre: true },
    });
    if (chofer) return { rol: 'chofer', id: chofer.id, nombre: chofer.nombre };

    const empleada = await this.empleadas.findOne({
      where: { usuarioId },
      select: { id: true, nombreArtistico: true },
    });
    if (empleada) {
      return {
        rol: 'empleada',
        id: empleada.id,
        nombre: empleada.nombreArtistico,
      };
    }

    return null;
  }

  /**
   * Guarda la posicion y la publica en el mapa del jefe.
   *
   * El evento sale con el mismo nombre de siempre: asi el mapa no tiene que saber por donde llego la posicion.
   */
  private async escribir(
    rol: 'chofer' | 'empleada',
    id: string,
    lat: number,
    lng: number,
  ): Promise<void> {
    const campos = {
      ubicacionLat: lat,
      ubicacionLng: lng,
      ultimaUbicacionAt: new Date(),
    };

    if (rol === 'chofer') {
      await this.choferes.update(id, campos);
    } else {
      await this.empleadas.update(id, campos);
    }
    this.publicar(rol, id, lat, lng);
  }

  /**
   * Publica la posicion en el mapa del jefe.
   *
   * El nombre del evento es el de siempre: asi el mapa no tiene que saber por donde llego la posicion.
   */
  private publicar(
    rol: 'chofer' | 'empleada',
    id: string,
    lat: number,
    lng: number,
  ): void {
    this.realtime.emitToJefes(
      rol === 'chofer'
        ? { type: 'DRIVER_LOCATION_UPDATE', choferId: id, lat, lng }
        : { type: 'EMPLOYEE_LOCATION_UPDATE', empleadaId: id, lat, lng },
    );
  }
}
