import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, LayoutGrid, Search, X } from 'lucide-react';
import './admin-home.css';
import './admin-mobile.css';
const groups: Record<string, string[][]> = {
  Pedidos: [
    ['orders', 'Todos los pedidos'],
    ['orders?nuevo=whatsapp', 'Nuevo por WhatsApp'],
    ['envios', 'Envíos'],
    ['usuarios', 'Clientes y usuarios'],
  ],
  Taller: [
    ['produccion', 'Producción'],
    ['produccion#miniyo', 'Estudio MINIYO'],
    ['produccion?vista=semana', 'Tareas manuales'],
  ],
  Negocio: [
    ['dashboard-ventas', 'Ventas'],
    ['rentabilidad', 'Rentabilidad'],
    ['rentabilidad?calculadora=1', 'Calculadora general'],
    ['produccion#rentabilidad', 'Precios objetivo'],
  ],
  Promociones: [
    ['cupones', 'Cupones'],
    ['descuentos-paquete', 'Descuentos por paquete'],
    ['newsletter', 'Newsletter'],
    ['popups', 'Ventanas promocionales'],
  ],
  Configuración: [
    ['soporte', 'Soporte'],
    ['contacto', 'Contacto'],
    ['resenas', 'Reseñas'],
    ['faqs', 'Preguntas frecuentes'],
    ['pages', 'Páginas'],
    ['testimonios', 'Testimonios'],
    ['banners', 'Banners'],
  ],
  Productos: [
    ['products', 'Productos'],
    ['configurador', 'Configuradores'],
    ['notificaciones-stock', 'Avisos de stock'],
    ['categories', 'Categorías'],
    ['etiquetas', 'Etiquetas'],
    ['tematicas', 'Temáticas'],
    ['inspiracion', 'Inspiración'],
    ['content-manager', 'Plantillas y gráficos'],
    ['digital-products', 'Productos digitales'],
  ],
};
export function adminLink(route: string, demo = false) {
  if (demo && route === 'rentabilidad') return '/taller-demo#rentabilidad';
  if (demo && route === '') return '/taller-demo?inicio=1';
  if (demo && ['produccion', 'produccion#miniyo', 'produccion#rentabilidad'].includes(route))
    return '/taller-demo' + route.slice(10);
  return route ? '/admin/' + route : '/admin';
}
function plain(v: string) {
  return v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
export default function AdminNav({ demo = false, path }: { demo?: boolean; path: string }) {
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!demo || !head.current) return;
    const el = head.current;
    const observer = new ResizeObserver(() =>
      document.documentElement.style.setProperty('--header-height', el.offsetHeight + 'px')
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [demo]);
  const ref = useRef<HTMLDialogElement>(null);
  const [expanded, expand] = useState(false);
  const [q, set] = useState('');
  const [current, update] = useState(path);
  useEffect(() => {
    const sync = () => update(location.pathname + location.search + location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const pathOnly = current.split(/[?#]/)[0]?.replace(/\/$/, '');
  const hits = Object.entries(groups).map(([group, arr]) => ({
    group,
    links: arr.filter(
      ([route, label]) =>
        (expanded || !!q.trim() || ['Pedidos', 'Taller', 'Negocio'].includes(group)) &&
        plain(group + ' ' + label + ' ' + route).includes(plain(q.trim()))
    ),
  }));
  return (
    <header ref={head} className="ia-top ah-nav">
      <div className="ah-wrap">
        <a className="ah-brand" href={adminLink('', demo)}>
          <img src="/logoFac.png" width="36" height="36" alt="" />
          ImprimeArte
        </a>
        <nav aria-label="Administración">
          {[
            ['', 'Inicio'],
            ['orders', 'Pedidos'],
            ['produccion', 'Taller'],
            ['products', 'Productos'],
            ['rentabilidad', 'Negocio'],
          ].map(([route = '', label]) => {
            const href = adminLink(route, demo);
            const active = demo
              ? current === href
              : (pathOnly === href && !current.endsWith('#rentabilidad')) ||
                (route === 'orders' && pathOnly?.startsWith('/admin/orders/')) ||
                (route === 'products' &&
                  groups.Productos?.some(([page]) => pathOnly === '/admin/' + page)) ||
                (route === 'rentabilidad' &&
                  (current.endsWith('#rentabilidad') || pathOnly === '/admin/dashboard-ventas'));
            return (
              <a key={route} href={href} aria-current={active ? 'page' : undefined}>
                {label}
              </a>
            );
          })}
        </nav>
        <button
          onClick={() => {
            set('');
            expand(false);
            ref.current?.showModal();
            ref.current?.querySelector('input')?.focus();
          }}
        >
          <LayoutGrid size={17} />
          Herramientas
        </button>
        <a href="/" className="ah-shop">
          Tienda <ArrowUpRight size={16} />
        </a>
      </div>
      <dialog
        ref={ref}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            ref.current?.close();
          }
        }}
        aria-label="Todas las herramientas"
        onClick={(e) => {
          if (e.target === ref.current) ref.current.close();
        }}
      >
        <div className="ah-menu">
          <div>
            <h2>Herramientas del taller</h2>
            <button aria-label="Cerrar" onClick={() => ref.current?.close()}>
              <X size={20} />
            </button>
          </div>
          <label>
            <Search size={18} />
            <input
              aria-label="Buscar herramientas"
              type="search"
              value={q}
              placeholder="Buscar pedidos, cupones, envíos…"
              onChange={(e) => set(e.target.value)}
            />
          </label>
          {demo && (
            <p>Vista de prueba. Las herramientas de administración requieren iniciar sesión.</p>
          )}
          <section>
            {hits.map(
              ({ group, links }) =>
                links.length > 0 && (
                  <div key={group}>
                    <strong>{group}</strong>
                    {links.map(([route = '', label]) => (
                      <a
                        href={adminLink(route, demo)}
                        key={route}
                        onClick={() => ref.current?.close()}
                      >
                        {label}
                      </a>
                    ))}
                  </div>
                )
            )}
          </section>
          {!q.trim() && (
            <button className="ah-more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded
                ? 'Mostrar solo las habituales'
                : 'Ver todas las herramientas y configuración'}
            </button>
          )}
          {!hits.some((h) => h.links.length) && <p>Prueba con otro nombre.</p>}
        </div>
      </dialog>
    </header>
  );
}
