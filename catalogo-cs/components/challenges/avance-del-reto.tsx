"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Lock, LockOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  getChallengeProgress,
  markChallengeCondition,
  unlockChallengeParticipant,
} from "@/app/admin/retos/actions";
import type { ChallengeProgress } from "@/lib/types";

/**
 * Condiciones de un reto y lo que cumplio cada participante.
 *
 * Solo el admin marca condiciones y desbloquea: las condiciones son texto libre
 * que solo una persona puede comprobar, y el desbloqueo es una decision suya. El
 * jefe ve el avance pero no lo cambia. Desbloquear avisa al resto del personal
 * de la misma categoria.
 */
export default function AvanceDelReto({
  challengeId,
  puedeEditar,
}: {
  challengeId: string;
  puedeEditar: boolean;
}) {
  const [avance, setAvance] = useState<ChallengeProgress | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setAvance(await getChallengeProgress(challengeId));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No fue posible cargar el avance",
      );
    }
  }, [challengeId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function alternarCondicion(
    participantId: string,
    conditionId: string,
    cumplida: boolean,
  ) {
    setOcupado(`${participantId}:${conditionId}`);
    try {
      setAvance(
        await markChallengeCondition(challengeId, participantId, conditionId, cumplida),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo marcar la condición");
    } finally {
      setOcupado(null);
    }
  }

  async function desbloquear(participantId: string, nombre: string) {
    if (!confirm(`¿Desbloquear el reto para ${nombre}? Se avisará al resto del personal.`)) {
      return;
    }
    setOcupado(participantId);
    try {
      setAvance(await unlockChallengeParticipant(challengeId, participantId));
      toast.success(`Reto desbloqueado para ${nombre}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo desbloquear el reto");
    } finally {
      setOcupado(null);
    }
  }

  if (!avance) {
    return <p className="mt-6 text-xs text-zinc-500">Cargando condiciones...</p>;
  }

  return (
    <section aria-label="Condiciones y desbloqueo" className="mt-6 space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
        Condiciones y desbloqueo
      </h4>

      {avance.condiciones.length > 0 ? (
        <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-300">
          {avance.condiciones.map((condicion) => (
            <li key={condicion.id}>{condicion.texto}</li>
          ))}
        </ol>
      ) : null}

      <div className="space-y-3">
        {avance.participantes.map((participante) => {
          const cumplidas = avance.condiciones.filter((c) =>
            participante.cumplidas.includes(c.id),
          ).length;
          return (
            <article
              key={participante.participantId}
              className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  {participante.desbloqueado ? (
                    <LockOpen size={14} className="shrink-0 text-green-400" aria-hidden="true" />
                  ) : (
                    <Lock size={14} className="shrink-0 text-zinc-500" aria-hidden="true" />
                  )}
                  <span className="truncate text-sm text-zinc-100">{participante.nombre}</span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wider text-zinc-500">
                    {participante.desbloqueado ? "Desbloqueado" : "Bloqueado"}
                  </span>
                </div>
                {puedeEditar && !participante.desbloqueado ? (
                  <Button
                    size="sm"
                    onClick={() => desbloquear(participante.participantId, participante.nombre)}
                    disabled={ocupado === participante.participantId}
                    aria-busy={ocupado === participante.participantId}
                  >
                    Desbloquear
                  </Button>
                ) : null}
              </div>

              {avance.condiciones.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-500">
                    {cumplidas} de {avance.condiciones.length} condiciones cumplidas
                  </p>
                  {avance.condiciones.map((condicion) => {
                    const marcada = participante.cumplidas.includes(condicion.id);
                    const id = `${participante.participantId}:${condicion.id}`;
                    return (
                      <label
                        key={condicion.id}
                        className="flex min-h-9 cursor-pointer items-start gap-2 text-xs text-zinc-300"
                      >
                        <input
                          type="checkbox"
                          checked={marcada}
                          disabled={!puedeEditar || ocupado === id}
                          onChange={(e) =>
                            alternarCondicion(
                              participante.participantId,
                              condicion.id,
                              e.target.checked,
                            )
                          }
                          className="mt-0.5 size-4 accent-[#C5A55A]"
                        />
                        <span>{condicion.texto}</span>
                      </label>
                    );
                  })}
                </div>
              ) : null}

              {participante.encuestas ? (
                <p className="text-xs text-zinc-300">
                  Encuestas de viaje contestadas: {participante.encuestas.respondidas} de{" "}
                  {participante.encuestas.meta}
                  {participante.encuestas.cumplida ? " (meta cumplida)" : ""}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
