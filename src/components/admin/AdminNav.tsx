import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, LayoutGrid, Search, X } from 'lucide-react';
import './admin-home.css';
const groups: Record<string, string[][]> = {
  'Día a día': [
    ['', 'Resumen'],
    ['orders', 'Pedidos'],
    ['produccion', 'Producción'],
    ['produccion#miniyo', 'Estudio MINIYO'],
    ['produccion?vista=semana', 'Tareas manuales'],
    ['soporte', 'Soporte'],
  ],
  Tienda: [
    ['products', 'Productos'],
    ['configurador', 'Configuradores'],
    ['envios', 'Envíos'],
    ['notificaciones-stock', 'Avisos de stock'],
    ['usuarios', 'Clientes y usuarios'],
  ],
  'Ventas y campañas': [
    ['dashboard-ventas', 'Ventas'],
    ['produccion#rentabilidad', 'Rentabilidad'],
    ['cupones', 'Cupones'],
    ['descuentos-paquete', 'Descuentos por paquete'],
    ['newsletter', 'Newsletter'],
    ['popups', 'Ventanas promocionales'],
  ],
  Contenido: [
    ['contacto', 'Contacto'],
    ['resenas', 'Reseñas'],
    ['faqs', 'Preguntas frecuentes'],
    ['pages', 'Páginas'],
    ['testimonios', 'Testimonios'],
    ['banners', 'Banners'],
  ],
  'Otras herramientas': [
    ['categories', 'Categorías'],
    ['etiquetas', 'Etiquetas'],
    ['tematicas', 'Temáticas'],
    ['inspiracion', 'Inspiración'],
    ['content-manager', 'Plantillas y gráficos'],
    ['digital-products', 'Productos digitales'],
  ],
};
export function adminLink(route: string, demo = false) {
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
  const [q, set] = useState('');
  const [current, update] = useState(path);
  useEffect(() => {
    const sync = () => update(location.pathname + location.search + location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const hits = Object.entries(groups).map(([group, arr]) => ({
    group,
    links: arr.filter(([route, label]) =>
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
          {[...groups['Día a día']!.slice(0, 4), ['products', 'Productos']].map(
            ([route = '', label]) => {
              const href = adminLink(route, demo);
              const active =
                current === href ||
                (route === 'orders' && current.startsWith('/admin/orders/')) ||
                (route === 'produccion' && current === href + '#produccion');
              return (
                <a key={route} href={href} aria-current={active ? 'page' : undefined}>
                  {label}
                </a>
              );
            }
          )}
        </nav>
        <button
          onClick={() => {
            set('');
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
            <h2>Herramientas</h2>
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
          {!hits.some((h) => h.links.length) && <p>Prueba con otro nombre.</p>}
        </div>
      </dialog>
    </header>
  );
}
