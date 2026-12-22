import { useRef, useState } from 'react';
import { ArrowLeft, Download, Upload, Check, RotateCcw } from 'lucide-react';
import { editions, editionFor } from '../../lib/miniyo';
import { jobId, type Job } from '../../lib/production/board';
import { inks, boxFile, exportBox } from '../../lib/production/box';

import BoxArt, { boxViews } from './BoxArt';
import './box-studio.css';

export default function BoxStudio({ jobs, demo }: { jobs: Job[]; demo: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState(0);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [number, setNumber] = useState('01');
  const [version, setVersion] = useState('original');
  const [ink, setInk] = useState(1);
  const [image, setImage] = useState('');
  const [file, setFile] = useState('');
  const [scale, zoom] = useState(1);
  const [offset, move] = useState(0);
  const [vertical, shift] = useState(0);
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const [guides, mark] = useState(true);
  const [job, select] = useState('');
  const activeJob = jobs.find((item) => jobId(item) === job);
  const figures = jobs.filter((j) => j.machine === 'resin');
  function reset() {
    zoom(1);
    move(0);
    shift(0);
  }
  function load(id: string) {
    const row = figures.find((j) => jobId(j) === id);
    select(id);
    setImage('');
    setFile('');
    warn('');
    reset();
    setName(row?.box?.name ?? '');
    setNote(row?.box?.message ?? '');
    const e = editionFor(row?.box?.version);
    setVersion(e.id);
    const color = inks.findIndex((c) => c.name.toLowerCase() === row?.box?.color?.toLowerCase());
    setInk(color < 0 ? editions.indexOf(e) : color);
    setNumber('01');
    if (row && !editions.some((e) => e.id === row.box?.version))
      warn(
        'Este encargo no indica una versión MINIYO. Revisa la gama y el color antes de imprimir.'
      );
    setView(0);
  }
  async function upload(f: File) {
    warn('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 20 * 1024 * 1024) {
      warn('Elige un PNG, JPG o WebP de hasta 20 MB.');
      return;
    }
    wait(true);
    try {
      const reader = new FileReader();
      const url = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
      const img = new Image();
      img.src = url;
      await img.decode();
      if (img.naturalWidth * img.naturalHeight > 40000000) throw Error();
      setImage(url);
      setFile(f.name);
      reset();
      setView(1);
    } catch {
      warn('No pude abrir la imagen. Prueba con un PNG de menos de 40 megapíxeles.');
    } finally {
      wait(false);
    }
  }
  async function save(kind: 'pdf' | 'svg' | 'cut') {
    if (!svg.current || busy) return;
    if (kind !== 'cut' && !name.trim()) {
      warn('Escribe el nombre que irá en la caja.');
      return;
    }
    warn('');
    wait(true);
    try {
      const blob = await exportBox(svg.current, kind, guides);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download =
        boxFile(name, version) +
        (kind === 'cut' ? '-troquel.svg' : (guides ? '-guias' : '-arte') + '.' + kind);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch {
      warn(
        'No se pudo exportar la plantilla. Prueba con una imagen más pequeña o descarga el SVG.'
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="wb bx">
      <header>
        <div>
          <small>IMPRIMEARTE · {demo ? 'DEMO LOCAL' : 'MI TALLER'}</small>
          <h1>
            Estudio MINIYO<span>.</span>
          </h1>
        </div>
        <nav>
          <a href="#produccion">
            <ArrowLeft size={17} /> Mi taller
          </a>
          <a href="#rentabilidad">Rentabilidad</a>
        </nav>
      </header>
      <div className="bx-layout">
        <section className="bx-preview">
          <div role="group" aria-label="Vista de la caja">
            {boxViews.map(([v], i) => (
              <button type="button" aria-pressed={i === view} key={v} onClick={() => setView(i)}>
                {v}
              </button>
            ))}
          </div>
          <div className="bx-stage">
            <BoxArt
              svg={svg}
              view={view}
              name={name}
              note={note}
              number={number}
              image={image}
              edition={editionFor(version).name}
              ink={ink}
              scale={scale}
              offset={offset}
              vertical={vertical}
            />
          </div>
          <div className="bx-key">
            <span>Ventana</span>
            <span>Corte</span>
            <span>Pliegue</span>
          </div>
          <p>
            {image
              ? 'Imagen local · ' + file
              : 'Personaje de muestra · Sube tu ilustración para sustituirlo.'}
          </p>
        </section>
        <div className="bx-form">
          <h2>Personaliza la caja</h2>
          {figures.length > 0 && (
            <label>
              Encargo
              <select disabled={busy} value={job} onChange={(e) => load(e.target.value)}>
                <option value="">Caja independiente</option>
                {figures.map((j) => (
                  <option key={jobId(j)} value={jobId(j)}>
                    {j.orderId.slice(-8)} · {j.product}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="bx-pair">
            <label>
              Nombre
              <input
                value={name}
                maxLength={24}
                placeholder="Ej. Lucía"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Número
              <input
                value={number}
                inputMode="numeric"
                maxLength={4}
                onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))}
              />
            </label>
          </div>
          <label>
            Mensaje del reverso
            <input
              maxLength={55}
              placeholder="Tu historia en miniatura"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div role="group" aria-label="Versión">
            {editions.map((e, i) => (
              <button
                key={e.id}
                disabled={busy}
                aria-pressed={version === e.id}
                onClick={() => {
                  setVersion(e.id);
                  if (!job) setInk(i);
                }}
              >
                {e.name} · {e.cm} cm
              </button>
            ))}
          </div>
          <section className="bx-manual" aria-label="Personaje MINIYO">
            <strong>Attitude 08 · Taller manual</strong>
            <p>
              Abre el proyecto MINIYO en Codex y adjunta la foto del pedido. Para generar un PNG
              transparente, añade este texto al mensaje.
            </p>
            {activeJob && !demo && (
              <a
                href={'/admin/orders/' + encodeURIComponent(activeJob.orderId)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir pedido y consultar la foto ↗
              </a>
            )}
            <label>
              Instrucción para Codex
              <input
                readOnly
                onFocus={(event) => event.target.select()}
                value={'$miniyo ' + editionFor(version).name + ' para caja, fondo transparente'}
              />
            </label>
            <p>Revisa el personaje y súbelo abajo para colocarlo en la caja.</p>
          </section>
          <div className="bx-colors">
            {inks.slice(0, 3).map((c, i) => (
              <button
                key={c.name}
                title={c.name}
                aria-label={c.name}
                aria-pressed={ink === i}
                style={{ background: c.main, color: c.text }}
                onClick={() => setInk(i)}
              >
                {ink === i && <Check size={18} />}
              </button>
            ))}
            <select
              aria-label="Color de la caja"
              value={ink}
              onChange={(e) => setInk(Number(e.target.value))}
            >
              {inks.map((c, i) => (
                <option key={c.name} value={i}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <label className="bx-file">
            <Upload size={19} />
            {image ? 'Cambiar personaje' : 'Subir personaje'}
            <input
              disabled={busy}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void upload(f);
              }}
            />
          </label>
          <p>
            Usa un PNG transparente para conservar el fondo de la caja. La imagen se procesa en este
            navegador y se borra al salir.
          </p>
          <details
            onToggle={(e) => {
              if (e.currentTarget.open) setView(0);
            }}
          >
            <summary>Ajustar el personaje de la ventana</summary>
            <label>
              Escala · {Math.round(scale * 100)} %
              <input
                type="range"
                min=".65"
                max="1.4"
                step=".01"
                value={scale}
                onChange={(e) => zoom(+e.target.value)}
              />
            </label>
            <label>
              Horizontal
              <input
                type="range"
                min="-230"
                max="240"
                value={offset}
                onChange={(e) => move(+e.target.value)}
              />
            </label>
            <label>
              Vertical
              <input
                type="range"
                min="-280"
                max="280"
                value={vertical}
                onChange={(e) => shift(+e.target.value)}
              />
            </label>
            <button onClick={reset}>
              <RotateCcw size={14} /> Restablecer
            </button>
          </details>
          <div className="bx-print">
            <h2>Impresión</h2>
            <p>
              Plantilla fija para las tres versiones. Caja de 114 × 87 × 158 mm aprox. Hoja de 419,4
              × 372,6 mm. Imprime al 100 % y prueba el encaje antes de producir.
            </p>
            <label>
              <input type="checkbox" checked={guides} onChange={(e) => mark(e.target.checked)} />{' '}
              Incluir guías en el diseño
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="bx-main" disabled={busy} onClick={() => save('pdf')}>
              <Download size={18} />
              {busy ? 'Preparando…' : 'Descargar PDF · 300 ppp'}
            </button>
            <div className="bx-links">
              <button disabled={busy} onClick={() => save('svg')}>
                Diseño SVG
              </button>
              <button disabled={busy} onClick={() => save('cut')}>
                Solo troquel SVG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
