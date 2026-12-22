import { editionFor, editions, miniPhotos, views } from '../../lib/miniyo';
import { displayPrice } from '../../lib/featuredProducts';
import './miniyo.css';

export function MiniViews({ slide, show }: { slide: number; show: (n: number) => void }) {
  return (
    <div className="my-views">
      <div role="group" aria-label="Comparar acabados">
        {[...views, 'Trabajos'].map((v, i) => (
          <button
            type="button"
            key={v}
            aria-pressed={Math.min(slide, views.length) === i}
            onClick={() => show(i)}
          >
            {v}
          </button>
        ))}
      </div>
      {slide < miniPhotos.length && (
        <p>
          {slide === 0
            ? 'Attitude 08 y Pop Clásico · Ejemplos orientativos'
            : slide > 3
              ? 'Ejemplos de conjuntos. Elige un estilo para todas las figuras.'
              : slide < 2
                ? 'De izquierda a derecha · 9, 11 y 14 cm. Imagen orientativa con IA.'
                : slide === 2
                  ? 'Ejemplos con IA. La caja Mini corresponde a Esencial. El bebé es un extra.'
                  : 'Ejemplos con IA. El bebé y la base de paisaje son extras opcionales.'}
        </p>
      )}
    </div>
  );
}
export function MiniSelector({ value, choose }: { value: string; choose: (id: string) => void }) {
  const selected = editionFor(value);
  return (
    <div className="my-picker">
      <div className="my-editions" role="group" aria-label="Elige el tamaño de tu MINIYO">
        {editions.map((e) => (
          <button
            type="button"
            key={e.id}
            aria-pressed={selected.id === e.id}
            onClick={() => choose(e.id)}
          >
            {e.id === 'original' && <small>Recomendada</small>}
            <strong>{e.name}</strong>
            <span>{e.cm} cm</span>
            <b>{displayPrice(e.price)}</b>
          </button>
        ))}
      </div>
      <div className="my-includes" aria-live="polite">
        <strong>
          {selected.name}
          {selected.id === 'original' ? ' · 10 € más que Esencial' : ''}
        </strong>
        <p>{selected.detail}</p>
      </div>
    </div>
  );
}
