import { useState } from 'react';
import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { featuredProducts } from '../../lib/featuredProducts';
import './photoCompare.css';
export default function PhotoCompare() {
  const [position, setPosition] = useState(55);
  return (
    <section className="ia-wrap ia-compare" id="de-foto-a-figura">
      <div className="ia-proof">
        <div
          className="ia-swipe-photo"
          style={{ clipPath: 'inset(0 ' + (100 - position) + '% 0 0)' }}
        />
        <div className="ia-divider" style={{ left: position + '%' }}>
          <span>
            <ArrowLeftRight size={21} />
          </span>
        </div>
        <input
          type="range"
          min="0"
          max="100"
          aria-label="Comparar la foto y la figura"
          aria-valuetext={position + ' % de foto y ' + (100 - position) + ' % de figura'}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
        />
      </div>
      <div className="ia-story">
        <h2>
          De tu foto <br />a tu figura.
        </h2>
        <p>
          Unas gafas, una cámara, esa sudadera que siempre llevas. Modelamos los detalles que te
          hacen reconocible y pintamos tu figura a mano en La Palma.
        </p>
        <p>
          <strong>Desliza la línea para comparar.</strong>
        </p>
        <div>
          <button onClick={() => setPosition(100)}>Ver foto</button>
          <button onClick={() => setPosition(0)}>Ver figura</button>
        </div>
        <small>Ejemplo ilustrativo generado con IA. Debajo puedes ver encargos del taller.</small>
        <a className="ia-cta" href={'/producto/' + featuredProducts[0].slug}>
          Crear mi figura <ArrowRight size={18} />
        </a>
      </div>
    </section>
  );
}
