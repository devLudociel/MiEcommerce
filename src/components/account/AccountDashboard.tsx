import { useAuth } from '../hooks/useAuth';
import { useWishlist } from '../../store/wishlistStore';
import {usePublicCatalog} from '../hooks/usePublicCatalog';
import OrdersPanel from './OrdersPanel';
export default function AccountDashboard() {
  const {products}=usePublicCatalog();const workshopCategory=(slug?:string)=>products.some(p=>p.slug===slug);
  const { user } = useAuth();
  const wishlist = useWishlist();
  const first = user?.displayName?.trim().split(' ')[0];
  return (
    <div className="account-home">
      <header>
        <div>
          <h1>{first ? 'Hola, ' + first + '.' : 'Mi cuenta.'}</h1>
          <p>Consulta tus pedidos y vuelve a tus favoritos.</p>
        </div>
        <img src="/tienda/bolsa-sm.webp" alt="" width="140" height="140" />
      </header>
      <div className="account-links">
        <a href="/account/wishlist">Favoritos · {wishlist.items.length} ↗</a>
        <a href="/account/designs">Mis diseños ↗</a>
        <a href="/account/addresses">Direcciones ↗</a>
      </div>
      <OrdersPanel recent />
      {wishlist.items.length > 0 && (
        <div className="account-liked">
          <a href="/account/wishlist">Últimos favoritos →</a>
          {wishlist.items.slice(0, 3).map((item) => (
            <a
              key={item.id}
              href={
                item.slug && workshopCategory(item.slug)
                  ? '/producto/' + encodeURIComponent(item.slug)
                  : '/account/wishlist'
              }
            >
              {item.name}
            </a>
          ))}
        </div>
      )}
      <a className="account-help" href="/contacto">
        ¿Necesitas ayuda con un pedido? Habla con el taller →
      </a>
    </div>
  );
}
