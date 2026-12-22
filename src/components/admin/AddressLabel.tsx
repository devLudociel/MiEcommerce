import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import type { OrderData } from '../../types/firebase';
import { isTrial } from '../../lib/production/trial';
import Icon from '../ui/Icon';

type Props = { order: Pick<OrderData, 'id' | 'shippingInfo'>; uid?: string };
const sizes = {
  '100 × 150 mm': [100, 150],
  '100 × 100 mm': [100, 100],
  '102 × 152 mm': [102, 152],
} as const;

export function destination(order: Props['order']) {
  const s = order.shippingInfo;
  return [
    [s?.firstName, s?.lastName].filter(Boolean).join(' '),
    s?.address,
    [s?.zipCode, s?.city].filter(Boolean).join(' '),
    [s?.state, s?.country].filter(Boolean).join(' · '),
  ]
    .filter(Boolean)
    .join('\n');
}

export default function AddressLabel({ order, uid }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-bold text-white hover:bg-slate-700"
        onClick={() => setOpen(true)}
      >
        <Icon name="printer" className="h-5 w-5" /> Etiqueta de dirección
      </button>
      {open && <Editor order={order} uid={uid} close={() => setOpen(false)} />}
    </>
  );
}

function Editor({ order, uid, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<Document | null>(null);
  const [size, setSize] = useState<keyof typeof sizes>('100 × 150 mm');
  const [width, height] = sizes[size];
  const [to, setTo] = useState(destination(order));
  const [phone, setPhone] = useState(order.shippingInfo?.phone || '');
  const key = 'imprimearte:sender:' + uid;
  const [from, setFrom] = useState(() => {
    try {
      return (uid && localStorage.getItem(key)) || '';
    } catch {
      return '';
    }
  });
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('Preparando vista previa…');
  const trial = isTrial(order.id);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const lines = to
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  function validate() {
    const label = page?.querySelector('main');
    if (!label) return 'Preparando vista previa…';
    if (lines.length < 3 || !/\b\d{5}\b/.test(to))
      return 'Revisa el nombre, la calle y el código postal de cinco cifras. Usa una línea para cada dato.';
    if (!from.trim()) return 'Añade el remitente y su dirección de devolución.';
    if (label.scrollHeight > label.clientHeight + 1 || label.scrollWidth > label.clientWidth + 1)
      return 'El texto supera el papel. Acorta la dirección o elige un formato mayor.';
    return '';
  }
  useLayoutEffect(() => {
    setProblem(validate());
  }, [page, size, to, from, phone]);
  function remember() {
    try {
      if (from.trim()) localStorage.setItem(key, from.trim());
      else localStorage.removeItem(key);
      setNotice(
        from.trim()
          ? 'Remitente guardado en este navegador.'
          : 'Remitente eliminado de este navegador.'
      );
    } catch {
      setNotice('No se pudo guardar en este navegador. Puedes imprimir igualmente.');
    }
  }
  const input =
    'mt-1 w-full rounded-lg border border-slate-300 p-2 text-base font-normal text-slate-900';
  return createPortal(
    <dialog
      ref={dialog}
      onCancel={close}
      aria-labelledby="label-title"
      className="m-auto w-[94vw] max-w-4xl max-h-[92dvh] overflow-auto rounded-2xl bg-white text-slate-900 shadow-xl backdrop:bg-black/50"
    >
      <header className="flex items-center justify-between border-b px-5 py-4">
        <h2 id="label-title" className="text-xl font-black">
          Etiqueta de dirección
        </h2>
        <button
          type="button"
          onClick={close}
          className="rounded-lg bg-slate-100 px-3 py-2 font-semibold"
        >
          Cerrar
        </button>
      </header>
      <div className="grid md:grid-cols-2">
        <section className="space-y-3 p-5 text-sm font-bold">
          <p className="rounded-lg bg-amber-50 p-3 font-medium text-amber-950">
            Sin franqueo. Paga en Correos o MRW y registra el seguimiento después. Imprimir no
            cambia el estado del pedido.
          </p>
          <label className="block">
            Rollo térmico
            <select
              value={size}
              onChange={(e) => setSize(e.target.value as keyof typeof sizes)}
              className={input}
            >
              {Object.keys(sizes).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block">
            Destinatario · solo para esta etiqueta
            <textarea
              rows={4}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={input}
            />
          </label>
          <label className="block">
            Teléfono opcional
            <input
              type="tel"
              className={input}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          <label className="block">
            Remitente
            <textarea
              rows={3}
              className={input}
              placeholder={'Nombre o negocio\nCalle y número\nCP, municipio y provincia'}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setNotice('');
              }}
            />
          </label>
          {uid && (
            <button type="button" onClick={remember} className="text-purple-800 underline">
              {from.trim() ? 'Guardar remitente en este navegador' : 'Borrar remitente guardado'}
            </button>
          )}
          <p role="status" className="font-normal">
            {notice}
          </p>
        </section>
        <section className="flex min-w-0 flex-col items-center gap-3 bg-slate-100 p-4">
          <div className="max-w-full overflow-auto rounded bg-white shadow">
            <iframe
              title="Vista previa de la etiqueta"
              ref={frame}
              srcDoc="<!doctype html><html lang='es'><head><title>Etiqueta de dirección</title></head><body></body></html>"
              onLoad={(e) => setPage(e.currentTarget.contentDocument)}
              style={{
                width: width + 'mm',
                height: height + 'mm',
                border: 0,
                display: 'block',
                maxWidth: 'none',
              }}
            />
          </div>
          {page &&
            createPortal(
              <>
                <style>{`@page{size:${width}mm ${height}mm;margin:0}body{margin:0;color:black;font:11pt/1.2 Arial,sans-serif}main{box-sizing:border-box;width:${width}mm;height:${height}mm;padding:5mm;display:flex;flex-direction:column;justify-content:space-between;gap:2mm;overflow-wrap:anywhere}main>*{flex:none}header,footer,strong{font-size:10pt;font-weight:700;letter-spacing:1px}header{border-bottom:2px solid;padding-bottom:2mm}section{font-size:${height === 100 ? 12 : 15}pt}b{display:block;font-size:${height === 100 ? 14 : 18}pt;margin:1mm 0}aside{border-top:1px solid;padding-top:2mm;white-space:pre-line}footer{font-size:9pt}`}</style>
                <main>
                  <header>
                    {trial ? 'PRUEBA · NO ENVIAR' : 'PEDIDO #' + (order.id?.slice(0, 8) || '')}
                  </header>
                  <section>
                    <strong>DESTINATARIO</strong>
                    <b>{lines[0]}</b>
                    {lines.slice(1).map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                    {phone.trim() && <div>Tel. {phone.trim()}</div>}
                  </section>
                  <aside>
                    <strong>REMITENTE</strong>
                    {'\n'}
                    {from.trim()}
                  </aside>
                  <footer>SIN FRANQUEO</footer>
                </main>
              </>,
              page.body
            )}
          <p role="status" className="text-sm">
            {problem || 'Selecciona el mismo papel, escala 100 % y sin márgenes.'}
          </p>
          <button
            type="button"
            className="w-full rounded-xl bg-purple-900 p-3 font-bold text-white disabled:opacity-40"
            disabled={!!problem}
            onClick={() => {
              const error = validate();
              if (error) setProblem(error);
              else frame.current?.contentWindow?.print();
            }}
          >
            Imprimir o guardar PDF
          </button>
        </section>
      </div>
    </dialog>,
    document.body
  );
}
