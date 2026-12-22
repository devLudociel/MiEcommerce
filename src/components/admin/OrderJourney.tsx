import { isTrial } from '../../lib/production/trial';
import { workflow } from '../../lib/production/flow';
import './order-journey.css';
export default function OrderJourney({
  order,
  busy,
  onShip,
  onDeliver,
  demo = false,
  onAdvance,
}: {
  order: Parameters<typeof workflow>[0] & {
    id?: string;
    trackingNumber?: string;
    carrier?: string;
  };
  busy: boolean;
  onShip: () => void;
  onDeliver: () => void;
  demo?: boolean;
  onAdvance?: () => void;
}) {
  const f = workflow(order);
  const action = f.canShip ? 'Preparar envío' : f.canDeliver ? 'Confirmar entrega' : null;
  const steps = ['Revisión', 'Producción', 'Listo', ...(f.pickup ? [] : ['Enviado']), 'Entregado'];
  const step = f.pickup && f.stage === 4 ? 3 : f.stage;
  return (
    <section className="oj" aria-label="Recorrido del pedido">
      <div className="oj-top">
        <div>
          <small>
            {demo ? 'SIMULACIÓN · ' : ''}PEDIDO #{order.id?.slice(0, 8).toUpperCase()}
          </small>
          <h2>{f.label}</h2>
        </div>
        {action ? (
          <button disabled={busy} onClick={f.canShip ? onShip : onDeliver}>
            {action}
          </button>
        ) : (
          f.active &&
          (demo ? (
            <button disabled={busy} onClick={onAdvance}>
              {!f.paid
                ? 'Simular pago'
                : f.missing
                  ? 'Simular archivo recibido'
                  : order.items?.some((i) => i.productionStatus === 'pending')
                    ? 'Empezar producción'
                    : 'Marcar listo'}
            </button>
          ) : (
            <a href={'/admin/produccion?pedido=' + encodeURIComponent(order.id || '')}>
              Abrir en producción →
            </a>
          ))
        )}
      </div>
      {(f.active || f.stage > 2) && (
        <ol>
          {steps.map((s, i) => (
            <li key={s} data-done={i <= step} aria-current={i === step ? 'step' : undefined}>
              {s}
            </li>
          ))}
        </ol>
      )}
      <p>
        {isTrial(order.id) ? 'Pago simulado' : f.paid ? 'Pago confirmado' : 'Pago sin confirmar'} ·{' '}
        {f.ready} de {f.total} trabajos terminados{f.method ? ' · ' + f.method : ''}
      </p>
      {f.active && !f.paid && <p>Comprueba el cobro antes de fabricar.</p>}
      {f.active && f.missing > 0 && (
        <p>Faltan archivos en {f.missing} trabajos. Revisa las fotos con el cliente.</p>
      )}
      {f.stage === 1 && <p>Marca cada artículo como listo cuando termines de fabricarlo.</p>}
      {f.stage === 2 && (
        <p>
          {f.pickup
            ? 'Confirma la entrega cuando el cliente recoja el pedido.'
            : 'Comprueba el contenido y la dirección antes de enviar el pedido completo.'}
        </p>
      )}
      {order.trackingNumber && (
        <p>
          Seguimiento · {order.carrier} · {order.trackingNumber}
        </p>
      )}
    </section>
  );
}
