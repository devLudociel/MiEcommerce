import { getCarrierInfo, type OrderData } from '../../lib/firebase';
import { progress, localDate, phases } from '../../lib/orderProgress';
import { askWorkshop } from '../../lib/featuredProducts';

export default function ShipmentTracking({
  order,
  compact = false,
}: {
  order: OrderData;
  compact?: boolean;
}) {
  const method = (order.shippingInfo as { shippingMethodName?: string } | undefined)
    ?.shippingMethodName;
  const { history, label, step, pickup } = progress({
    ...order,
    deliveryMode: order.deliveryMode ?? (/recogida/i.test(method || '') ? 'pickup' : undefined),
  });
  const carrier =
    order.trackingNumber && order.carrier
      ? getCarrierInfo(order.carrier, encodeURIComponent(order.trackingNumber))
      : null;
  return (
    <section className="shipment" aria-label="Estado del pedido">
      <strong data-alert={step < 0}>{label}</strong>
      {step >= 0 && (
        <ol>
          {[
            'Recibido',
            'Confirmado',
            'En taller',
            pickup ? 'Recogida' : 'Envío',
            pickup ? 'Recogido' : 'Entregado',
          ].map((name, i) => (
            <li key={name} data-reached={i <= step} aria-current={step === i ? 'step' : undefined}>
              {name}
            </li>
          ))}
        </ol>
      )}
      {!compact && (
        <>
          {step >= 0 && step < 4 && order.estimatedDelivery && !pickup && (
            <p>Entrega estimada · {localDate(order.estimatedDelivery)}</p>
          )}
          {order.trackingNumber && !pickup && (
            <p>
              Seguimiento · <b>{order.trackingNumber}</b>{' '}
              {carrier?.url && (
                <a href={carrier.url} target="_blank" rel="noreferrer">
                  Ver en {carrier.name} ↗
                </a>
              )}
            </p>
          )}
          {history.length > 0 && (
            <div className="shipment-events">
              {history.map((event, i) => (
                <p key={i}>
                  <b>
                    {phases[event.status]?.[0]} · {localDate(event.timestamp)}
                  </b>{' '}
                  {event.location}
                  <br />
                  {event.description}
                </p>
              ))}
            </div>
          )}
          <a
            href={askWorkshop('¡Hola! Quería consultar mi pedido ' + (order.id ?? '') + '.')}
            target="_blank"
            rel="noreferrer"
          >
            Consultar este pedido por WhatsApp ↗
          </a>
        </>
      )}
    </section>
  );
}
