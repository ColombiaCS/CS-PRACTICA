"use client";

import dynamic from "next/dynamic";
import { useId, useState, useTransition } from "react";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import LugaresPreestablecidos from "./lugares-preestablecidos";
import { useModalAccesible } from "@/hooks/useModalAccesible";
import { CENTRO_QUERETARO } from "@/lib/mapa";
import { deletePresetLocation, savePresetLocation, updateCoverageArea, updateTransportFee, type CoverageArea, type PresetLocation, type TransportConfiguration } from "@/app/admin/transport/actions";

const LocationMap = dynamic(() => import("./transport-location-map"), { ssr: false });
const emptyLocation = { name: "", address: "", latitude: CENTRO_QUERETARO[0], longitude: CENTRO_QUERETARO[1], active: true, sortOrder: 0, transportCharge: 0, radiusM: 200 };

export default function TransportConfigurationClient({ initial }: { initial: TransportConfiguration }) {
  const [configuration, setConfiguration] = useState(initial);
  const [editing, setEditing] = useState<PresetLocation | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyLocation);
  const [pending, startTransition] = useTransition();
  const tituloUbicacionId = useId();
  const panelUbicacion = useModalAccesible<HTMLDivElement>({
    activo: modalOpen,
    bloqueado: pending,
    onCerrar: () => setModalOpen(false),
  });
  /*
   * La cobertura se edita en su propio formulario, con su propio estado. El
   * centro se mueve en el mismo mapa que las ubicaciones: un radio en kilometros
   * no dice nada escrito en una caja, y sobre el mapa se ve de un vistazo si la
   * zona metropolitana entera cae dentro.
   */
  const [coverage, setCoverage] = useState<CoverageArea>({
    coverageCity: initial.coverageCity ?? "",
    coverageCenterLat: Number(initial.coverageCenterLat ?? emptyLocation.latitude),
    coverageCenterLng: Number(initial.coverageCenterLng ?? emptyLocation.longitude),
    coverageRadiusKm: Number(initial.coverageRadiusKm ?? 45),
  });
  const [coverageMapOpen, setCoverageMapOpen] = useState(false);

  function reload() { window.location.reload(); }
  function submitFee(formData: FormData) {
    const fee = Number(formData.get("fee"));
    if (!Number.isFinite(fee) || fee < 0) { toast.error("Ingresa una tarifa válida"); return; }
    startTransition(async () => { await updateTransportFee(fee); setConfiguration((current) => ({ ...current, externalLocationFee: fee })); toast.success("Tarifa actualizada"); });
  }
  function submitCoverage() {
    const ciudad = coverage.coverageCity.trim();
    if (ciudad.length < 2) { toast.error("Escribe la ciudad donde se atiende"); return; }
    if (!Number.isFinite(coverage.coverageRadiusKm) || coverage.coverageRadiusKm < 1 || coverage.coverageRadiusKm > 500) { toast.error("El radio tiene que estar entre 1 y 500 km"); return; }
    startTransition(async () => {
      await updateCoverageArea({ ...coverage, coverageCity: ciudad });
      setConfiguration((current) => ({ ...current, ...coverage, coverageCity: ciudad }));
      toast.success("Área de cobertura actualizada");
    });
  }
  function open(location?: PresetLocation) { setEditing(location ?? null); setForm(location ? { name: location.name, address: location.address, latitude: Number(location.latitude), longitude: Number(location.longitude), active: location.active, sortOrder: location.sortOrder, transportCharge: Number(location.transportCharge ?? 0), radiusM: Number(location.radiusM ?? 200) } : emptyLocation); setModalOpen(true); }
  function submitLocation() {
    if (!form.name.trim() || !form.address.trim()) return toast.error("Completa nombre y dirección");
    if (!Number.isFinite(form.transportCharge) || form.transportCharge < 0) return toast.error("El cargo de transporte debe ser 0 o más");
    if (!Number.isInteger(form.radiusM) || form.radiusM < 0 || form.radiusM > 2000) return toast.error("El radio tiene que ser un número entero entre 0 y 2000 metros");
    startTransition(async () => { await savePresetLocation(editing?.id ?? null, form); toast.success(editing ? "Ubicación actualizada" : "Ubicación creada"); reload(); });
  }

  return <div className="space-y-8">
    <form action={submitFee} className="rounded-2xl border border-zinc-800 bg-[#0A0A0A] p-5 sm:p-6"><label htmlFor="fee" className="text-xs font-semibold uppercase tracking-[0.18em] text-[#C5A55A]">Tarifa para otras ubicaciones</label><p className="mt-2 text-sm text-zinc-500">Se copia al servicio al momento de reservar.</p><div className="mt-4 flex max-w-md gap-3"><input id="fee" name="fee" type="number" min="0" step="0.01" defaultValue={configuration.externalLocationFee} className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-black px-4 py-3 text-white outline-none focus:border-[#C5A55A]"/><button disabled={pending}
 aria-busy={pending} className="rounded-xl border border-[#C5A55A] px-5 text-sm font-semibold text-[#C5A55A] hover:bg-[#C5A55A] hover:text-black disabled:opacity-50">Guardar</button></div></form>
    <section className="rounded-2xl border border-[#C5A55A]/30 bg-[#0A0A0A] p-5 sm:p-6">
      <h2 className="font-heading text-3xl text-white">Área de cobertura</h2>
      <p className="mt-1 max-w-2xl text-sm text-zinc-500">La única zona donde se atiende. Si el cliente comparte una ubicación fuera de este círculo, no se le cotiza el servicio: se le responde que hasta allá no se llega y la contratación se detiene ahí.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-xs uppercase tracking-[0.18em] text-[#C5A55A]">Ciudad
          <input value={coverage.coverageCity} onChange={(e) => setCoverage((curr) => ({ ...curr, coverageCity: e.target.value }))} placeholder="Querétaro" className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm normal-case tracking-normal text-white outline-none focus:border-[#C5A55A]"/>
          <span className="mt-2 block text-[11px] normal-case tracking-normal text-zinc-600">Es el nombre que la modelo dice en el chat cuando le preguntan dónde atiende.</span>
        </label>
        <label className="text-xs uppercase tracking-[0.18em] text-[#C5A55A]">Radio (km)
          <input type="number" min="1" max="500" step="1" value={coverage.coverageRadiusKm} onChange={(e) => setCoverage((curr) => ({ ...curr, coverageRadiusKm: Number(e.target.value) }))} className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/>
          <span className="mt-2 block text-[11px] normal-case tracking-normal text-zinc-600">Distancia en línea recta desde el centro. 45 km cubren la zona metropolitana completa.</span>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="text-sm text-zinc-400">Centro: {coverage.coverageCenterLat.toFixed(6)}, {coverage.coverageCenterLng.toFixed(6)}</span>
        <button type="button" onClick={() => setCoverageMapOpen((abierto) => !abierto)} className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-300 hover:border-[#C5A55A] hover:text-[#C5A55A]"><MapPin size={14}/>{coverageMapOpen ? "Ocultar mapa" : "Mover el centro"}</button>
      </div>
      {coverageMapOpen && <div className="mt-4 overflow-hidden rounded-xl border border-zinc-800"><LocationMap latitude={coverage.coverageCenterLat} longitude={coverage.coverageCenterLng} onChange={(latitude, longitude) => setCoverage((curr) => ({ ...curr, coverageCenterLat: latitude, coverageCenterLng: longitude }))}/></div>}
      <div className="mt-5 flex justify-end">
        <button type="button" disabled={pending}
 aria-busy={pending} onClick={submitCoverage} className="rounded-xl border border-[#C5A55A] px-5 py-3 text-sm font-semibold text-[#C5A55A] hover:bg-[#C5A55A] hover:text-black disabled:opacity-50">Guardar cobertura</button>
      </div>
    </section>
    <LugaresPreestablecidos
      lugares={configuration.locations}
      onNuevo={() => open()}
      onEditar={open}
      onEliminar={(location) => startTransition(async () => { await deletePresetLocation(location.id); toast.success("Ubicación eliminada"); reload(); })}
      onCambio={(lugar) => setConfiguration((current) => ({ ...current, locations: current.locations.map((l) => (l.id === lugar.id ? lugar : l)) }))}
    />
    {modalOpen && <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4"><div ref={panelUbicacion} role="dialog" aria-modal="true" aria-labelledby={tituloUbicacionId} className="mx-auto my-8 max-w-2xl rounded-2xl border border-[#C5A55A]/40 bg-[#050505] p-5 sm:p-7"><h2 id={tituloUbicacionId} className="font-heading text-3xl">{editing ? "Editar ubicación" : "Nueva ubicación"}</h2><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="text-xs text-zinc-400">Nombre<input value={form.name} onChange={(e) => setForm({...form,name:e.target.value})} className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/></label><label className="text-xs text-zinc-400">Orden<input type="number" min="0" value={form.sortOrder} onChange={(e) => setForm({...form,sortOrder:Number(e.target.value)})} className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/></label><label className="text-xs text-zinc-400 sm:col-span-2">Cargo de transporte al cliente (0 = sin cargo)<input type="number" min="0" step="0.01" value={form.transportCharge} onChange={(e) => setForm({...form,transportCharge:Number(e.target.value)})} className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/></label><label className="text-xs text-zinc-400 sm:col-span-2">Radio de cobro por cercanía (metros)<input type="number" min="0" max="2000" step="1" value={form.radiusM} onChange={(e) => setForm({...form,radiusM:Number(e.target.value)})} aria-describedby="radio-ayuda" className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/><span id="radio-ayuda" className="mt-2 block text-[11px] text-zinc-600">Si el cliente comparte una ubicación a esta distancia o menos de este lugar, se le cobra el transporte de este lugar como si fuera a él. Entre 0 y 2000 m; con 0 no se cobra por cercanía.</span></label><label className="text-xs text-zinc-400 sm:col-span-2">Dirección<input value={form.address} onChange={(e) => setForm({...form,address:e.target.value})} className="mt-2 w-full rounded-xl border border-zinc-800 bg-black px-4 py-3 text-sm text-white outline-none focus:border-[#C5A55A]"/></label></div><div className="mt-4 overflow-hidden rounded-xl border border-zinc-800"><LocationMap latitude={form.latitude} longitude={form.longitude} address={form.address} onAddressChange={(address) => setForm((curr) => ({ ...curr, address }))} onChange={(latitude,longitude)=>setForm((curr) => ({...curr,latitude,longitude}))}/></div><p className="mt-2 text-xs text-zinc-600">Selecciona el punto exacto en el mapa o busca la dirección arriba. {form.latitude.toFixed(6)}, {form.longitude.toFixed(6)}</p><label className="mt-4 flex items-center gap-3 text-sm text-zinc-300"><input type="checkbox" checked={form.active} onChange={(e)=>setForm({...form,active:e.target.checked})} className="accent-[#C5A55A]"/>Disponible para nuevas reservas</label><div className="mt-6 flex justify-end gap-3"><button onClick={()=>{setModalOpen(false);setEditing(null);setForm(emptyLocation)}} className="rounded-xl border border-zinc-800 px-5 py-3 text-sm text-zinc-400">Cancelar</button><button disabled={pending}
 aria-busy={pending} onClick={submitLocation} className="rounded-xl bg-[#C5A55A] px-5 py-3 text-sm font-semibold text-black disabled:opacity-50">Guardar ubicación</button></div></div></div>}
  </div>;
}
