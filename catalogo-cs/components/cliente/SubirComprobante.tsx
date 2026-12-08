"use client";

import { nuevoId } from "@/lib/nuevo-id";
import { ChevronDown, Receipt } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { subirComprobanteAction } from "@/lib/actions/conversaciones";
import { comprimirCaptura } from "@/lib/comprimir-imagen";
import type { MensajeDelChat } from "@/lib/conversaciones";
import { esRedireccion } from "@/lib/es-redireccion";
import { botonPrimario, ErrorDeFormulario } from "./Campo";

const TIPOS = ["image/jpeg", "image/png", "image/webp"];

/** Con que se rastrea el pago. Sin uno de ellos no se envia el comprobante. */
const DATOS = {
  clave: { etiqueta: "Clave de rastreo", forma: /^[A-Za-z0-9-]{5,30}$/ },
  referencia: { etiqueta: "Número de referencia", forma: /^\d{1,7}$/ },
  folio: { etiqueta: "Folio (solo si es el mismo banco)", forma: /^[A-Za-z0-9-]{5,30}$/ },
} as const;

type TipoDeDato = keyof typeof DATOS;

const CAMPO =
  "min-h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-base text-white outline-none focus:border-[#C5A55A] sm:text-sm";

/**
 * Subida del comprobante de la transferencia.
 *
 * Solo se monta cuando `debeMostrarComprobante` dice que hay uno pendiente. Va
 * plegado en un `details` para no comerse la pantalla del chat en un telefono:
 * el aviso se ve siempre, el formulario al tocarlo.
 *
 * La imagen se comprime como captura (el texto pequeño de la transferencia
 * tiene que seguir legible) y lleva un `clientMessageId` fijo por archivo:
 * reintentar el mismo archivo tras un corte no crea un segundo comprobante.
 */
export default function SubirComprobante({
  conversationId,
  onEnviado,
}: {
  conversationId: string;
  onEnviado: (mensaje: MensajeDelChat) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<{ file: File; url: string; clientMessageId: string } | null>(null);
  const [error, setError] = useState("");
  const [tipoDato, setTipoDato] = useState<TipoDeDato>("clave");
  const [dato, setDato] = useState("");
  const [pendiente, startTransition] = useTransition();

  // La vista previa ocupa memoria hasta que se libera su URL.
  useEffect(() => {
    return () => {
      if (archivo) URL.revokeObjectURL(archivo.url);
    };
  }, [archivo]);

  function elegir(e: React.ChangeEvent<HTMLInputElement>) {
    setError("");
    const file = e.target.files?.[0];
    if (!file) {
      setArchivo(null);
      return;
    }
    if (!TIPOS.includes(file.type)) {
      setArchivo(null);
      e.target.value = "";
      setError("El archivo debe ser una imagen JPEG, PNG o WEBP. Haz una captura de la transferencia y elígela.");
      return;
    }
    setArchivo({ file, url: URL.createObjectURL(file), clientMessageId: nuevoId() });
  }

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!archivo) {
      setError("Elige la imagen del comprobante antes de enviarla.");
      inputRef.current?.focus();
      return;
    }
    const escrito = dato.replace(/\s/g, "");
    if (!DATOS[tipoDato].forma.test(escrito)) {
      setError(
        `Escribe ${tipoDato === "folio" ? "el folio" : tipoDato === "clave" ? "la clave de rastreo" : "el número de referencia (hasta 7 dígitos)"} tal como aparece en el detalle de tu transferencia.`,
      );
      return;
    }
    setError("");
    startTransition(async () => {
      try {
        const comprimido = await comprimirCaptura(archivo.file);
        const datos = new FormData();
        datos.append("file", comprimido, archivo.file.name);
        datos.append("clientMessageId", archivo.clientMessageId);
        datos.append("tipoDato", tipoDato);
        datos.append("dato", escrito);
        const resultado = await subirComprobanteAction(conversationId, datos);
        if (!resultado.success) {
          setError(resultado.error);
          return;
        }
        setArchivo(null);
        setDato("");
        if (inputRef.current) inputRef.current.value = "";
        onEnviado(resultado.data);
      } catch (fallo) {
        if (esRedireccion(fallo)) throw fallo;
        setError("No se pudo enviar el comprobante. Revisa tu conexión y vuelve a intentarlo.");
      }
    });
  }

  return (
    <details className="group rounded-xl border border-[#C5A55A]/40 bg-zinc-950">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-[#E8D5A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A55A]/60 [&::-webkit-details-marker]:hidden">
        <Receipt aria-hidden="true" className="h-4 w-4" />
        <span className="flex-1">Subir comprobante de pago</span>
        <ChevronDown
          aria-hidden="true"
          className="h-4 w-4 text-zinc-500 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <form onSubmit={enviar} className="space-y-3 px-4 pb-4">
        <p id={`${id}-ayuda`} className="text-xs leading-relaxed text-zinc-400">
          Sube una captura de la transferencia donde se lean el importe, la
          fecha y la cuenta de destino. Formatos: JPEG, PNG o WEBP.
        </p>
        <label
          htmlFor={id}
          className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-dashed border-zinc-700 px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-[#C5A55A]/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#C5A55A]/60"
        >
          {archivo ? "Elegir otra imagen" : "Elegir imagen"}
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-describedby={`${id}-ayuda`}
            onChange={elegir}
            className="sr-only"
          />
        </label>
        {archivo ? (
          <figure className="overflow-hidden rounded-lg border border-zinc-800">
            {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), sin optimizador */}
            <img
              src={archivo.url}
              alt="Vista previa del comprobante elegido"
              className="max-h-56 w-full object-contain"
            />
            <figcaption className="truncate px-3 py-2 text-[11px] text-zinc-500">
              {archivo.file.name}
            </figcaption>
          </figure>
        ) : null}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs leading-relaxed text-zinc-400">
            Está en el detalle del movimiento, en la app de tu banco. Sin este
            dato no podemos confirmar tu pago.
          </legend>
          <label htmlFor={`${id}-tipo`} className="sr-only">
            Dato que vas a escribir
          </label>
          <select
            id={`${id}-tipo`}
            value={tipoDato}
            onChange={(e) => setTipoDato(e.target.value as TipoDeDato)}
            className={CAMPO}
          >
            {Object.entries(DATOS).map(([valor, { etiqueta }]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-dato`} className="sr-only">
            {DATOS[tipoDato].etiqueta}
          </label>
          <input
            id={`${id}-dato`}
            value={dato}
            onChange={(e) => setDato(e.target.value)}
            inputMode={tipoDato === "clave" ? "text" : "numeric"}
            autoComplete="off"
            maxLength={30}
            placeholder={DATOS[tipoDato].etiqueta}
            className={CAMPO}
          />
        </fieldset>
        <ErrorDeFormulario mensaje={error} />
        <button
          type="submit"
          disabled={pendiente}
          aria-busy={pendiente}
          className={botonPrimario}
        >
          {pendiente ? "Enviando comprobante" : "Enviar comprobante"}
        </button>
      </form>
    </details>
  );
}
