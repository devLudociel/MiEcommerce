import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Heart,
  Menu,
  Search,
  ShoppingBag,
  Truck,
  UserRound,
  X,
  MapPin,
} from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { useStore } from '@nanostores/react';
import { cartStore } from '../../store/cartStore';
import { useAuth } from '../hooks/useAuth';
import { featuredProducts, askWorkshop } from '../../lib/featuredProducts';
import Bag from '../cart/Bag';
import SearchDropdown from '../navigation/SearchDropdown';
import {usePublicCatalog} from '../hooks/usePublicCatalog';

const wa = askWorkshop(
  'Hola, ImprimeArte. Tengo una idea para personalizar un producto. ¿Me ayudan?'
);
const pages = {
  shop: 'Explora la tienda',
  search: 'Buscar',
  account: 'Mi cuenta',
  cart: 'Tu carrito',
};
type Panel = keyof typeof pages;
export default function Header() {
  const {sections:categories,products}=usePublicCatalog();
const featuredLinks = featuredProducts.filter(p=>products.some(item=>item.slug===p.slug)).map((p) => (
  <a key={p.slug} href={'/producto/' + p.slug}>
    {p.shortName}
  </a>
));

  const { isAuthenticated, isAdminClaim, logout } = useAuth();
  const cart = useStore(cartStore);
  const [mounted, setMounted] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const count = mounted ? cart.items.reduce((a, b) => a + b.quantity, 0) : 0;
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const d = dlg.current;
    if (!panel || !d) return;
    d.showModal();
    if (panel === 'search') d.querySelector('input')?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [panel]);
  return (
    <header className="ia-top">
      <div className="ia-strip">
        <MapPin size={15} />
        Taller en La Palma <span /> <Truck size={16} />
        Envíos a toda Canarias
      </div>
      <div className="ia-nav ia-wrap">
        <button
          className="ia-icon ia-burger"
          aria-label="Abrir menú"
          onClick={() => setPanel('shop')}
        >
          <Menu />
        </button>
        <a className="ia-logo" href="/" aria-label="ImprimeArte, inicio">
          <img src="/logoFac.png" alt="" width="44" height="44" />
          ImprimeArte
        </a>
        <nav aria-label="Tienda">
          <button onClick={() => setPanel('shop')}>
            Catálogo <ChevronDown size={16} />
          </button>
          {featuredLinks}
          <a href="/presupuesto-uniformes">Empresas y grupos</a>
        </nav>
        <div className="ia-tools">
          <a className="ia-wa" href={wa} target="_blank" rel="noreferrer">
            <FaWhatsapp size={19} />
            WhatsApp
          </a>
          <button className="ia-icon" aria-label="Buscar" onClick={() => setPanel('search')}>
            <Search />
          </button>
          <button
            className="ia-icon ia-user"
            aria-label="Mi cuenta"
            onClick={() => setPanel('account')}
          >
            <UserRound />
          </button>
          <button
            className="ia-icon"
            aria-label={'Abrir carrito, ' + count + ' artículos'}
            onClick={() => setPanel('cart')}
          >
            <ShoppingBag />
            <span>{count}</span>
          </button>
        </div>
      </div>
      <dialog
        className="ia-panel"
        ref={dlg}
        aria-labelledby="ia-panel-title"
        onClose={() => {
          setPanel(null);
          setFocus(false);
          setQuery('');
        }}
        onClick={(e) => {
          if (e.target === dlg.current && e.clientX < e.currentTarget.getBoundingClientRect().left)
            dlg.current?.close();
        }}
      >
        <div className="ia-panel-title">
          <h2 id="ia-panel-title">{panel && pages[panel]}</h2>
          <button className="ia-icon" aria-label="Cerrar" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </div>
        {panel === 'search' && (
          <>
            <SearchDropdown
              searchQuery={query}
              onSearchChange={setQuery}
              isSearchFocused={focus}
              onSearchFocus={setFocus}
            />
            {!query && (
              <div className="ia-menu">
                <h3>Búsquedas populares</h3>
                {featuredLinks}
                <a href="/categoria/gorras">Gorras 3D</a>
                <a href="/productos?q=sudaderas">Sudaderas</a>
              </div>
            )}
          </>
        )}
        {panel === 'cart' && <Bag />}
        {panel === 'account' && (
          <div className="ia-menu">
            {isAuthenticated ? (
              <>
                <a href="/account">Mi panel</a>
                <a href="/account/orders">Mis pedidos</a>
                <a href="/account/profile">Perfil</a>
                <a href="/account/designs">Mis diseños</a>
                <a href="/account/addresses">Direcciones</a>
                <a href="/account/wallet">Monedero</a>
                <a href="/cuenta/descargas">Descargas</a>
                {isAdminClaim && (
                  <>
                    <a href="/admin/produccion">Mi taller</a>
                    <a href="/admin">Administración</a>
                  </>
                )}
                <button onClick={logout}>Cerrar sesión</button>
              </>
            ) : (
              <>
                <a href="/login">Iniciar sesión</a>
                <a href="/login?mode=register">Crear cuenta</a>
              </>
            )}
            <a href="/account/wishlist">
              <Heart size={17} /> Mis favoritos
            </a>
          </div>
        )}
        {panel === 'shop' && (
          <div className="ia-menu">
            <a href="/productos">
              Todos los productos <ArrowRight size={18} />
            </a>
            {featuredLinks}
            <a href="/presupuesto-uniformes">Empresas y grupos</a>
            <a href={wa} target="_blank" rel="noreferrer">
              <FaWhatsapp /> Hablar con el taller
            </a>
            <h3>Categorías</h3>
            {categories.map((c) => (
              <a key={c.slug} href={'/categoria/' + c.slug}>
                {c.name}
              </a>
            ))}
            <h3>Descubre</h3>
            <a href="/sobre-nosotros">El taller</a>
            <a href="/galeria">Trabajos reales</a>
            <a href="/faq">Preguntas frecuentes</a>
            <a href="/contacto">Contacto</a>

            <a href="/blog">Blog</a>
            <button onClick={() => setPanel('account')}>Mi cuenta</button>
          </div>
        )}
      </dialog>
    </header>
  );
}
