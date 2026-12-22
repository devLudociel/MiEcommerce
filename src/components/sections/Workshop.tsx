import { useState } from 'react';
import { ArrowRight, Box, Clock3, Shirt, Sparkles } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { featuredProducts, askWorkshop,displayPrice } from '../../lib/featuredProducts';

import PhotoCompare from './PhotoCompare';
import FigureGallery from './FigureGallery';

import Collections from './Collections';

export default function Workshop() {
  const [shirt, setShirt] = useState(false);
  const item = featuredProducts[shirt ? 1 : 0];
  const order = '/producto/' + item.slug;
  return (
    <div className="ia-home">
      <section className={'ia-stage' + (shirt ? ' ia-peach' : '')} aria-label="Los más vendidos">
        <div className="ia-stage-body">
          <div className="ia-toggle" role="group" aria-label="Elige qué personalizar">
            <button aria-pressed={!shirt} onClick={() => setShirt(false)}>
              <Box size={17} />
              Figuras 3D
            </button>
            <button aria-pressed={shirt} onClick={() => setShirt(true)}>
              <Shirt size={17} />
              Camisetas
            </button>
          </div>
          <div aria-live="polite" className="ia-copy" key={item.slug}>
            <h1>
              {shirt ? 'Tu idea,' : 'Tu foto,'} <br />
              {shirt ? 'hecha ' : 'en versión '}
              <span>
                {shirt ? 'camiseta.' : 'mini.'}
                <svg viewBox="0 0 174 20" fill="none" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    d="M5 15Q68 1 169 10Q85 8 38 18"
                    stroke="currentColor"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </h1>
            <p>
              {shirt
                ? 'Elige la talla, el color y dónde estampar tu diseño. Calcula el precio al momento.'
                : 'Elige MINIYO Attitude 08 o Pop Clásico. Modelamos tu figura a partir de una foto y la pintamos a mano en La Palma.'}
            </p>
            <div className="ia-facts">
              {!shirt && (
                <>
                  <strong>Desde {displayPrice(item.price??0)}</strong>
                  <i />
                </>
              )}
              <Clock3 size={17} />
              {item.lead}
            </div>
          </div>
          <div className="ia-actions">
            <a className="ia-cta" href={order}>
              {item.action} <ArrowRight size={20} />
            </a>
            <a
              className="ia-help"
              href={askWorkshop(
                '¡Hola! Me gustaría consultar una duda sobre ' +
                  (shirt ? 'las camisetas estampadas.' : 'las figuras de resina personalizadas.')
              )}
              target="_blank"
              rel="noreferrer"
            >
              <FaWhatsapp size={19} />
              Consultar
            </a>
          </div>
        </div>
        <a className="ia-art" href={order} aria-label={item.action}>
          <img
            key={item.image}
            src={item.image}
            alt={item.alt}
            fetchPriority="high"
            width="1440"
            height="960"
          />
          {!shirt && (
            <svg className="ia-swipe" viewBox="0 0 140 95" aria-hidden="true">
              <path
                d="M6 80C22 23 84 14 69 44C58 64 36 33 78 19Q99 11 129 23M114 7L132 24L108 35"
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <svg className="ia-sparks" viewBox="0 0 72 76" aria-hidden="true">
            <path
              d="M14 40L23 10M32 46L58 23M42 61L65 58"
              stroke="currentColor"
              strokeWidth="7"
              strokeLinecap="round"
            />
          </svg>
        </a>
      </section>
      <Collections />
      <PhotoCompare />
      <FigureGallery />
      <section className="ia-team ia-wrap">
        <img
          src="/tienda/grupos.webp"
          width="1070"
          height="713"
          alt="Ejemplo de un equipo con el mismo diseño estampado en pecho y espalda"
          loading="lazy"
        />
        <div>
          <span>
            <Sparkles size={18} /> Empresas, equipos y eventos
          </span>
          <h2>Una camiseta para todo el grupo.</h2>
          <p>
            Cuéntanos cuántas prendas necesitas, en qué isla estás y para cuándo las quieres.
            Prepara tu consulta y envíanosla por WhatsApp.
          </p>
          <a className="ia-cta" href="/presupuesto-uniformes">
            Pedir presupuesto <ArrowRight size={20} />
          </a>
        </div>
      </section>
      <section className="ia-wrap ia-faq" id="ayuda">
        <div>
          <h2>Antes de pedir</h2>
          <a
            href={askWorkshop('Hola, tengo una duda antes de hacer mi pedido.')}
            target="_blank"
            rel="noreferrer"
          >
            <FaWhatsapp size={21} />
            Hablar con el taller
          </a>
        </div>
        <div>
          <details>
            <summary>¿Qué foto elijo para mi figura?</summary>
            <p>
              Busca una imagen nítida y con buena luz. Asegúrate de que se vean bien la cara, el
              pelo y los accesorios. Puedes indicar los detalles que quieras destacar al
              personalizarla.
            </p>
          </details>
          <details>
            <summary>¿Cuánto tarda mi pedido?</summary>
            <p>
              La fabricación de las figuras de resina lleva un mínimo de 5 días. Para las camisetas
              son 3 días. A ese plazo hay que sumarle el transporte. Si es para una fecha concreta,
              consúltanos antes de hacer el pedido.
            </p>
          </details>
          <details>
            <summary>¿Envían a mi isla?</summary>
            <p>
              Hacemos envíos a toda Canarias desde La Palma. Introduce el código postal en la compra
              para consultar las opciones y su coste antes de pagar.
            </p>
          </details>
          <details>
            <summary>¿Puedo encargar camisetas de varias tallas?</summary>
            <p>
              Sí. Selecciona las unidades de cada talla al configurar tu camiseta. Para equipaciones
              y eventos también puedes{' '}
              <a href="/presupuesto-uniformes">pedir un presupuesto para el grupo</a>.
            </p>
          </details>
        </div>
      </section>
    </div>
  );
}
