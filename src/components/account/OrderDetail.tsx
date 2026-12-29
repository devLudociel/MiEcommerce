import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, type OrderData } from '../../lib/firebase';
import { safeImageSrc } from '../../lib/placeholders';
import { displayPrice } from '../../lib/featuredProducts';
import {usePublicCatalog} from '../hooks/usePublicCatalog';
import { localDate } from '../../lib/orderProgress';
import { logger } from '../../lib/logger';
import ShipmentTracking from './ShipmentTracking';
import CustomizationDetails from '../cart/CustomizationDetails';

export default function OrderDetail({ orderId }: { orderId?: string }) {
  const {products}=usePublicCatalog();const workshopCategory=(slug?:string)=>products.some(p=>p.slug===slug);
  const [order, setOrder] = useState<(OrderData & { bundleDiscount?: number }) | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let request: AbortController | undefined;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      request?.abort();
      setOrder(null);
      setError('');
      if (!user || !orderId) return;
      request = new AbortController();
      const signal = request.signal;
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/get-order?orderId=' + encodeURIComponent(orderId), {
          headers: { Authorization: 'Bearer ' + token },
          signal,
        });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!signal.aborted) setOrder(data);
      } catch {
        if (!signal.aborted)
          setError('No pudimos abrir este pedido. Comprueba tu sesión y vuelve a intentarlo.');
      }
    });
    return () => {
      unsubscribe();
      request?.abort();
    };
  }, [orderId]);
  const handleDownloadInvoice = async () => {
    if (!order?.id) return;

    try {
      // Get the ID token from the current user
      const user = auth.currentUser;
      if (!user) {
        logger.error('[OrderDetail] No authenticated user found');
        alert('Debes iniciar sesión para descargar la factura');
        return;
      }

      const token = await user.getIdToken();

      // Fetch the invoice with authentication
      const response = await fetch(
        `/api/generate-invoice?orderId=${encodeURIComponent(order.id)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Error: ${response.status} ${response.statusText}`);
      }

      // Download the PDF
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Factura-${order.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      logger.info('[OrderDetail] Invoice downloaded successfully', { orderId: order.id });
    } catch (error) {
      logger.error('[OrderDetail] Error downloading invoice', error);
      alert('Error al descargar la factura. Por favor, inténtalo de nuevo.');
    }
  };

  if (error)
    return (
      <div role="alert">
        {error} <a href="/account/orders">Volver a mis pedidos</a>
      </div>
    );
  if (!order) return <p role="status">Cargando pedido…</p>;
  const info = order.shippingInfo as OrderData['shippingInfo'] & {
    fullName?: string;
    shippingMethodName?: string;
  };
  const paymentNames: Record<string, string> = {
    card: 'Tarjeta',
    transfer: 'Transferencia',
    paypal: 'PayPal',
    cash: 'Efectivo',
    cod: 'Contra reembolso',
  };
  const amounts: [string, number][] = [
    ['Subtotal', order.subtotal],
    ['Descuento por lote', -(order.bundleDiscount || 0)],
    ['Cupón', -(order.couponDiscount || 0)],
    ['Monedero', -(order.walletDiscount || 0)],
    ['Impuestos', order.tax || 0],
    ['Entrega', order.shipping],
    ['Total', order.total],
  ];
  return (
    <div className="order-detail">
      <a href="/account/orders">← Mis pedidos</a>
      <h1>Pedido #{order.id?.slice(0, 8).toUpperCase()}</h1>
      <p>{localDate(order.createdAt)}</p>
      <ShipmentTracking order={order} />
      <section className="card">
        <h2>Tu pedido</h2>
        {order.items.map((row, i) => {
          const item = row as typeof row & { name?: string; price?: number };
          const price = Number(item.price ?? item.unitPrice ?? item.totalPrice / item.quantity);
          return (
            <div className="order-line" key={i}>
              <img src={safeImageSrc(item.image)} alt="" width={74} height={74} />
              <div>
                <h3>{item.name || item.productName}</h3>
                <p>
                  {item.quantity} ×{' '}
                  {Number.isFinite(price) ? displayPrice(price) : 'Importe no disponible'} ·{' '}
                  {Number.isFinite(price) && (
                    <b>{displayPrice(item.totalPrice ?? price * item.quantity)}</b>
                  )}
                </p>
                <CustomizationDetails customization={item.customization} />
                {item.productSlug && workshopCategory(item.productSlug) && (
                  <a href={'/producto/' + encodeURIComponent(item.productSlug)}>Volver a pedir →</a>
                )}
              </div>
            </div>
          );
        })}
      </section>
      <div className="order-columns">
        <section className="card">
          <h2>Entrega</h2>
          <p>{info.shippingMethodName}</p>
          <p>{info.fullName || [info.firstName, info.lastName].join(' ')}</p>
          {order.deliveryMode !== 'pickup' && (
            <p>
              {[info.address, info.zipCode, info.city, info.state, info.country]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
          <p>{info.email}</p>
          <p>{info.phone}</p>
        </section>
        <section className="card">
          <h2>Importe</h2>
          {amounts
            .filter(([name, value]) => value || ['Subtotal', 'Entrega', 'Total'].includes(name))
            .map(([name, value]) => (
              <p className="order-amount" key={name}>
                {name}
                <b>{displayPrice(value)}</b>
              </p>
            ))}
          <p>{paymentNames[order.paymentInfo?.method]}</p>
        </section>
      </div>
      <button className="ia-cta" onClick={handleDownloadInvoice}>
        Descargar factura ↓
      </button>
    </div>
  );
}
