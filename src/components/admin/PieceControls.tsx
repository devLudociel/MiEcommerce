import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import {
  steps,
  routeFor,
  currentStage,
  whatsappPhone,
  drafts,
  type Piece,
  type Stage,
} from '../../lib/production/stages';
import './piece-controls.css';
const labels = {
  photos: 'Pedir fotos',
  proposal: 'Enviar propuesta',
  approved: 'Confirmar aprobación',
  ready: 'Avisar de que está listo',
  tracking: 'Enviar seguimiento',
};
export function Messages({
  phone,
  messages,
  demo = false,
}: {
  phone?: string;
  messages: Partial<Record<keyof typeof labels, string>>;
  demo?: boolean;
}) {
  const number = whatsappPhone(String(phone || ''));
  const [text, set] = useState('');
  const [active, choose] = useState<keyof typeof labels>();
  return (
    <div className="pc-wa">
      <strong>
        <MessageCircle size={16} /> WhatsApp{' '}
        {demo ? ' · Simulación' : number ? ' · +' + number : ''}
      </strong>
      <div>
        {(Object.keys(messages) as (keyof typeof labels)[]).map((k) => (
          <button
            type="button"
            aria-pressed={active === k}
            key={k}
            onClick={() => {
              choose(k);
              set(messages[k] || '');
            }}
          >
            {labels[k]}
          </button>
        ))}
      </div>
      {active && (
        <>
          <textarea
            aria-label="Mensaje de WhatsApp"
            rows={5}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          {active === 'proposal' && <small>Adjunta la imagen en WhatsApp antes de enviar.</small>}
          {demo ? (
            <small>Ejemplo local. No se abre WhatsApp ni se envía el mensaje.</small>
          ) : !number ? (
            <small>Falta un teléfono válido. Puedes copiar el texto.</small>
          ) : (
            text.trim() && (
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={'https://wa.me/' + number + '?text=' + encodeURIComponent(text)}
              >
                Abrir WhatsApp
              </a>
            )
          )}
          <small>Revisa el mensaje y envíalo tú. La etapa se guarda aparte.</small>
        </>
      )}
    </div>
  );
}
export function PieceControls({
  piece,
  phone,
  customer,
  demo,
  busy,
  change,
  closed,
  position,
  allowReady = false,
}: {
  piece: Piece;
  phone?: string;
  customer?: string;
  demo?: boolean;
  busy?: boolean;
  change?: (s: Stage) => void;
  closed?: boolean;
  position: number;
  allowReady?: boolean;
}) {
  const route = routeFor(piece),
    current = currentStage(piece);
  const [draft, set] = useState(current);
  const figure = route.includes('model');
  const messages = drafts(
    (figure ? 'la figura ' : 'el artículo ') +
      position +
      ' (' +
      (piece.name || piece.productName || 'personalizado') +
      ')',
    customer || '',
    figure
  );
  return (
    <div className="pc">
      {!closed && (
        <>
          <label>
            Etapa de producción
            <select
              name="stage"
              disabled={busy}
              value={change ? current : draft}
              onChange={(e) => {
                const s = e.target.value as Stage;
                if (change) change(s);
                else set(s);
              }}
            >
              {route.map((s, i) => (
                <option
                  key={s}
                  value={s}
                  disabled={i > route.indexOf('approved') && !piece.approvedAt && s !== current}
                >
                  {i + 1} · {steps[s]}
                </option>
              ))}
            </select>
          </label>
          {!piece.approvedAt && current !== 'ready' && (
            <small>
              Guarda «Diseño aprobado» cuando el cliente dé el visto bueno para habilitar la
              fabricación.
            </small>
          )}
        </>
      )}
      {piece.approvedAt && (
        <small>
          ✓ Aprobado el{' '}
          {new Date(piece.approvedAt).toLocaleString('es-ES', { timeZone: 'Atlantic/Canary' })}
        </small>
      )}
      {!closed && (
        <Messages
          phone={phone}
          demo={demo}
          messages={{
            photos: messages.photos,
            proposal: messages.proposal,
            ...(piece.approvedAt ? { approved: messages.approved } : {}),
            ...(allowReady && current === 'ready' ? { ready: messages.ready } : {}),
          }}
        />
      )}
    </div>
  );
}
