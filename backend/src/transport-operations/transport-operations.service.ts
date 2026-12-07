import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SavePresetLocationDto,
  SaveZoneDto,
} from './dto/transport-operation.dto';
import { ZonaTarifa } from './entities/zona-tarifa.entity';
import {
  seleccionarPorCercania,
  type CargoDeTransporte,
  type FilaDeLugarCercano,
} from './cobro-por-cercania';
import { buscarZona, type ZonaDeTarifa } from './zona-de-tarifa';
import { PresetServiceLocation } from './entities/preset-service-location.entity';
import { TransportSetting } from './entities/transport-setting.entity';

/**
 * Cuanto vale la copia en memoria de la configuracion de transporte.
 *
 * Estos dos datos —las ubicaciones activas y el cargo por salir de zona— los
 * consulta CADA mensaje de CADA conversacion con la IA para armar el prompt, y
 * los cambia un jefe de higos a brevas. Sin la copia eran tres consultas por
 * mensaje, que con varias conversaciones a la vez es de lo que primero agota el
 * pool de conexiones.
 */
const CACHE_TTL_MS = 60_000;

/** El unico sitio donde se atiende, con su centro y su radio. */
export interface CoverageArea {
  ciudad: string;
  centroLat: number;
  centroLng: number;
  radioKm: number;
}

@Injectable()
export class TransportOperationsService {
  private locationsCache?: { at: number; value: PresetServiceLocation[] };
  private feeCache?: { at: number; value: number };
  private coverageCache?: { at: number; value: CoverageArea };
  private zonesCache?: { at: number; value: ZonaDeTarifa[] };
  private readonly logger = new Logger(TransportOperationsService.name);

  constructor(
    @InjectRepository(TransportSetting)
    private readonly settings: Repository<TransportSetting>,
    @InjectRepository(PresetServiceLocation)
    private readonly locations: Repository<PresetServiceLocation>,
    @InjectRepository(ZonaTarifa)
    private readonly zonas: Repository<ZonaTarifa>,
  ) {}

  /** Tira las copias en memoria tras cualquier escritura. */
  private invalidateCache(): void {
    this.locationsCache = undefined;
    this.feeCache = undefined;
    this.coverageCache = undefined;
    this.zonesCache = undefined;
  }

  async getConfiguration() {
    const setting = await this.settings.findOneByOrFail({ id: 1 });
    return {
      ...setting,
      locations: await this.locations.find({
        order: { sortOrder: 'ASC', name: 'ASC' },
      }),
    };
  }

