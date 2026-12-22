import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, getUserOrdersPaginated, type OrderData } from '../../lib/firebase';
import { safeImageSrc } from '../../lib/placeholders';
import { displayPrice } from '../../lib/featuredProducts';
import { localDate } from '../../lib/orderProgress';
import ShipmentTracking from './ShipmentTracking';

type Page = Awaited<ReturnType<typeof getUserOrdersPaginated>>;
export default function OrdersPanel({ recent = false }: { recent?: boolean }) {
  const [uid, setUid] = useState<string>();
  useEffect(() => onAuthStateChanged(auth, (u) => setUid(u?.uid)), []);
  return uid ? (
    <List key={uid} uid={uid} recent={recent} />
  ) : (
    <p role="status">Comprobando sesión…</p>
  );
}
function List({ uid, recent }: { uid: string; recent: boolean }) {
  const [cursor, setCursor] = useState<Page['lastVisible']>(null);
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setFailed(false);
    getUserOrdersPaginated(uid, recent ? 2 : 10, cursor ?? undefined)
      .then((result) => {
        if (active)
          setPage((prev) => ({
            ...result,
            orders: cursor ? [...(prev?.orders ?? []), ...result.orders] : result.orders,
          }));
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [uid, cursor, retry, recent]);
  return (
    <section className="order-list">
      {recent ? (
        <header>
          <h2>Últimos pedidos</h2>
          <a href="/account/orders">Ver todos →</a>
        </header>
      ) : (
        <h1>Mis pedidos</h1>
      )}
      {page?.orders.map((order) => (
        <OrderCard order={order} key={order.id} />
      ))}
      {busy ? (
        <p role="status">Cargando pedidos…</p>
      ) : failed ? (
        <p role="alert">
          No pudimos consultar tus pedidos.{' '}
          <button onClick={() => setRetry((x) => x + 1)}>Reintentar</button>
        </p>
      ) : !page?.orders.length ? (
        <div className="card">
          <p>Aún no hay pedidos asociados a esta cuenta.</p>
          <a href="/productos">Explorar el catálogo →</a>
        </div>
      ) : (
        !recent &&
        page.hasMore && (
          <button className="ia-cta" onClick={() => setCursor(page.lastVisible)}>
            Ver más pedidos
          </button>
        )
      )}
    </section>
  );
}
export function OrderCard({ order }: { order: OrderData }) {
  const first = order.items[0] as (OrderData['items'][number] & { name?: string }) | undefined;
  const count = order.items.reduce((sum, row) => sum + row.quantity, 0);
  return (
    <article className="card order-card">
      <header>
        <span>
          Pedido #{order.id?.slice(0, 8).toUpperCase()} · {localDate(order.createdAt)}
        </span>
        <b>{displayPrice(order.total)}</b>
      </header>
      <div className="order-line">
        <img src={safeImageSrc(first?.image)} alt="" width={78} height={78} />
        <div>
          <h3>{first?.productName || first?.name || 'Pedido personalizado'}</h3>
          <p>
            {count} {count === 1 ? 'artículo' : 'artículos'} en total
          </p>
        </div>
      </div>
      <ShipmentTracking order={order} compact />
      {order.id && (
        <a href={'/account/orders/' + encodeURIComponent(order.id)}>Ver detalle y seguimiento →</a>
      )}
    </article>
  );
}
