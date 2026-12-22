import { useState } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import { askWorkshop } from '../../lib/featuredProducts';
const photos = ['tirma', 'pringles', 'papas'];
const formats = [
  'Chocolatinas Tirma',
  'Pringles pequeñas decoradas',
  'Papas de bolsa personalizadas',
];
export default function Treats() {
  const [choice, choose] = useState(0);
  const [qty, set] = useState('14');
  const [theme, write] = useState('');
  const n = Number(qty);
  const tirma = choice === 0;
  const valid = Number.isSafeInteger(n) && n >= (tirma ? 14 : 1) && n <= 9999;
  const amount = ((n * 120) / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
  const message =
    '¡Hola! Me interesan ' +
    qty +
    ' unidades de ' +
    formats[choice] +
    '. ' +
    (theme.trim() ? 'La temática es ' + theme.trim() + '. ' : '') +
    '¿Podéis confirmarme el precio y la fecha disponible?';
  return (
    <section className="ia-wrap py-5 md:py-8">
      <a href="/categoria/eventos">← Volver a Chuches</a>
      <div className="grid md:grid-cols-2 gap-4 md:gap-8 lg:gap-16 mt-4 items-start">
        <figure>
          <img
            src={'/tienda/coleccion/' + photos[choice] + '.webp'}
            alt={formats[choice] + ' con el nombre de Leo y un sol sonriente'}
            width={619}
            height={619}
            className="rounded-3xl mx-auto w-full max-w-52 md:max-w-none"
          />
          <figcaption className="text-center text-sm mt-3">Ejemplo generado con IA</figcaption>
        </figure>
        <div className="space-y-3 md:space-y-5">
          <h1
            style={{ fontFamily: 'var(--display)' }}
            className="text-3xl lg:text-5xl font-extrabold tracking-tight"
          >
            Chuches personalizadas
          </h1>
          <p>Elige el formato para tu fiesta.</p>
          <div className="grid gap-2">
            {formats.map((f, i) => (
              <button
                type="button"
                className="rounded-2xl border border-solid border-gray-300 flex items-center gap-3 p-2 text-left font-semibold aria-pressed:bg-[#eee2ff] aria-pressed:border-black"
                aria-pressed={i === choice}
                key={f}
                onClick={() => {
                  choose(i);
                  set(i === 0 ? '14' : '');
                }}
              >
                <img
                  alt=""
                  width={44}
                  height={44}
                  className="rounded-xl shrink-0"
                  src={'/tienda/coleccion/' + photos[i] + '-sm.webp'}
                />
                {f}
              </button>
            ))}
          </div>
          <label className="block font-bold">
            Cantidad deseada
            <input
              className="block border p-3 w-full rounded-xl mt-1"
              type="number"
              min={tirma ? 14 : 1}
              max={9999}
              value={qty}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <p aria-live="polite">
            {tirma
              ? '1,20 € por unidad · Mínimo 14 unidades' +
                (valid ? ' · Total sin envío ' + amount : '')
              : 'Consulta el mínimo y el precio con el taller.'}
          </p>
          <label className="block font-bold">
            Temática (opcional)
            <input
              className="block border p-3 w-full rounded-xl mt-1 font-normal"
              placeholder="Ej. dinosaurios, fútbol, espacio…"
              maxLength={180}
              value={theme}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          {valid ? (
            <a className="ia-cta" href={askWorkshop(message)} target="_blank" rel="noreferrer">
              <FaWhatsapp />
              Consultar por WhatsApp
            </a>
          ) : (
            <p role="status">Indica una cantidad válida para preparar tu consulta.</p>
          )}
        </div>
      </div>
    </section>
  );
}
