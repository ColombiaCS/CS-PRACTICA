"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { registroAction } from "@/lib/actions/cliente-auth";
import { esRedireccion } from "@/lib/es-redireccion";
import { PATRON_CONTRASENA } from "@/lib/perfil-cliente";
import Campo, {
  botonPrimario,
  CasillaObligatoria,
  ErrorDeFormulario,
} from "./Campo";

export default function RegistroForm({
  siguiente,
  codigoReferido,
  codigoInvalido = false,
  textoDelBoton = "Crear cuenta",
  textoPendiente = "Creando cuenta",
}: {
  /** Pantalla del cliente a la que volver; la accion la valida otra vez. */
  siguiente?: string | null;
  /** Codigo de quien lo invito, si llego por un enlace de invitacion. */
  codigoReferido?: string | null;
  /** El enlace traia un codigo, pero no tiene el formato de uno valido. */
  codigoInvalido?: boolean;
  /** En modo exclusivo el boton dice "Solicitar acceso". */
  textoDelBoton?: string;
  textoPendiente?: string;
}) {
  const [mostrar, setMostrar] = useState(false);
  const [errorServidor, setErrorServidor] = useState("");
  const [pendiente, startTransition] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    setErrorServidor("");

    startTransition(async () => {
      try {
        // Si el alta sale bien, la accion navega al area de cliente y no vuelve.
        const resultado = await registroAction({
          email: String(datos.get("email") ?? ""),
          password: String(datos.get("password") ?? ""),
          telefono: String(datos.get("telefono") ?? ""),
          codigoReferido: codigoReferido ?? undefined,
          nombre: String(datos.get("nombre") ?? ""),
          mayorDeEdad: datos.get("mayorDeEdad") === "on",
          aceptaTerminos: datos.get("aceptaTerminos") === "on",
        }, siguiente);
        if (!resultado.success) setErrorServidor(resultado.error);
      } catch (error) {
        if (esRedireccion(error)) throw error;
        setErrorServidor("No se pudo crear la cuenta. Intenta de nuevo.");
      }
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-5">
      <Campo
        etiqueta="Correo electrónico"
        name="email"
        type="email"
        autoComplete="username"
        spellCheck={false}
        enterKeyHint="next"
        required
        maxLength={255}
        placeholder="tucorreo@ejemplo.com"
        ayuda="Formato: tucorreo@ejemplo.com"
        error="Escribe un correo con el formato tucorreo@ejemplo.com."
      />

      <div>
        <Campo
          etiqueta="Contraseña"
          name="password"
          type={mostrar ? "text" : "password"}
          autoComplete="new-password"
          enterKeyHint="next"
          required
          minLength={8}
          maxLength={72}
          pattern={PATRON_CONTRASENA}
          ayuda="De 8 a 72 caracteres, con al menos una letra y un número."
          error="La contraseña no cumple los requisitos indicados arriba."
        />
        <button
          type="button"
          onClick={() => setMostrar((v) => !v)}
          aria-pressed={mostrar}
          className="mt-2 ml-1 text-xs font-medium text-[#C5A55A] underline-offset-4 hover:underline"
        >
          {mostrar ? "Ocultar contraseña" : "Mostrar contraseña"}
        </button>
      </div>

      <Campo
        etiqueta="Teléfono"
        name="telefono"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        enterKeyHint="next"
        required
        minLength={8}
        maxLength={25}
        placeholder="442 123 4567"
        ayuda="Lo verificaremos por SMS. Es requisito para tu descuento por instalar la app."
        error="Escribe un número de teléfono válido, por ejemplo 442 123 4567."
      />

      <Campo
        etiqueta="Nombre (opcional)"
        name="nombre"
        type="text"
        autoComplete="name"
        enterKeyHint="done"
        maxLength={255}
        placeholder="Cómo quieres que te llamemos"
        error="Escribe un nombre de hasta 255 caracteres."
      />

      {codigoInvalido ? (
        <p
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-amber-200"
        >
          El código de invitación del enlace no es válido, así que no se
          vinculará a quien te invitó. Puedes crear tu cuenta igual.
        </p>
      ) : null}

      {codigoReferido ? (
        <p className="rounded-lg border border-[#C5A55A]/30 bg-[#C5A55A]/5 px-4 py-3 text-xs leading-relaxed text-zinc-300">
          Te invitó alguien con el código{" "}
          <span className="font-mono tracking-[0.15em] text-[#E8D5A3]">{codigoReferido}</span>.
          Se registrará junto con tu cuenta.
        </p>
      ) : null}

      <div className="space-y-3 pt-1">
        <CasillaObligatoria
          name="mayorDeEdad"
          etiqueta="Declaro que soy mayor de 18 años."
          error="Debes ser mayor de 18 años para crear una cuenta."
        />
        <CasillaObligatoria
          name="aceptaTerminos"
          etiqueta="Acepto los términos y condiciones del servicio."
          error="Debes aceptar los términos y condiciones para continuar."
        />
      </div>

      <ErrorDeFormulario mensaje={errorServidor} />

      <button
        type="submit"
        disabled={pendiente}
        aria-busy={pendiente}
        className={botonPrimario}
      >
        {pendiente ? textoPendiente : textoDelBoton}
      </button>

      <p className="text-center text-xs text-zinc-500">
        ¿Ya tienes cuenta?{" "}
        <Link
          href={
            siguiente
              ? `/ingresar?siguiente=${encodeURIComponent(siguiente)}`
              : "/ingresar"
          }
          className="font-medium text-[#C5A55A] underline-offset-4 hover:underline"
        >
          Inicia sesión
        </Link>
      </p>
    </form>
  );
}
