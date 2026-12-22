import { useEffect, useRef, useState } from 'react';
import { Sparkles, Download, Check, Upload } from 'lucide-react';
import { editionFor } from '../../lib/miniyo';
import {
  cap,
  emptyBudget,
  available,
  hold,
  finish,
  reserve,
  type Budget,
  type Quality,
} from '../../lib/production/aiBudget';
import './portrait-studio.css';

const money = (n: number) =>
  (n / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
async function api(form?: FormData) {
  const { auth } = await import('../../lib/firebase');
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('Accede como administrador para generar imágenes.');
  const res = await fetch('/api/admin/miniyo', {
    method: form ? 'POST' : 'GET',
    body: form,
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
  });
  if (!res.ok)
    throw Error((await res.json().catch(() => null))?.error || 'No se pudo consultar el servidor.');
  return res;
}
function read(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
// La demo nunca envía la foto ni usa el proveedor. Renderiza la ilustración del editor.
async function sample() {
  const symbol = document.querySelector('#my-character')!;
  const art = symbol.querySelector('image')
    ? '<circle cx="300" cy="320" r="245" fill="#d0a6ff"/><rect x="140" y="540" width="320" height="390" rx="125" fill="#562667"/><circle cx="205" cy="310" r="35"/><circle cx="395" cy="310" r="35"/>'
    : symbol.innerHTML;
  const img = new Image();
  img.src =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000">' + art + '</svg>'
    );
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 1000;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  return canvas.toDataURL();
}
type Result = {
  url: string;
  cost: number;
  version: string;
  quality: Quality;
  ext: string;
};
interface Props {
  demo: boolean;
  job: string;
  version: string;
  busy: boolean;
  wait: (active: boolean) => void;
  apply: (src: string, title: string) => void;
}
export default function PortraitStudio({ demo, job, version, busy, wait, apply }: Props) {
  const [budget, setBudget] = useState<Budget | null>(demo ? emptyBudget() : null);
  const [photo, choose] = useState<File>();
  const [preview, show] = useState('');
  const [quality, pick] = useState<Quality>('medium');
  const [notes, describe] = useState('');
  const [consent, allow] = useState(false);
  const [results, update] = useState<Result[]>([]);
  const [index, focus] = useState(0);
  const [error, warn] = useState('');
  const [running, run] = useState(false);
  const lock = useRef(false);
  const item = results[index];
  const remaining = budget ? available(budget) : 0;
  async function refresh() {
    if (demo) return;
    const response = await api();
    setBudget((await response.json()).budget);
  }
  useEffect(() => {
    refresh().catch((e) => warn(e.message));
  }, [demo]);
  useEffect(() => {
    if (!photo) {
      show('');
      return;
    }
    const src = URL.createObjectURL(photo);
    show(src);
    return () => URL.revokeObjectURL(src);
  }, [photo]);
  async function generate() {
    if (!budget || busy || lock.current || remaining < hold || (!demo && (!photo || !consent)))
      return;
    lock.current = true;
    wait(true);
    run(true);
    warn('');
    try {
      let url: string,
        cost: number,
        ext = 'png';
      if (demo) {
        cost = quality === 'medium' ? 7 : 23;
        url = await sample();
        setBudget(finish(reserve(budget)!, cost));
      } else {
        const data = new FormData();
        Object.entries({
          quality,
          notes,
          version,
          job,
          requestId: crypto.randomUUID(),
          consent: 'yes',
        }).forEach(([k, v]) => data.append(k, v));
        data.append('photo', photo!, 'foto');
        const res = await api(data);
        const body = await res.blob();
        if (!['image/png', 'image/webp'].includes(body.type))
          throw Error('Respuesta inesperada del servidor.');
        ext = body.type === 'image/webp' ? 'webp' : 'png';
        url = await read(body);
        cost = Number(res.headers.get('X-Miniyo-Cents'));
        const current = res.headers.get('X-Miniyo-Budget');
        if (current) setBudget(JSON.parse(current));
        else {
          setBudget(null);
          warn('Reserva pendiente. Actualiza el saldo antes de continuar.');
        }
      }
      update((prev) => [{ url, cost, version, quality, ext }, ...prev].slice(0, 5));
      focus(0);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'No se pudo generar la figura.');
      if (!demo) {
        setBudget(null);
        await refresh().catch(() => {});
      }
    } finally {
      lock.current = false;
      wait(false);
      run(false);
    }
  }
  return (
    <details className="ai-studio">
      <summary>
        <Sparkles size={18} />
        Crear personaje con IA{' '}
        <small>{demo ? 'Simulador' : budget ? money(remaining) + ' libres' : 'Configurar'}</small>
      </summary>
      <div className="ai-body">
        <div className="ai-total">
          <b>Presupuesto mensual</b>
          <strong>
            {budget ? money(remaining) : '—'} / {money(cap)}
          </strong>
        </div>
        <progress
          aria-label="Presupuesto utilizado"
          value={budget ? cap - remaining : 0}
          max={cap}
        />
        {budget && (
          <p>
            {budget.month} · {money(budget.spent)} de consumo estimado · {money(budget.reserved)} en
            reserva · {budget.count} imágenes
          </p>
        )}
        {demo && (
          <p className="ai-notice">
            Demo sin coste. Verás el personaje de muestra con importes ficticios. La foto no sale
            del navegador.
          </p>
        )}
        <label className="bx-file">
          <Upload size={17} />
          {photo ? 'Cambiar foto' : 'Elegir foto de referencia'}
          <input
            type="file"
            aria-label="Foto de referencia"
            disabled={busy}
            accept="image/jpeg,image/webp,image/png"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              allow(false);
              choose(undefined);
              update([]);
              warn('');
              if (f.size > 3500000 || !['image/jpeg', 'image/webp', 'image/png'].includes(f.type)) {
                warn('Usa un PNG, JPG o WebP de hasta 3,5 MB.');
                return;
              }
              choose(f);
            }}
          />
        </label>
        {preview && (
          <img alt="Foto de referencia seleccionada" src={preview} className="ai-photo" />
        )}
        <b>MINIYO {editionFor(version).name}</b>
        <div role="group" aria-label="Calidad de imagen">
          {(['medium', 'high'] as const).map((q) => (
            <button disabled={busy} key={q} aria-pressed={quality === q} onClick={() => pick(q)}>
              {q === 'medium' ? 'Propuesta · Media' : 'Definitiva · Alta'}
            </button>
          ))}
        </div>
        <label>
          Indicaciones para la figura
          <textarea
            disabled={busy}
            rows={2}
            placeholder="Ej. Mantén las gafas y el chándal azul"
            maxLength={500}
            value={notes}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        {!demo && (
          <label className="ai-permission">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => allow(e.target.checked)}
            />
            Tengo permiso para enviar esta foto y las indicaciones a OpenAI.
          </label>
        )}
        <p>
          Se reservan {money(hold)} por intento. El consumo se ajusta al recibir la respuesta. El
          saldo se renueva el día 1 en Canarias.
        </p>
        {error && <p role="alert">{error}</p>}
        {!demo && !budget && (
          <button
            disabled={busy}
            onClick={() => {
              warn('');
              refresh().catch((e) => warn(e.message));
            }}
          >
            Consultar saldo
          </button>
        )}
        {budget && remaining < hold && (
          <p role="alert">Generación bloqueada. No hay saldo suficiente para otra reserva.</p>
        )}
        <button
          className="bx-main"
          disabled={busy || remaining < hold || (!demo && (!consent || !photo))}
          onClick={generate}
        >
          {running
            ? 'Creando personaje…'
            : demo
              ? 'Simular generación'
              : item
                ? 'Generar otra versión'
                : 'Generar personaje'}
        </button>
        {item && (
          <div className="ai-result">
            <img src={item.url} alt="Personaje MINIYO generado" />
            <strong>
              Attitude · {editionFor(item.version).name} ·{' '}
              {item.quality === 'high' ? 'Alta' : 'Media'} · {money(item.cost)}
            </strong>
            {results.length > 1 && (
              <div role="group" aria-label="Últimas versiones">
                {results.map((_, i) => (
                  <button key={i} aria-pressed={index === i} onClick={() => focus(i)}>
                    V{results.length - i}
                  </button>
                ))}
              </div>
            )}
            <div className="bx-links">
              <a download={'MINIYO-Attitude-' + item.version + '.' + item.ext} href={item.url}>
                <Download size={15} /> Descargar
              </a>
              <button
                disabled={busy || item.version !== version}
                onClick={() => apply(item.url, 'MINIYO Attitude ' + editionFor(version).name)}
              >
                <Check size={15} /> Usar en caja
              </button>
            </div>
            <p>
              Descarga las que quieras conservar. Aquí solo verás las últimas cinco hasta cambiar de
              foto, encargo o página. Cada intento parte de la foto inicial.
            </p>
          </div>
        )}
      </div>
    </details>
  );
}
