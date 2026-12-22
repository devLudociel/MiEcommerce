import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Copy } from 'lucide-react';
import type { OrderData } from '../../types/firebase';
import AddressLabel from './AddressLabel';

type Props = {
  order: Pick<OrderData, 'id' | 'shippingInfo'> & { customerPhone?: string };
  uid?: string;
};

export default function ShippingTools({ order, uid }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState({ label: '', manual: '' });
  const fallback = useRef<HTMLTextAreaElement>(null);
  const sequence = useRef(0);
  const s = order.shippingInfo;
  const rawFields: [string, string | undefined][] = [
    ['Nombre', s?.firstName],
    ['Apellidos', s?.lastName],
    ['Dirección', s?.address],
    ['Código postal', s?.zipCode],
    ['Localidad', s?.city],
    ['Provincia', s?.state],
    ['País', s?.country],
    ['Correo electrónico', s?.email],
    ['Teléfono', s?.phone || order.customerPhone],
  ];
  const fields = rawFields.map(([label, value]) => [label, String(value ?? '').trim()] as const);
  const block = fields
    .filter(([, v]) => v)
    .map(([k, v]) => k + ': ' + v)
    .join('\n');

  useEffect(() => {
    if (feedback.manual) {
      fallback.current?.focus();
      fallback.current?.select();
    } else if (feedback.label) {
      const timer = window.setTimeout(() => setFeedback({ label: '', manual: '' }), 2500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [feedback]);

  async function copy(label: string, value: string) {
    const attempt = ++sequence.current;
    try {
      await navigator.clipboard.writeText(value);
      if (sequence.current === attempt) setFeedback({ label, manual: '' });
    } catch {
      if (sequence.current === attempt) setFeedback({ label, manual: value });
    }
  }
  const action = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold';
  return (
    <section
      aria-label="Herramientas de envío"
      className="my-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 print:hidden"
    >
      <div className="flex flex-wrap gap-2">
        <a
          className={action + ' bg-yellow-300 hover:bg-yellow-400'}
          href="https://mioficina.correos.es/es/es/home"
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir Mi Oficina en otra pestaña"
        >
          Abrir Correos <ArrowUpRight size={18} aria-hidden="true" />
        </a>
        <button
          type="button"
          className={
            action + ' bg-purple-100 text-purple-900 hover:bg-purple-200 disabled:opacity-50'
          }
          disabled={!block}
          onClick={() => copy('Datos de envío', block)}
        >
          <Copy size={17} aria-hidden="true" />
          Copiar datos de envío
        </button>
        <button
          type="button"
          className={action + ' bg-slate-100 hover:bg-slate-200'}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Copiar por campos{' '}
          <ChevronDown size={18} aria-hidden="true" className={expanded ? 'rotate-180' : ''} />
        </button>
        <AddressLabel order={order} uid={uid} />
      </div>
      <p className="mt-3 text-sm text-slate-600">
        Mi Oficina se abre en otra pestaña. Pega allí los datos del destinatario. El pedido seguirá
        en la misma etapa.
      </p>
      {expanded && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map(([label, value]) => (
            <button
              type="button"
              key={label}
              aria-label={'Copiar ' + label}
              disabled={!value}
              onClick={() => copy(label, value)}
              className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-purple-50 disabled:opacity-50"
            >
              <span className="min-w-0">
                <span className="block text-xs font-bold text-slate-600">{label}</span>
                <span className="block break-words">{value || 'Sin datos'}</span>
              </span>
              {value && <Copy size={17} aria-hidden="true" className="shrink-0 text-purple-800" />}
            </button>
          ))}
        </div>
      )}
      <div role="status" className="text-sm font-bold">
        {feedback.label && (
          <p className="mt-2">
            {feedback.manual
              ? 'Copia el texto seleccionado con Ctrl+C o con el menú del dispositivo.'
              : 'Copiado · ' + feedback.label}
          </p>
        )}
      </div>
      {feedback.manual && (
        <textarea
          ref={fallback}
          className="mt-2 w-full rounded-lg border p-2"
          aria-label="Texto para copiar manualmente"
          readOnly
          rows={feedback.manual.split('\n').length}
          value={feedback.manual}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
    </section>
  );
}
