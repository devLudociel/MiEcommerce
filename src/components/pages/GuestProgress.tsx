import { useEffect, useState } from 'react';
import {
  Check,
  Package,
  RefreshCw,
  MessageCircle,
  LockKeyhole,
  Truck,
  Brush,
  CreditCard,
  House,
  Store,
  Clock3,
} from 'lucide-react';
import type { Progress } from '../../lib/orders/guestTracking';
import { askWorkshop } from '../../lib/featuredProducts';
import './guestProgress.css';

export default function GuestProgress() {
  const [order, setOrder] = useState<Progress | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const ticket = location.hash.slice(1);
    const retry = () => {
      setOrder(null);
      refresh((n) => n + 1);
    };
    window.addEventListener('hashchange', retry);
    setError('');
    setBusy(true);
    const timer = window.setTimeout(() => controller.abort(), 12000);
    let live = true;
    const invalid =
      'Abre el enlace privado que te enviamos por correo o WhatsApp. Si ha caducado, pídenos uno nuevo por WhatsApp.';
    async function load() {
      try {
        if (!ticket) {
          setError(invalid);
          return;
        }
        const res = await fetch('/api/guest-tracking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket }),
          signal: controller.signal,
          cache: 'no-store',
          credentials: 'omit',
        });
        if (!live) return;
        if (res.status === 404) {
          setError(invalid);
          setOrder(null);
          return;
        }
        if (!res.ok) throw Error();
        const data = await res.json();
        if (live) setOrder(data);
      } catch {
        if (live)
          setError('No hemos podido actualizar tu pedido. Inténtalo de nuevo en unos instantes.');
      } finally {
        clearTimeout(timer);
        if (live) setBusy(false);
      }
    }
    load();
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('hashchange', retry);
    };
  }, [revision]);
  const phases = [
    ['Pago', CreditCard],
    ['Taller', Brush],
    ['Listo', Package],
    ...(order?.pickup ? [] : [['Envío', Truck] as const]),
    [order?.pickup ? 'Recogido' : 'Entregado', order?.pickup ? Store : House],
  ] as const;
  const current = order?.pickup && order.phase === 4 ? 3 : (order?.phase ?? 0);
  const ready = order?.items.filter((i) => i.ready).length;
  const carrier = order?.carrier.toLowerCase() || '';
  const link = carrier.includes('correos')
    ? 'https://www.correos.es/es/es/herramientas/localizador/envios'
    : carrier.includes('mrw')
      ? 'https://www.mrw.es/seguimiento_envios/buscador_de_envios.asp'
      : null;
  const message = order
    ? 'Hola, os escribo por mi pedido ' + order.reference + '.'
    : 'Hola, necesito ayuda para consultar mi pedido.';
  return (
    <div className="guest-page">
      <header>
        <div>
          <a href="/">
            <img src="/logoFac.png" width="38" height="38" alt="" />
            ImprimeArte
          </a>
          <span>
            <LockKeyhole size={15} /> Enlace privado
          </span>
        </div>
      </header>
      <main aria-busy={busy}>
        <div className="top">
          <strong>{order ? 'Pedido #' + order.reference : 'Seguimiento de pedido'}</strong>
          <button onClick={() => refresh((n) => n + 1)} disabled={busy}>
            <RefreshCw size={15} />
            {busy ? 'Consultando…' : 'Actualizar'}
          </button>
        </div>
        {error && (
          <section role="alert">
            <h1>Consulta tu pedido</h1>
            <p>{error}</p>
          </section>
        )}
        {order && !error && (
          <>
            <section className="summary" aria-live="polite">
              <span className="eyebrow">Estado del pedido</span>
              <h1>{order.heading}</h1>
              <p>{order.help}</p>
              {current >= 0 && (
                <ol>
                  {phases.map(([label, Icon], index) => {
                    const done = index < current || order.phase === 4;
                    return (
                      <li
                        key={label}
                        aria-current={index === current ? 'step' : undefined}
                        className={done ? 'done' : index === current ? 'active' : ''}
                      >
                        <span>{done ? <Check size={19} /> : <Icon size={18} />}</span>
                        {label}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
            {order.carrier && (
              <section className="shipping">
                <Truck />
                <div>
                  <b>{order.carrier}</b>
                  {order.tracking && (
                    <p>
                      Localizador · <strong>{order.tracking}</strong>
                    </p>
                  )}
                </div>
                {link && order.tracking && (
                  <a href={link} rel="noreferrer" target="_blank">
                    Localizar envío ↗
                  </a>
                )}
              </section>
            )}
            <div className="title">
              <h2>Tu pedido</h2>
              {current >= 0 && (
                <span>
                  Piezas listas · {ready} de {order.items.length}
                </span>
              )}
            </div>
            <section className="pieces">
              {order.items.map((item, i) => (
                <article key={i}>
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.detail}</p>
                  </div>
                  <strong className={item.ready ? 'ready' : item.approval ? 'approval' : ''}>
                    {item.ready ? <Check size={15} /> : <Clock3 size={15} />}
                    {item.label}
                  </strong>
                </article>
              ))}
            </section>
          </>
        )}
        <footer>
          <a href={askWorkshop(message)} target="_blank" rel="noreferrer">
            <MessageCircle size={19} />
            Hablar con el taller por WhatsApp
          </a>
          <p>
            Guarda el enlace para volver a consultar tu pedido.
            <br />
            Por privacidad, no compartas este enlace.
          </p>
        </footer>
      </main>
    </div>
  );
}
