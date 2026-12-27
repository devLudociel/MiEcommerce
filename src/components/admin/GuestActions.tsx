import { whatsappPhone } from '../../lib/production/stages';
import { useState } from 'react';
import { Copy, Mail, Eye } from 'lucide-react';
import './order-desk.css';
export default function GuestActions({
  id,
  phone,
  email,
  token,
}: {
  id: string;
  phone?: string;
  email?: string;
  token: () => Promise<string>;
}) {
  const [busy, wait] = useState(false),
    [note, set] = useState(''),
    [manual, show] = useState('');
  const number = whatsappPhone(phone || '');
  const [draft, prepare] = useState('');
  async function run(action: 'view' | 'copy' | 'send' | 'draft') {
    if (
      busy ||
      (action === 'send' && !confirm('¿Enviar un enlace privado de seguimiento a ' + email + '?'))
    )
      return;
    const tab = action === 'view' ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    wait(true);
    set('');
    show('');
    try {
      const r = await fetch('/api/admin/guest-link', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: action === 'draft' ? 'copy' : action }),
        cache: 'no-store',
      });
      if (!r.ok) throw Error();
      if (action === 'send') {
        set('El servicio de correo ha aceptado el envío.');
        return;
      }
      const { url } = await r.json();
      if (new URL(url).origin !== location.origin || new URL(url).pathname !== '/seguimiento')
        throw Error();
      if (action === 'draft') {
        prepare(
          'https://wa.me/' +
            number +
            '?text=' +
            encodeURIComponent(
              '¡Hola! 😊 Ya hemos registrado tu pedido #' +
                id.slice(0, 8) +
                ' en ImprimeArte. Puedes seguirlo aquí sin crear cuenta. Guarda este enlace privado y no lo compartas. ' +
                url
            )
        );
        return;
      }
      if (tab) {
        tab.location.replace(url);
        return;
      }
      if (action === 'copy') {
        try {
          await navigator.clipboard.writeText(url);
          set('Enlace copiado. Compártelo solo con el cliente.');
          return;
        } catch {}
      }
      show(url);
    } catch {
      tab?.close();
      set(
        action === 'send'
          ? 'No se pudo confirmar el envío. Comprueba el correo antes de repetir.'
          : 'No se pudo crear el enlace. Comprueba la sesión y el pedido.'
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="ia-guest">
      <strong>Seguimiento de invitado</strong>
      {number &&
        (draft ? (
          <a href={draft} target="_blank" rel="noreferrer" className="font-bold text-green-800">
            Abrir WhatsApp · +{number} ↗
          </a>
        ) : (
          <button disabled={busy} onClick={() => run('draft')}>
            Preparar WhatsApp
          </button>
        ))}
      <button disabled={busy} onClick={() => run('view')}>
        <Eye size={16} />
        Vista del cliente
      </button>
      <button disabled={busy} onClick={() => run('copy')}>
        <Copy size={16} />
        Copiar enlace
      </button>
      <button disabled={busy || !email} onClick={() => run('send')}>
        <Mail size={16} />
        Reenviar por correo
      </button>
      {manual && (
        <input
          aria-label="Enlace privado"
          readOnly
          value={manual}
          onFocus={(e) => e.target.select()}
        />
      )}
      <small role="status">{busy ? 'Un momento…' : note || 'Enlace privado · 90 días'}</small>
    </div>
  );
}
