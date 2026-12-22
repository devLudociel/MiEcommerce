import {steps} from '../../lib/production/stages';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import { attention, dateKey, jobId, statuses, type Job } from '../../lib/production/board';
import { adminLink } from './AdminNav';
import './admin-home.css';

const filters = [
  {
    name: 'Por revisar',
    icon: Clock3,
    test: (j: Job, d: string) => !!attention(j, d) || j.pendingPayment || j.needsFile,
  },
  { name: 'Pago pendiente', icon: Wallet, test: (j: Job) => j.pendingPayment },
  { name: 'Falta archivo', icon: Camera, test: (j: Job) => j.needsFile },
  {
    name: 'Listos',
    icon: CheckCircle2,
    test: (j: Job) => j.status === 'ready' && !j.pendingPayment && !j.needsFile,
  },
];
export default function AdminDashboard({ demo }: { demo?: Job[] }) {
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
      const res = await fetch('/api/admin/workshop-board', {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!Array.isArray(data.jobs)) throw Error();
      store(data.jobs);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!demo) void refresh();
  }, []);
  const priority = (j: Job) => (filters[0]!.test(j, today) ? 0 : j.status === 'ready' ? 2 : 1);
  const rows = jobs
    .filter(
      (j) =>
        (filter === -1 || filters[filter]!.test(j, today)) &&
        [j.product, j.orderId, j.box?.name, j.box?.style, j.source]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase().replace(/^#/, ''))
    )
    .sort((a, b) => priority(a) - priority(b) || (a.due || 'z').localeCompare(b.due || 'z'));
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
                  <b>{jobs.filter((j) => test(j, today)).length}</b>
                  <span>{name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <div className="ah-layout">
          <section className="ah-queue">
            <div className="ah-row">
              <h2>{filters[filter]?.name ?? 'Trabajos activos'}</h2>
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
                  {rows.length} trabajos · {new Set(rows.map((j) => j.orderId)).size} pedidos{' '}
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
                {rows.slice(0, count).map((j) => {
                  const issue = [
                    j.pendingPayment ? 'Comprobar pago' : '',
                    j.needsFile ? 'Revisar archivo' : '',
                    attention(j, today),
                  ].filter(Boolean);
                  const label = [...new Set(issue)].join(' · ');
                  return (
                    <a
                      className="ah-job"
                      href={
                        demo
                          ? '/taller-demo?pedido=' + encodeURIComponent(j.orderId)
                          : link('orders/' + encodeURIComponent(j.orderId))
                      }
                      key={jobId(j)}
                    >
                      <div>
                        <small>
                          #{j.orderId.slice(0,8)} · {j.source}
                        </small>
                        <strong>
                          {j.quantity > 1 ? j.quantity + ' × ' : ''}
                          {j.product}
                          {j.box?.name ? ' · ' + j.box.name : ''}
                        </strong>
                      </div>
                      <span data-tone={label ? 'issue' : j.status}>
                        {label || (j.stage?steps[j.stage]:statuses[j.status])}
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
                    Ver más trabajos
                  </button>
                )}
              </>
            )}
          </section>
          <aside>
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
            <a href={link('produccion#rentabilidad')}>
              Costes y rentabilidad
              <ArrowRight size={17} />
            </a>
            <a href={link('dashboard-ventas')}>
              Informe de ventas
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
