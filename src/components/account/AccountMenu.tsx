import {
  Home,
  Package,
  Heart,
  Palette,
  Files,
  PenTool,
  User,
  MapPin,
  Wallet,
  Settings,
} from 'lucide-react';
const links = [
  ['/account', 'Mi cuenta', Home],
  ['/account/orders', 'Mis pedidos', Package],
  ['/account/wishlist', 'Favoritos', Heart],
  ['/account/designs', 'Diseños guardados', Palette],
  ['/account/files', 'Mis archivos', Files],
  ['/account/customizer', 'Personalizador', PenTool],
  ['/account/profile', 'Mi perfil', User],
  ['/account/addresses', 'Direcciones', MapPin],
  ['/account/wallet', 'Monedero', Wallet],
  ['/account/settings', 'Ajustes', Settings],
] as const;
export default function AccountMenu({ path }: { path: string }) {
  const active = links.find(
    ([url]) =>
      path.replace(/\/$/, '') === url || (url === '/account/orders' && path.startsWith(url + '/'))
  )?.[1];
  const menu = (
    <nav aria-label="Mi cuenta">
      {links.map(([href, title, Icon]) => (
        <a href={href} key={href} aria-current={active === title ? 'page' : undefined}>
          <Icon size={18} />
          {title}
        </a>
      ))}
    </nav>
  );
  return (
    <aside className="account-nav">
      <details>
        <summary>{active} · Menú de cuenta</summary>
        {menu}
      </details>
      {menu}
    </aside>
  );
}
