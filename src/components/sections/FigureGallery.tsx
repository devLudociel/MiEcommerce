import { useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Maximize2, X, Images } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';

import { commissions, commissionLink } from '../../lib/figureGallery';
import './figure-gallery.css';
import { askWorkshop } from '../../lib/featuredProducts';

const portfolioPhotos = [
  ['grabado', 'Madera', 'Un recuerdo en madera', 'Caja con un escudo grabado en la tapa.'],
  [
    'despedida',
    'Textiles',
    'El equipo de la novia',
    'Camisetas con frases a juego para una despedida.',
  ],
  [
    'gato',
    'Miniaturas',
    'Bigotes en miniatura',
    'Un gato negro con los ojos amarillos y el pecho blanco.',
  ],
  [
    'fiesta',
    'Chuches',
    'Una mesa de fiesta',
    'Un mismo diseño en distintos formatos para celebrar un cumpleaños.',
  ],
  [
    'valeria',
    'Madera',
    'Una caja para Valeria',
    'Tapa con el nombre en relieve y divisiones interiores.',
  ],
  ['coche', 'Miniaturas', 'Un coche a escala', 'Una miniatura con el acabado dorado del original.'],
  [
    'chocolate',
    'Chuches',
    'Un detalle para cada invitado',
    'Chocolatinas con un envoltorio personalizado.',
  ],
  [
    'envoltorios',
    'Chuches',
    'Un cumpleaños a todo color',
    'Envoltorios de chocolatinas con el nombre de la celebración.',
  ],
] as const;
const originals = portfolioPhotos.filter(p=>p[1]==='Textiles').map(([id, category, title, detail]) => ({
  id,
  category,
  title,
  detail,
  alt: detail,
  thumb: '/tienda/trabajo-' + id + '.webp',
  src: '/tienda/trabajo-' + id + '.webp',
}));
export type GalleryPhoto = {
  id: string;
  category: string;
  title: string;
  detail: string;
  alt: string;
  thumb: string;
  src: string;
};

export default function FigureGallery({
  compact = false,
  portfolio = false,
  extra = [],
}: {
  compact?: boolean;
  portfolio?: boolean;
  extra?: GalleryPhoto[];
}) {
  const [filter, selectFilter] = useState('Todos');
  const figures = commissions.map((item) => ({ ...item, category: 'Figuras' }));
  const all = portfolio
    ? [
        figures[0]!,
        ...originals.slice(0, 4),
        figures[1]!,
        ...originals.slice(4, 6),
        figures[2]!,
        ...originals.slice(6),
        ...extra,
      ]
    : figures;
  const photos = all.filter((p) => filter === 'Todos' || p.category === filter);
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, select] = useState(-1);
  const current = photos[index];
  const move = (delta: number) => select((i) => (i + delta + photos.length) % photos.length);
  const open = (i: number) => {
    select(i);
    dialog.current?.showModal();
  };
  const consult =
    commissionLink(current?.src) ||
    askWorkshop(
      '¡Hola! Me inspira el trabajo «' +
        current?.title +
        '» de vuestra galería. ¿Podéis orientarme sobre el precio?'
    );
  return (
    <>
      {compact ? (
        <button className="ia-show-examples" type="button" onClick={() => open(0)}>
          <Images size={17} />
          Ver ejemplos del taller
        </button>
      ) : (
        <section className="ia-work ia-wrap" id="figuras" aria-labelledby="ia-work-title">
          {portfolio ? (
            <div className="portfolio-head">
              <h1 id="ia-work-title">
                Hecho en La Palma<span>.</span>
              </h1>
              <p>Encargos del taller. Abre una foto para verla de cerca y pedir algo parecido.</p>
              <div role="group" aria-label="Filtrar trabajos">
                {['Todos', ...new Set(all.map((item) => item.category))].map((name) => (
                  <button
                    key={name}
                    aria-pressed={filter === name}
                    onClick={() => {
                      selectFilter(name);
                      select(-1);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ia-work-head">
              <div>
                <h2 id="ia-work-title">Figuras pintadas a mano</h2>
                <p>
                  En nuestro taller de La Palma, cada figura empieza con una foto. Mira algunos
                  encargos especiales.
                </p>
              </div>
              <a href="/galeria">
                Ver toda la galería <ArrowRight size={18} />
              </a>
            </div>
          )}
          <div className="ia-work-grid">
            {photos.map((item, i) => (
              <button
                type="button"
                key={item.id}
                onClick={() => open(i)}
                aria-label={'Ampliar · ' + item.title}
              >
                <div>
                  <img width={600} height={600} loading="lazy" src={item.thumb} alt={item.alt} />
                  <span>
                    <Maximize2 size={17} />
                  </span>
                </div>
                <b>{item.title}</b>
                <p>{item.detail}</p>
              </button>
            ))}
          </div>
          {portfolio ? (
            <p className="ia-work-note">
              Las fotos de figuras de resina se han retocado con IA. Los encargos de la galería se
              muestran como referencia.
            </p>
          ) : (
            <p className="ia-work-note">
              Fotos del taller retocadas con IA. Consulta el precio de los encargos con varias
              figuras, mascotas o vehículos.
            </p>
          )}
        </section>
      )}
      <dialog
        className="ia-viewer"
        ref={dialog}
        aria-label="Ejemplos del taller"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') move(1);
          if (e.key === 'ArrowLeft') move(-1);
        }}
      >
        {current && (
          <>
            <div className="ia-viewer-photo">
              <img src={current.src} alt={current.alt} loading="lazy" width={1200} height={1200} />
              <button
                type="button"
                aria-label="Cerrar ejemplo"
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
              <button type="button" aria-label="Ejemplo anterior" onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
              <button type="button" aria-label="Ejemplo siguiente" onClick={() => move(1)}>
                <ChevronRight />
              </button>
            </div>
            <div className="ia-viewer-info" aria-live="polite">
              <small>
                {current.category} · {index + 1} / {photos.length}
              </small>
              <h3>{current.title}</h3>
              <p>{current.detail}</p>
              {!portfolio && (
                <p>Cuéntanos qué figuras y accesorios tienes en mente para consultar el precio.</p>
              )}
              <a href={consult} target="_blank" rel="noreferrer">
                <FaWhatsapp size={20} />
                Pedir presupuesto
              </a>
              {commissionLink(current.src) && <small>Foto del taller retocada con IA.</small>}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
