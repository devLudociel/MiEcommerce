import CostTemplate from './CostTemplate';
import { useEffect, useState } from 'react';
import { fields, keys, valid, stats, breakdown, type Row } from '../../lib/production/finance';
import { Pieces, General } from './PieceCalculator';
import { material, piece } from '../../lib/production/pieces';
import './finance.css';
const money = (n: number) =>
  (n / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const pct = (n: number | null) =>
  n === null ? '—' : (n * 100).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' %';
async function api(url: string, body?: unknown) {
  const { auth } = await import('../../lib/firebase');
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('Vuelve a iniciar sesión.');
  const res = await fetch('/api/admin/finance' + url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw Error(
      res.status === 409
        ? 'El pedido ha cambiado. Recarga antes de guardar.'
        : 'No se pudo completar la operación. Inténtalo de nuevo.'
    );
  return res.json();
}
function Editor({ row, onSave }: { row: Row; onSave: (r: Row) => void }) {
  const [notice, notify] = useState('');
  const [costs, set] = useState(row.costs),
    [msg, say] = useState(''),
    [busy, wait] = useState(false);
  const [sheet, change] = useState(row.sheet);
  const b = breakdown(costs),
    profit = row.amount - (b?.total ?? 0);
  const dirty =
    JSON.stringify(sheet) !== JSON.stringify(row.sheet) ||
    keys.some((k) => costs[k] !== row.costs[k]);
  const units = row.items.reduce((s, i) => s + i.qty, 0);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function save() {
    wait(true);
    say('');
    try {
      const { version } = await api('', { id: row.id, version: row.version, sheet, costs });
      onSave({ ...row, version, sheet, costs });
      say(b ? 'Costes guardados' : 'Guardado con costes pendientes');
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="fn-edit">
      <section>
        <a href={'/admin/orders/' + encodeURIComponent(row.id)}>Ver pedido #{row.id} ↗</a>
        <h2>
          {units} {units === 1 ? 'unidad' : 'unidades'} ·{' '}
          {Array.from(new Set(row.items.map((i) => i.name))).join(', ')}
        </h2>
        <p>
          {row.channel} · {row.day} · {row.method} · Envío cobrado {money(row.charged)}
        </p>
        <p>
          Introduce los costes del pedido completo. Deja en blanco lo pendiente y pon 0 si no aplica
          o ya está incluido en otro campo.
        </p>
        <strong>
          {row.version
            ? 'Costes guardados para este pedido'
            : row.template.recipe
              ? 'Estimación automática · ' + row.profile?.label
              : 'Costes pendientes'}
        </strong>
        {row.profile && (
          <>
            {' '}
            <CostTemplate
              row={row}
              blocked={dirty || busy}
              save={async (recipe) => {
                wait(true);
                try {
                  await api('', {
                    action: 'template',
                    id: row.id,
                    key: row.profile?.key,
                    version: row.template.version,
                    recipe,
                  });
                  const next = (await api('?pedido=' + encodeURIComponent(row.id))).rows[0];
                  if (!next) throw Error('Recarga el informe.');
                  set(next.costs);
                  change(next.sheet);
                  onSave(next);
                  say('');
                  notify(recipe ? 'Plantilla guardada' : 'Plantilla desactivada');
                } finally {
                  wait(false);
                }
              }}
            />
          </>
        )}
        <span role="status">{notice}</span>
        <fieldset disabled={busy}>
          {sheet ? (
            <Pieces
              sheet={sheet}
              update={(v) => {
                change(v);
                set({ ...costs, material: material(v) });
                say('');
              }}
            />
          ) : (
            <button
              onClick={() => {
                change({
                  kg: '35',
                  lines: [piece('Material actual', '0', '1', costs.material || '0')],
                });
                set({
                  ...costs,
                  material: Number((costs.material || '0').replace(',', '.')).toFixed(2),
                });
              }}
            >
              Desglosar materiales por pieza
            </button>
          )}
          <h2>Costes del pedido completo</h2>
          <div className="fn-grid">
            {keys
              .filter((k) => !sheet || k !== 'material')
              .map((k) => (
                <label key={k}>
                  {fields[k]}
                  <input
                    inputMode="decimal"
                    aria-invalid={!valid(costs[k])}
                    value={costs[k]}
                    onChange={(e) => {
                      set({ ...costs, [k]: e.target.value.trim() });
                      say('');
                    }}
                  />
                </label>
              ))}
          </div>
          {keys.some((k) => !valid(costs[k])) && (
            <p role="alert">Usa números de 0 a 10.000 con hasta cuatro decimales.</p>
          )}
          <button
            disabled={
              (!!sheet && !material(sheet)) ||
              keys.some((k) => !valid(costs[k])) ||
              (!dirty && !!row.version)
            }
            onClick={save}
          >
            {busy ? 'Guardando…' : 'Guardar costes'}
          </button>{' '}
          <span role="status">{msg || (dirty ? 'Sin guardar' : '')}</span>
        </fieldset>
      </section>
      <section>
        <small>RESULTADO DEL PEDIDO</small>
        <h2>{b ? money(profit) : 'Costes pendientes'}</h2>
        {[
          ['Cobrado', money(row.amount)],
          ['Gastos sin mano de obra', b ? money(b.expenses) : '—'],
          ['Tu trabajo', b ? money(b.labor) : '—'],
          ['Coste total', b ? money(b.total) : '—'],
          ['Margen', b ? pct(profit / row.amount) : '—'],
          ['Beneficio medio por unidad', b && units ? money(Math.round(profit / units)) : '—'],
        ].map(([label, v]) => (
          <div className="fn-line" key={label}>
            {label}
            <strong>{v}</strong>
          </div>
        ))}
        <p>Estimación después de valorar tu tiempo. Solo descuenta los costes introducidos.</p>
      </section>
    </div>
  );
}
export default function Finance() {
  return new URLSearchParams(location.search).has('calculadora') ? <General /> : <Report />;
}
function Report() {
  const [rows, set] = useState<Row[]>([]),
    [loading, load] = useState(true),
    [error, fail] = useState(''),
    [limited, limit] = useState(false);
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [channel, choose] = useState(''),
    [pending, toggle] = useState(false);
  const id = new URLSearchParams(location.search).get('pedido');
  useEffect(() => {
    api(id ? '?pedido=' + encodeURIComponent(id) : '')
      .then((d) => {
        set(d.rows);
        limit(d.truncated);
      })
      .catch((e) => fail(e.message))
      .finally(() => load(false));
  }, [id]);
  const list = rows.filter(
    (r) => (!from || r.day >= from) && (!to || r.day <= to) && (!channel || r.channel === channel)
  );
  const s = stats(list);
  return (
    <div className="fn-wrap">
      <a href={id ? '/admin/rentabilidad' : '/admin'}>
        ← {id ? 'Todos los pedidos cobrados' : 'Inicio'}
      </a>
      <h1>Rentabilidad {id ? '· ' + id : ''}</h1>
      {loading ? (
        'Cargando pedidos…'
      ) : error ? (
        <p role="alert">{error}</p>
      ) : id ? (
        rows[0] ? (
          <Editor row={rows[0]} onSave={(r) => set([r])} />
        ) : (
          <p>Pedido fuera del informe. Comprueba que esté cobrado y vigente.</p>
        )
      ) : (
        <>
          <p>
            Abre un pedido para calcular sus materiales por pieza. Las estimaciones automáticas se
            actualizan hasta que guardes los costes individuales. Pedidos cobrados por fecha de
            creación en Canarias. Se excluyen cancelados y reembolsados.
          </p>
          {limited && (
            <strong>
              Informe parcial de los últimos 500 pedidos creados. Los filtros se aplican a esa
              muestra.
            </strong>
          )}
          <div className="fn-filters">
            <label>
              Desde
              <input type="date" value={from} onChange={(e) => start(e.target.value)} />
            </label>
            <label>
              Hasta
              <input type="date" value={to} onChange={(e) => end(e.target.value)} />
            </label>
            <label>
              Canal
              <select value={channel} onChange={(e) => choose(e.target.value)}>
                <option value="">Todos</option>
                <option>Web</option>
                <option>WhatsApp</option>
              </select>
            </label>
            <a href="/admin/rentabilidad?calculadora=1">Calculadora general ↗</a>
          </div>
          {from && to && to < from && <p role="alert">Revisa el intervalo de fechas.</p>}
          <div className="fn-cards">
            {[
              [
                'Cobrado',
                money(s.sales),
                list.length === 1 ? '1 pedido' : list.length + ' pedidos',
              ],
              [
                'Ticket medio',
                money(s.average),
                s.units === 1 ? '1 unidad' : s.units + ' unidades',
              ],
              [
                'Beneficio estimado',
                s.complete ? money(s.profit) : '—',
                s.complete + ' de ' + list.length + ' con costes',
              ],
              ['Margen', pct(s.margin), 'Sobre ' + money(s.covered) + ' con costes'],
            ].map(([k, v, t]) => (
              <section key={k}>
                <small>{k}</small>
                <h2>{v}</h2>
                {t}
              </section>
            ))}
          </div>
          <section>
            <h2>Costes por pedido</h2>
            <p>El beneficio y el margen solo incluyen pedidos con todos los costes registrados.</p>
            <label>
              <input type="checkbox" checked={pending} onChange={(e) => toggle(e.target.checked)} />{' '}
              Solo pendientes ({list.length - s.complete})
            </label>
            {list
              .filter((r) => !pending || !breakdown(r.costs))
              .map((r) => {
                const b = breakdown(r.costs);
                return (
                  <a className="fn-line" key={r.id} href={'?pedido=' + encodeURIComponent(r.id)}>
                    <span>
                      #{r.id} · {r.channel}
                      <small>
                        {r.day} · {r.items.reduce((a, i) => a + i.qty, 0)} uds.
                      </small>
                    </span>
                    <span>
                      {money(r.amount)}
                      <small>
                        {!r.version && r.template.recipe ? 'Plantilla · ' : ''}
                        {b ? 'Beneficio ' + money(r.amount - b.total) : 'Añadir costes'} →
                      </small>
                    </span>
                  </a>
                );
              })}
            {(!list.length || (pending && list.length === s.complete)) && (
              <p>Sin pedidos para esta selección.</p>
            )}
          </section>
          <section>
            <h2>Productos por unidades vendidas</h2>
            {s.products.map(([name, qty]) => (
              <div className="fn-line" key={name}>
                {name}
                <strong>{qty}</strong>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