  async activeLocations(): Promise<PresetServiceLocation[]> {
    const cached = this.locationsCache;
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

    const value = await this.locations.find({
      where: { active: true, vetoed: false },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
    this.locationsCache = { at: Date.now(), value };
    return value;
  }

  /**
   * El lugar al que se puede mandar un servicio, o un 400 que dice por que no.
   *
   * Lee de la base y no del cache: un veto recien puesto tiene que cortar la
   * reserva en el acto, no cuando caduque la copia en memoria.
   */
  async lugarElegible(id: string): Promise<PresetServiceLocation> {
    const lugar = await this.locations.findOneBy({ id });
    if (!lugar) {
      throw new BadRequestException('Ese lugar no existe.');
    }
    if (lugar.vetoed) {
      throw new BadRequestException(
        `${lugar.name} está vetado: no se envían servicios a ese lugar.`,
      );
    }
    if (!lugar.active) {
      throw new BadRequestException(
        `${lugar.name} ya no está disponible para nuevas reservas.`,
      );
    }
    return lugar;
  }

  /**
   * Solo el cargo por ubicacion externa, que es lo unico que el prompt de la
   * modelo necesita de la configuracion. `getConfiguration()` traia ademas
   * TODAS las ubicaciones, activas o no, para tirarlas acto seguido.
   */
  async externalLocationFee(): Promise<number> {
    const cached = this.feeCache;
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

    const setting = await this.settings.findOne({
      where: { id: 1 },
      select: { id: true, externalLocationFee: true },
    });
    const value = Number(setting?.externalLocationFee ?? 0);
    this.feeCache = { at: Date.now(), value };
    return value;
  }

  /**
   * Cargo de traslado de una ubicacion a partir de sus coordenadas.
   *
   * Orden de prioridad: un lugar registrado activo y no vetado en cuyo radio
   * cae el punto (se cobra su `transport_charge`, como si el cliente fuera a
   * ese lugar), luego la zona con precio, y al final el cargo fijo externo. Con
   * la tabla de zonas vacia y sin lugares cerca siempre es el cargo fijo. El
   * chofer cobra por el viaje lo mismo que un lugar de la lista (ver
   * `driverPayoutFor`), asi que la cercania tambien fija su pago.
   *
   * Si el punto cae en el radio de un lugar VETADO sin que haya uno activo mas
   * cerca, el precio es el de siempre (zona o cargo fijo) y se devuelve
   * `cercaDeVetado`: decide un jefe, no esta funcion.
   */
  async cargoDeTransporte(
    lat: number,
    lng: number,
  ): Promise<CargoDeTransporte> {
    const cercania = await this.lugaresCercanos(lat, lng);
    if (cercania.lugar) {
      const { cargo, ...lugar } = cercania.lugar;
      return { precio: cargo, zona: null, lugar, cercaDeVetado: null };
    }
    const zona = buscarZona(await this.activeZones(), lat, lng);
    if (zona) {
      return {
        precio: zona.precio,
        zona: zona.nombre,
        lugar: null,
        cercaDeVetado: cercania.cercaDeVetado,
      };
    }
    return {
      precio: await this.externalLocationFee(),
      zona: null,
      lugar: null,
      cercaDeVetado: cercania.cercaDeVetado,
    };
  }

  /**
   * Lee de la base sin cache: un veto o un radio recien cambiados tienen que
   * aplicar en el acto, y la consulta es una sola pasada sobre una tabla de
   * decenas de filas. Si la consulta falla se cobra como siempre y se avisa en
   * el log: perder la cercania cobra de mas o de menos un servicio, pero no
   * debe tumbar la reserva.
   */
  private async lugaresCercanos(lat: number, lng: number) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return seleccionarPorCercania([]);
    }
    try {
      const filas: FilaDeLugarCercano[] = await this.locations.query(
        'SELECT * FROM lugares_cercanos($1, $2)',
        [lat, lng],
      );
      return seleccionarPorCercania(filas);
    } catch (error) {
      this.logger.error(
        `No se pudo medir la cercania a los lugares registrados: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return seleccionarPorCercania([]);
    }
  }

  private async activeZones(): Promise<ZonaDeTarifa[]> {
    const cached = this.zonesCache;
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
    const filas = await this.zonas.find({ where: { activa: true } });
    const value = filas.map((fila) => ({
      id: fila.id,
      nombre: fila.nombre,
      centroLat: Number(fila.centroLat),
      centroLng: Number(fila.centroLng),
      radioM: fila.radioM,
      precio: Number(fila.precio),
      prioridad: fila.prioridad,
    }));
    this.zonesCache = { at: Date.now(), value };
    return value;
  }

  listZones(): Promise<ZonaTarifa[]> {
    return this.zonas.find({ order: { nombre: 'ASC' } });
  }

  async createZone(dto: SaveZoneDto): Promise<ZonaTarifa> {
    const zona = await this.zonas.save(this.zonas.create(this.aZona(dto)));
    this.invalidateCache();
    return zona;
  }

  async updateZone(id: string, dto: SaveZoneDto): Promise<ZonaTarifa> {
    const zona = await this.zonas.findOneBy({ id });
    if (!zona) throw new NotFoundException('Zona no encontrada');
    Object.assign(zona, this.aZona(dto), { updatedAt: new Date() });
    await this.zonas.save(zona);
    this.invalidateCache();
    return zona;
  }

  async removeZone(id: string): Promise<void> {
    const resultado = await this.zonas.delete({ id });
    if (!resultado.affected) throw new NotFoundException('Zona no encontrada');
    this.invalidateCache();
  }

  /** Crea las zonas nuevas y actualiza las que ya existen con ese nombre. */
  async importZones(
    zonas: SaveZoneDto[],
  ): Promise<{ creadas: number; actualizadas: number }> {
    const nombres = new Set<string>();
    for (const zona of zonas) {
      const clave = zona.nombre.trim().toLowerCase();
      if (nombres.has(clave)) {
        throw new BadRequestException(
          `La zona "${zona.nombre}" aparece más de una vez en la lista`,
        );
      }
      nombres.add(clave);
    }
    const existentes = await this.zonas.find();
    const porNombre = new Map(
      existentes.map((zona) => [zona.nombre.trim().toLowerCase(), zona]),
    );
    let creadas = 0;
    let actualizadas = 0;
    await this.zonas.manager.transaction(async (manager) => {
      for (const dto of zonas) {
        const previa = porNombre.get(dto.nombre.trim().toLowerCase());
        if (previa) {
          Object.assign(previa, this.aZona(dto), { updatedAt: new Date() });
          await manager.save(ZonaTarifa, previa);
          actualizadas += 1;
        } else {
          await manager.save(ZonaTarifa, this.zonas.create(this.aZona(dto)));
          creadas += 1;
        }
      }
    });
    this.invalidateCache();
    return { creadas, actualizadas };
  }

  private aZona(dto: SaveZoneDto): Partial<ZonaTarifa> {
    return {
      nombre: dto.nombre.trim(),
      centroLat: dto.centroLat,
      centroLng: dto.centroLng,
      radioM: dto.radioM,
      precio: dto.precio,
      prioridad: dto.prioridad ?? 0,
      activa: dto.activa ?? true,
    };
  }

  /**
   * El area que se atiende. `null` significa "no se pudo saber", nunca "no hay
   * limite": la diferencia importa porque quien pregunta decide con ella.
   *
   * Devolver `null` ante una fila ausente o un radio absurdo deja pasar el pin.
   * Es a proposito: un corte de base rechazando ubicaciones perderia clientes
   * buenos para siempre, mientras que un servicio fuera de zona que se cuele
   * todavia tiene que pasar por la aceptacion de un jefe, que lo vera. El error
   * se registra para que no quede en silencio.
   */
  async coverageArea(): Promise<CoverageArea | null> {
    const cached = this.coverageCache;
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

    const setting = await this.settings.findOne({
      where: { id: 1 },
      select: {
        id: true,
        coverageCity: true,
        coverageCenterLat: true,
        coverageCenterLng: true,
        coverageRadiusKm: true,
      },
    });
    if (!setting) return null;

    const value: CoverageArea = {
      ciudad: setting.coverageCity,
      centroLat: Number(setting.coverageCenterLat),
      centroLng: Number(setting.coverageCenterLng),
      radioKm: Number(setting.coverageRadiusKm),
    };
    if (
      !Number.isFinite(value.centroLat) ||
      !Number.isFinite(value.centroLng) ||
      !Number.isFinite(value.radioKm) ||
      value.radioKm <= 0
    ) {
      return null;
    }

    this.coverageCache = { at: Date.now(), value };
    return value;
  }

  /**
   * Cambia el área que se atiende.
   *
   * Se registra en el log a proposito, y con los valores viejos y nuevos: es
   * el ajuste que decide en silencio a que clientes se les rechaza el pin, y si
   * alguien lo mueve por error nadie se entera mirando los servicios --lo que
   * se ve es que dejan de entrar, que es justo lo que no deja rastro--.
   */
  async updateCoverage(area: CoverageArea, actorId: string) {
    const anterior = await this.coverageArea();
    await this.settings.update(1, {
      coverageCity: area.ciudad,
      coverageCenterLat: area.centroLat,
      coverageCenterLng: area.centroLng,
      coverageRadiusKm: area.radioKm,
      updatedByUserId: actorId,
      updatedAt: new Date(),
    });
    this.invalidateCache();
    this.logger.log(
      `Área de cobertura actualizada por ${actorId}: ` +
        `${anterior ? `${anterior.ciudad} ${anterior.radioKm} km` : 'sin configurar'} → ` +
        `${area.ciudad} ${area.radioKm} km (${area.centroLat}, ${area.centroLng}).`,
    );
    return this.settings.findOneByOrFail({ id: 1 });
  }

  async updateFee(externalLocationFee: number, actorId: string) {
    await this.settings.update(1, {
      externalLocationFee,
      updatedByUserId: actorId,
      updatedAt: new Date(),
    });
    this.invalidateCache();
    return this.settings.findOneByOrFail({ id: 1 });
  }

  async createLocation(dto: SavePresetLocationDto) {
    const created = await this.locations.save(this.locations.create(dto));
    this.invalidateCache();
    return created;
  }

  async updateLocation(id: string, dto: SavePresetLocationDto) {
    const current = await this.locations.findOneBy({ id });
    if (!current) throw new NotFoundException('Ubicación no encontrada');
    const saved = await this.locations.save({
      ...current,
      ...dto,
      updatedAt: new Date(),
    });
    this.invalidateCache();
    return saved;
  }

  async vetarLugar(id: string, motivo: string, actorId: string) {
    const lugar = await this.locations.findOneBy({ id });
    if (!lugar) throw new NotFoundException('Ubicación no encontrada');
    const saved = await this.locations.save({
      ...lugar,
      vetoed: true,
      vetoedReason: motivo.trim(),
      vetoedAt: new Date(),
      updatedAt: new Date(),
    });
    this.invalidateCache();
    // No hay bitacora de configuracion; la fila guarda motivo y fecha y el log
    // deja quien lo hizo.
    this.logger.warn(`Lugar ${lugar.name} (${id}) vetado por ${actorId}.`);
    return saved;
  }

  async quitarVetoDeLugar(id: string, motivo: string, actorId: string) {
    const lugar = await this.locations.findOneBy({ id });
    if (!lugar) throw new NotFoundException('Ubicación no encontrada');
    const saved = await this.locations.save({
      ...lugar,
      vetoed: false,
      vetoedReason: null,
      vetoedAt: null,
      updatedAt: new Date(),
    });
    this.invalidateCache();
    this.logger.warn(
      `Veto de ${lugar.name} (${id}) retirado por ${actorId}: ${motivo.trim()}`,
    );
    return saved;
  }

  async removeLocation(id: string) {
    const result = await this.locations.delete(id);
    if (!result.affected)
      throw new NotFoundException('Ubicación no encontrada');
    this.invalidateCache();
    return { deleted: true };
  }
}
