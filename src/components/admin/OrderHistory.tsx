import { useState } from 'react';
import { History, BellRing } from 'lucide-react';
import type { Entry } from '../../lib/production/history';
import './order-history.css';

export default function OrderHistory({
  entries,
  notice,
  id,
  reload,
}: {
  entries: Entry[];
  notice?: string;
  id: string;
  reload: () => Promise<void>;
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState(false);
  const sorted = entries
    .slice()
    .reverse()
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  async function done() {
    if (!confirm('¿Confirmas que ya has avisado al cliente? Solo se registrará en el historial.'))
      return;
    set(true);
    fail(false);
    try {
      const { auth } = await import('../../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/notice-done', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw Error();
      await reload();
    } catch {
      fail(true);
    } finally {
      set(false);
    }
  }
  return (
    <section className="ia-history">
      {notice && ['manual', 'failed', 'pending'].includes(notice) && (
        <div className="ia-reminder">
          <strong>
            <BellRing size={16} /> {notice === 'manual' ? 'Avisar al cliente' : 'Revisar el aviso'}
          </strong>
          <p>
            {notice === 'manual'
              ? 'El pedido completo está listo. Usa el mensaje de WhatsApp de la ficha.'
              : 'No se ha confirmado el correo. Comprueba el envío antes de contactar al cliente.'}
          </p>
          <button disabled={busy} onClick={done}>
            Ya he avisado al cliente
          </button>
          {error && <p role="alert">Actualiza el pedido para comprobar el aviso.</p>}
        </div>
      )}
      <details open className="ia-fold">
        <summary>
          <History size={17} /> Historial · {entries.length}
        </summary>
        <ol>
          {sorted.map(({ at, title, detail }, i) => (
            <li key={at + i}>
              <time dateTime={at}>
                {new Date(at).toLocaleString('es-ES', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Atlantic/Canary',
                })}
              </time>
              <b>{title}</b>
              {detail && <p>{detail}</p>}
            </li>
          ))}
        </ol>
        <small>Hora de Canarias · últimos 200 cambios</small>
      </details>
    </section>
  );
}
