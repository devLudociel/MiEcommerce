import './order-history.css';
import { Brush, MessageCircle, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import { attention, dateKey, type Job } from '../../lib/production/board';
import { adminLink } from './AdminNav';
import './admin-home.css';

const filters = [
  { name: 'Por cobrar', icon: Wallet, test: (p: Job[]) => p.some((j) => j.pendingPayment) },
  { name: 'Falta archivo', icon: Camera, test: (p: Job[]) => p.some((j) => j.needsFile) },
  {
    name: 'Por aprobar',
    icon: MessageCircle,
    test: (p: Job[]) => p.some((j) => j.stage === 'waiting'),
  },
  {
    name: 'En producción',
    icon: Brush,
    test: (p: Job[]) => p.some((j) => j.status === 'in_production' && j.stage !== 'waiting'),
  },
  {
    name: 'Listos',
    icon: CheckCircle2,
    test: (p: Job[]) => p.every((j) => j.status === 'ready' && !j.pendingPayment && !j.needsFile),
  },
];
export default function AdminDashboard({ demo }: { demo?: Job[] }) {
  const [overview, setOverview] = useState<{ sent: number; cents: number }>();
  const [jobs, store] = useState<Job[]>(demo ?? []);
  const [busy, wait] = useState(!demo),
    [error, fail] = useState(false);
  const [filter, pick] = useState(-1),
    [q, search] = useState(''),
    [count, limit] = useState(8);
  const today = dateKey(new Date());
  const link = (route: string) => adminLink(route, !!demo);
  async function refresh() {
    if (demo) {
      pick(-1);
      search('');
      limit(8);
      return;
    }
    wait(true);
    fail(false);
    try {
      const { auth } = await import('../../lib/firebase');
      await auth.authStateReady();
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw Error();
      const res = await fetch('/api/admin/workshop-board?inicio=1', {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!Array.isArray(data.jobs)) throw Error();
      store(data.jobs);
      setOverview(data.overview);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!demo) void refresh();
  }, []);
  const map = new Map<string, Job[]>();
  for (const j of jobs) {
    const p = map.get(j.orderId) ?? [];
    p.push(j);
    map.set(j.orderId, p);
  }
  const groups = Array.from(map.values());
  const issue = (p: Job[]) => p.map((j) => attention(j, today)).find(Boolean);
  const alerts=groups.map(p=>({id:p[0]!.orderId,name:p[0]!.customer,labels:[...new Set(p.flatMap(j=>[attention(j,today),j.stage==='waiting'?'Esperando aprobación':'',j.pendingPayment?'Comprobar pago':'',j.needsFile?'Revisar archivo':'']).filter(Boolean))]})).filter(a=>a.labels.length);
  const priority = (p: Job[]) =>
    issue(p)
      ? -1
      : filters.findIndex((f) => f.test(p)) === -1
        ? 3
        : filters.findIndex((f) => f.test(p));
  const rows = groups
    .filter(
      (p) =>
        (filter === -1 || filters[filter]?.test(p)) &&
        p.some((j) =>
          [j.customer, j.phone, j.product, j.orderId, j.box?.name, j.source]
            .join(' ')
            .toLowerCase()
            .includes(q.trim().toLowerCase().replace(/^#/, ''))
        )
    )
    .sort(
      (a, b) => priority(a) - priority(b) || (a[0]?.due || 'z').localeCompare(b[0]?.due || 'z')
    );
  return (
    <div className="ah-home">
      <div className="ah-wrap">
        <div className="ah-title">
          <div>
            <small>
              {demo ? 'DEMOSTRACIÓN LOCAL' : 'IMPRIMEARTE'} ·{' '}
              {new Date().toLocaleDateString('es-ES', {
                dateStyle: 'full',
                timeZone: 'Atlantic/Canary',
              })}
            </small>
            <h1>
              Tu taller hoy<span>.</span>
            </h1>
            {!busy && !error && (
              <p className="ia-overview">
                {groups.length} pedidos activos · {jobs.length} trabajos{' '}
                {overview && (
                  <>
                    {' '}
                    · Pedidos pagados de hoy{' '}
                    <b>
                      {(overview.cents / 100).toLocaleString('es-ES', {
                        style: 'currency',
                        currency: 'EUR',
                      })}
                    </b>
                  </>
                )}
              </p>
            )}
          </div>
          <button type="button" disabled={busy} onClick={() => void refresh()}>
            <RefreshCw size={16} />
            {demo ? 'Restablecer' : 'Actualizar'}
          </button>
        </div>
        {demo && (
          <p className="ah-notice">
            Datos de ejemplo. Abre un trabajo para verlo en la cola de producción de prueba.
          </p>
        )}
        {busy ? (
          <p role="status">Consultando trabajos…</p>
        ) : error ? (
          <p role="alert">
            No se pudo consultar el taller. Comprueba tu sesión y pulsa Actualizar.
          </p>
        ) : (
          <>
            <div className="ah-stats">
              {filters.map(({ name, icon: Icon, test }, i) => (
                <button
                  key={name}
                  aria-pressed={i === filter}
                  onClick={() => {
                    pick(i === filter ? -1 : i);
                    limit(8);
                    search('');
                  }}
                >
                  <Icon size={21} />
                  <b>{groups.filter(test).length}</b>
                  <span>{name}</span>
                </button>
              ))}
              <button onClick={() => location.assign('/admin/orders?estado=shipped')}>
                <Truck size={21} />
                <b>{overview?.sent ?? '–'}</b>
                <span>En tránsito ↗</span>
              </button>
            </div>
          </>
        )}
        {!busy&&!error&&alerts.length>0&&<details className="ah-alerts" open><summary>Avisos del taller · {alerts.length}</summary>{alerts.map(a=><a key={a.id} href={demo?'/taller-demo?pedido='+encodeURIComponent(a.id):link('orders/'+encodeURIComponent(a.id))}><b>#{a.id.slice(0,8)} · {a.name||'Pedido'}</b><span>{a.labels.join(' · ')} →</span></a>)}</details>}
        <div className="ah-layout">
          <section className="ah-queue">
            <div className="ah-row">
              <h2>{filters[filter]?.name ?? 'Pedidos activos'}</h2>
              <label>
                <Search size={17} />
                <input
                  aria-label="Buscar trabajos"
                  placeholder="Pedido, nombre o producto"
                  type="search"
                  value={q}
                  onChange={(e) => {
                    search(e.target.value);
                    limit(8);
                  }}
                />
              </label>
            </div>
            {!busy && !error && (
              <>
                <div className="ah-info">
                  {rows.length} pedidos · {rows.flat().length} trabajos{' '}
                  {(filter !== -1 || q) && (
                    <button
                      onClick={() => {
                        pick(-1);
                        search('');
                        limit(8);
                      }}
                    >
                      Ver todos
                    </button>
                  )}
                </div>
                {rows.slice(0, count).map((p) => {
                  const j = p[0]!;
                  const label = issue(p) || filters.find((f) => f.test(p))?.name || 'Por empezar';
                  const ready = p.filter((i) => i.status === 'ready').length;
                  return (
                    <a
                      className="ah-job"
                      href={
                        demo
                          ? '/taller-demo?pedido=' + encodeURIComponent(j.orderId)
                          : link('orders/' + encodeURIComponent(j.orderId))
                      }
                      key={j.orderId}
                    >
                      <div>
                        <small>
                          #{j.orderId.slice(0, 8)} · {j.source} · {j.customer || 'Cliente'}
                        </small>
                        <strong>
                          {p.length > 1
                            ? p.length +
                              ' artículos · ' +
                              ready +
                              (ready === 1 ? ' listo' : ' listos')
                            : (j.quantity > 1 ? j.quantity + ' × ' : '') + j.product}
                        </strong>
                      </div>
                      <span
                        data-tone={
                          ready === p.length ? 'ready' : priority(p) < 3 ? 'issue' : 'in_production'
                        }
                      >
                        {label}
                      </span>
                      <ArrowUpRight size={18} />
                    </a>
                  );
                })}
                {!rows.length && (
                  <p className="ah-empty">
                    {jobs.length ? 'No hay trabajos con este filtro.' : 'No hay trabajos activos.'}
                  </p>
                )}
                {rows.length > count && (
                  <button className="ah-more" onClick={() => limit(count + 12)}>
                    Ver más pedidos
                  </button>
                )}
              </>
            )}
          </section>
          <aside>
            {!demo && (
              <a className="wa-create" href="/admin/orders?nuevo=whatsapp">
                + Pedido de WhatsApp <ArrowRight size={17} />
              </a>
            )}
            <a className="ah-feature" href={link('produccion#miniyo')}>
              <img src="/tienda/mini-01-Estilos.webp" alt="Attitude 08 y Pop Clásico" />
              <strong>
                Estudio MINIYO <ArrowRight size={19} />
              </strong>
            </a>
            <a href={link('produccion')}>
              <CalendarDays size={18} />
              Planificar producción
              <ArrowRight size={17} />
            </a>
            <a href={link('rentabilidad')}>
              Costes y rentabilidad
              <ArrowRight size={17} />
            </a>
            <a href={link('rentabilidad?calculadora=1')}>
              Calculadora general
              <ArrowRight size={17} />
            </a>
            <a href={link('envios')}>
              Configurar envíos
              <ArrowRight size={17} />
            </a>
          </aside>
        </div>
      </div>
    </div>
  );
}
