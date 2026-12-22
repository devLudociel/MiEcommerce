import FreeShippingBar from './FreeShippingBar';
import { deliverySummary } from '../../lib/deliveryRates';
import { useStore } from '@nanostores/react';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import {
  cartStore,
  cartLoadingStore,
  updateCartItemQuantity,
  removeFromCart,
  type CartItem,
} from '../../store/cartStore';
import { useBundleDiscounts } from '../../lib/bundleDiscounts';
import { displayPrice } from '../../lib/featuredProducts';
import { safeImageSrc } from '../../lib/placeholders';
import CustomizationDetails from './CustomizationDetails';
import './bag.css';

// Agrupar solo para mostrar. Cada talla mantiene su precio y su línea de pedido.
export function groupCart(items: CartItem[]) {
  const groups = new Map<string, CartItem[]>();
  items.forEach((item, i) => {
    const id = item.customization?.groupId;
    const key = typeof id === 'string' && id ? JSON.stringify([item.id, id]) : 'line-' + i;
    const lines = groups.get(key) ?? [];
    lines.push(item);
    groups.set(key, lines);
  });
  return [...groups.values()];
}

export function BagItem({ lines, locked = false }: { lines: CartItem[]; locked?: boolean }) {
  const item = lines[0]!;
  const figures = !!item.customization?.groupId && !!item.customization?.option_tamano;
  const sizes = !figures && !!item.customization?.groupId;
  const details = sizes
    ? { ...item.customization, option_size_label: undefined }
    : item.customization;
  const change = (n: number) => updateCartItemQuantity(item.id, item.variantId, n, item.variantKey);
  const total = lines.reduce((sum, row) => sum + row.price * row.quantity, 0);
  return (
    <article className="ia-bag-item">
      <img src={safeImageSrc(item.image)} alt="" width="90" height="90" />
      <div>
        <h3>{item.name}</h3>
        {!figures && !sizes && item.variantName && <small>{item.variantName}</small>}
        {sizes && (
          <div className="bag-sizes">
            {lines.map((line) => (
              <span key={line.variantKey}>
                Talla {line.variantName || String(line.customization?.option_size_label ?? '')} ×{' '}
                {line.quantity} · {displayPrice(line.quantity * line.price)}
              </span>
            ))}
          </div>
        )}
        {figures ? (
          lines.map((l, i) => (
            <div key={l.variantKey}>
              <strong>
                Figura {i + 1} · {displayPrice(l.price)}
              </strong>
              <CustomizationDetails customization={l.customization} />
            </div>
          ))
        ) : (
          <CustomizationDetails customization={details} />
        )}
        <div className="ia-qty">
          {!figures &&
            !sizes &&
            (item.customization || item.variantKey ? (
              <span>
                {item.quantity} × {displayPrice(item.price)}
              </span>
            ) : (
              <>
                <button
                  disabled={locked || item.quantity <= 1}
                  onClick={() => change(item.quantity - 1)}
                  aria-label={'Disminuir cantidad de ' + item.name}
                >
                  <Minus size={16} />
                </button>
                {item.quantity}
                <button
                  disabled={locked}
                  onClick={() => change(item.quantity + 1)}
                  aria-label={'Aumentar cantidad de ' + item.name}
                >
                  <Plus size={16} />
                </button>
              </>
            ))}
          <button
            disabled={locked}
            aria-label={
              'Eliminar ' +
              item.name +
              (figures
                ? ' y todas las figuras de este conjunto'
                : lines.length > 1
                  ? ' en todas las tallas'
                  : '')
            }
            onClick={() => removeFromCart(item.id, item.variantId, item.variantKey)}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>
      <b>{displayPrice(total)}</b>
    </article>
  );
}

export default function Bag({ page = false }: { page?: boolean }) {
  const cart = useStore(cartStore);
  const syncing = useStore(cartLoadingStore);
  const packs = useBundleDiscounts(cart.items);
  const count = cart.items.reduce((sum, row) => sum + row.quantity, 0);
  const pending = packs.loading || Math.abs(packs.originalTotal - cart.total) > 0.005;
  if (syncing) return <p role="status">Cargando carrito…</p>;
  if (!count)
    return (
      <div className="bag-empty">
        <ShoppingBag size={40} />
        <h2>Tu carrito está vacío</h2>
        <p>Elige una pieza y dale tu toque.</p>
        <a className="ia-cta" href="/productos">
          Explorar el catálogo <ArrowRight />
        </a>
      </div>
    );
  return (
    <div className={page ? 'bag-full' : 'bag-drawer'}>
      <div className="bag-lines">
        {groupCart(cart.items).map((lines) => (
          <BagItem
            key={lines[0]!.variantKey || JSON.stringify([lines[0]!.id, lines[0]!.variantId])}
            lines={lines}
          />
        ))}
      </div>
      <div className="bag-summary">
        <h2>Resumen</h2>
        <p>
          {count} {count === 1 ? 'artículo' : 'artículos'} <b>{displayPrice(cart.total)}</b>
        </p>
        {!pending && packs.totalDiscount > 0 && (
          <p>
            Descuento por lote <b>−{displayPrice(packs.totalDiscount)}</b>
          </p>
        )}
        <div className="ia-bag-total" aria-live="polite">
          Subtotal <b>{pending ? 'Calculando…' : displayPrice(packs.finalTotal)}</b>
        </div>
        <FreeShippingBar subtotal={cart.total} className="my-3" />
        <small>{deliverySummary}</small>
        <a className="ia-cta" href="/checkout">
          Ir al pago <ArrowRight size={20} />
        </a>
        <a className="bag-back" href={page ? '/productos' : '/cart'}>
          {page ? 'Seguir comprando' : 'Ver carrito completo'}
        </a>
      </div>
    </div>
  );
}
