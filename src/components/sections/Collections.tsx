import { ArrowUpRight, ArrowRight } from 'lucide-react';
import { collections } from '../../lib/collections';
import './collections.css';

export default function Collections() {
  return (
    <section className="ia-wrap ia-gifts" id="colecciones" aria-labelledby="collections-title">
      <div className="ia-section-title">
        <h2 id="collections-title">Explora el taller</h2>
        <a href="/productos">
          Ver todo <ArrowRight size={18} />
        </a>
      </div>
      <div className="ia-families">
        {collections.map((c, i) => (
          <a
            key={c.slug}
            href={c.href}
            className={i < 3 ? 'ia-family' : 'ia-family-mini'}
            style={{ backgroundColor: c.color }}
          >
            <img src={c.photo} alt="" width="480" height="480" loading="lazy" />
            <div>
              <h3>{c.name}</h3>
              <p>{c.short}</p>
            </div>
            <span>
              <ArrowUpRight size={21} />
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
