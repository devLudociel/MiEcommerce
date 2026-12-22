import { styles, packs, reyes, miniTotal } from '../../lib/miniPack';
import { displayPrice, askWorkshop } from '../../lib/featuredProducts';
import { MiniSelector } from './Miniyo';
import './pack.css';
type Props = {
  styleId: string;
  setStyleId: (s: string) => void;
  edition: string;
  setEdition: (s: string) => void;
  quantity: number;
  setQuantity: (n: number) => void;
};
export function PackPicker({
  styleId,
  setStyleId,
  edition,
  setEdition,
  quantity,
  setQuantity,
}: Props) {
  const promo = edition === 'original' && reyes();
  return (
    <div className="mp">
      <strong>Elige el estilo</strong>
      <div className="mp-options">
        {styles.map((s, i) => (
          <button
            type="button"
            key={s.id}
            aria-pressed={styleId === s.id}
            onClick={() => setStyleId(s.id)}
          >
            <div className="mp-portrait">
              <img alt="" style={{ left: i ? '-100%' : '0' }} src="/tienda/mini-01-Estilos.webp" />
            </div>
            {s.name}
            <small>{s.detail}</small>
          </button>
        ))}
      </div>
      <strong>Elige el tamaño</strong>
      <MiniSelector value={edition} choose={setEdition} />
      <strong>{promo ? 'Packs de Reyes · Original 11 cm' : '¿Cuántas figuras quieres?'}</strong>
      <div className="mp-options mp-count">
        {[1, ...packs.map((p) => p.count)].map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={quantity === n}
            onClick={() => setQuantity(n)}
          >
            {n} {n === 1 ? 'figura' : 'figuras'}
            <small>{displayPrice(miniTotal(edition, n))}</small>
          </button>
        ))}
      </div>
      <p>
        {promo ? 'Hasta el 6 de enero. ' : ''}Un estilo y tamaño por conjunto. Personaliza cada
        figura por separado.{' '}
        <a
          href={askWorkshop(
            'Quiero combinar estilos o pedir más de cuatro figuras MINIYO. ¿Me ayudas?'
          )}
        >
          ¿Quieres combinar estilos o pedir más de cuatro?
        </a>
      </p>
    </div>
  );
}
