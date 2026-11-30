"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  cambiarTelefonoAction,
  enviarCodigoDelTelefonoAction,
  verificarTelefonoAction,
} from "@/lib/actions/telefono-cliente";
import { esRedireccion } from "@/lib/es-redireccion";
import Campo from "./Campo";

const botonSecundario =
  "min-h-11 rounded-lg border border-[#C5A55A]/60 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A] disabled:opacity-50";

type Paso = "numero" | "codigo";

/**
 * Verificacion del telefono por SMS. Es uno de los requisitos del descuento por
 * instalar la app, junto con el correo, y no bloquea nada mas de la cuenta.
 *
 * Con un numero ya guardado (el del registro) empieza pidiendo el SMS; el
 * cliente puede corregir el numero antes de pedirlo.
 */
export default function VerificarTelefono({
  telefonoEnmascarado,
}: {
  /** Numero guardado con solo los ultimos cuatro digitos visibles, o `null`. */
  telefonoEnmascarado: string | null;
}) {
  const router = useRouter();
  const [paso, setPaso] = useState<Paso>(telefonoEnmascarado ? "codigo" : "numero");
  const [numeroVisible, setNumeroVisible] = useState(telefonoEnmascarado);
  const [codigoEnviado, setCodigoEnviado] = useState(false);
  const [editando, setEditando] = useState(!telefonoEnmascarado);
  const [mensaje, setMensaje] = useState("");
  const [esError, setEsError] = useState(false);
  const [pendiente, startTransition] = useTransition();

  function avisar(texto: string, error: boolean) {
    setMensaje(texto);
    setEsError(error);
  }

  function ejecutar(trabajo: () => Promise<void>) {
    avisar("", false);
    startTransition(async () => {
      try {
        await trabajo();
      } catch (error) {
        if (esRedireccion(error)) throw error;
        avisar("Ocurrió un problema. Intenta de nuevo.", true);
      }
    });
  }

  function guardarNumero(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const telefono = String(new FormData(e.currentTarget).get("telefono") ?? "");
    ejecutar(async () => {
      const r = await cambiarTelefonoAction(telefono);
      if (!r.success) return avisar(r.error, true);
      setNumeroVisible(r.data.telefono);
      setEditando(false);
      setPaso("codigo");
      setCodigoEnviado(false);
      avisar("Número guardado. Pide el código por SMS.", false);
    });
  }

  function pedirCodigo() {
    ejecutar(async () => {
      const r = await enviarCodigoDelTelefonoAction();
      if (!r.success) return avisar(r.error, true);
      setCodigoEnviado(true);
      avisar("Te enviamos un SMS con el código. Vence en 10 minutos.", false);
    });
  }

  function verificar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const codigo = String(new FormData(e.currentTarget).get("codigo") ?? "");
    ejecutar(async () => {
      const r = await verificarTelefonoAction(codigo);
      if (!r.success) return avisar(r.error, true);
      avisar("Teléfono verificado.", false);
      // El perfil se lee en el servidor: se refresca para quitar este aviso.
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="aviso-telefono"
      className="rounded-xl border border-[#C5A55A]/30 bg-[#C5A55A]/5 p-5"
    >
      <h2 id="aviso-telefono" className="font-heading text-lg font-semibold text-[#E8D5A3]">
        Verifica tu teléfono
      </h2>
      <p className="mt-2 text-sm text-zinc-400">
        Junto con el correo, es lo que activa tu descuento por instalar la app. Puedes seguir
        usando tu cuenta mientras tanto.
      </p>

      {paso === "numero" || editando ? (
        <form onSubmit={guardarNumero} className="mt-4 space-y-3">
          <Campo
            etiqueta="Teléfono"
            name="telefono"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            minLength={8}
            maxLength={25}
            placeholder="442 123 4567"
            ayuda="Diez dígitos; el código llega por SMS."
            error="Escribe un número de teléfono válido."
          />
          <button type="submit" disabled={pendiente} aria-busy={pendiente} className={botonSecundario}>
            Guardar número
          </button>
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-zinc-300">
            Número: <span className="font-medium text-white">{numeroVisible}</span>{" "}
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="ml-1 text-xs font-medium text-[#C5A55A] underline-offset-4 hover:underline"
            >
              Cambiar
            </button>
          </p>

          <button
            type="button"
            onClick={pedirCodigo}
            disabled={pendiente}
            aria-busy={pendiente}
            className={botonSecundario}
          >
            {codigoEnviado ? "Reenviar código" : "Enviar código por SMS"}
          </button>

          {codigoEnviado ? (
            <form onSubmit={verificar} className="space-y-3">
              <Campo
                etiqueta="Código de seis dígitos"
                name="codigo"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                pattern="\d{6}"
                maxLength={6}
                placeholder="123456"
                error="El código tiene seis dígitos."
              />
              <button type="submit" disabled={pendiente} aria-busy={pendiente} className={botonSecundario}>
                Verificar
              </button>
            </form>
          ) : null}
        </div>
      )}

      {mensaje ? (
        <p
          role={esError ? "alert" : "status"}
          className={`mt-3 text-xs ${esError ? "text-red-400" : "text-zinc-400"}`}
        >
          {mensaje}
        </p>
      ) : null}
    </section>
  );
}
