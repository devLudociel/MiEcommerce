import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Trash2, Bookmark, Calculator } from 'lucide-react';
import {
  estimate,
  blank,
  figure,
  keys,
  parse,
  labels,
  type Field,
  type Inputs,
} from '../../lib/production/profit';
import { jobId, type Job } from '../../lib/production/board';
import './profit.css';

type Case = { id: string; name: string; values: Inputs };
const examples: Case[] = [
  {
    id: 'resin',
    name: 'Figura de resina',
    values: {
      ...figure,
      material: '4',
      supplies: '2',
      pack: '2,50',
      rate: '10',
      runtime: '210',
      watts: '80',
      energy: '0,24',
    },
  },
  {
    id: 'tee',
    name: 'Camiseta DTF',
    values: {
      ...blank,
      units: '6',
      price: '12,30',
      minutes: '45',
      material: '4,20',
      supplies: '1,40',
      pack: '0,30',
      rate: '10',
      runtime: '18',
      watts: '950',
      energy: '0,24',
    },
  },
  {
    id: 'choc',
    name: 'Chocolatinas Tirma',
    values: {
      ...blank,
      units: '14',
      price: '1,20',
      minutes: '30',
      material: '0,55',
      supplies: '0,12',
      pack: '0,03',
      rate: '10',
      runtime: '0',
    },
  },
];
const suffix: Record<Field, string> = {
  units: 'uds.',
  price: '€',
  material: '€',
  supplies: '€',
  pack: '€',
  minutes: 'min',
  runtime: 'min',
  watts: 'W',
  energy: '€/kWh',
  rate: '€/h',
  other: '€',
  fee: '%',
  margin: '%',
};
const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const percent = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
const initial: Case = { id: '', name: 'Figura de resina', values: figure };
const colors = ['#8046bb', '#f19758', '#77addf', '#ecbb3a', '#7f829b', '#29836f', '#db5687'];
const validCase = (c: Case) =>
  c &&
  typeof c.id === 'string' &&
  typeof c.name === 'string' &&
  keys.every((k) => typeof c.values?.[k] === 'string') &&
  !!estimate(c.values).result;

export default function ProfitPanel({
  demo,
  jobs,
  scope,
}: {
  demo: boolean;
  jobs: Job[];
  scope: string;
}) {
  const storage = scope ? 'imprimearte:costes:v1:' + (demo ? 'demo' : 'admin:' + scope) : '';
  const [cases, setCases] = useState<Case[]>([]);
  const [current, select] = useState<Case>(demo ? examples[0]! : initial);
  const [note, setNote] = useState('');
  const [sort, setSort] = useState<'profitPerHour' | 'profit' | 'margin'>('profitPerHour');
  const [ready, setReady] = useState(false);
  const [source, setSource] = useState('');
  const [confirm, remove] = useState('');
  useEffect(() => {
    window.scrollTo(0, 0);
    if (!storage) return;
    try {
      const saved = localStorage.getItem(storage);
      const list: Case[] = saved ? JSON.parse(saved) : demo ? examples : [];
      if (!Array.isArray(list) || !list.every(validCase)) throw Error();
      setCases(list);
      setReady(true);
      if (list[0]) select(list[0]);
      else select(initial);
    } catch {
      setNote('No se pudieron leer los cálculos de este navegador. Puedes calcular sin guardar.');
    }
  }, [storage, demo]);
  const v = current.values;
  const { result: r, invalid, reason } = estimate(v);
  function change(values: Partial<Inputs>) {
    select({ ...current, values: { ...v, ...values } });
    setNote('');
  }
  function load(item: Case, origin = '') {
    select(item);
    setSource(origin);
    setNote('');
    remove('');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function storeCases(next: Case[]) {
    try {
      if (!ready || !storage) return false;
      localStorage.setItem(storage, JSON.stringify(next));
      setCases(next);
      return true;
    } catch {
      setNote('No se pudo guardar en este navegador.');
      return false;
    }
  }
  function save(copy = false) {
    if (!r || !current.name.trim()) return;
    const item = {
      ...current,
      id: copy || !current.id ? crypto.randomUUID() : current.id,
      name: current.name.trim(),
    };
    const next = cases.some((x) => x.id === item.id)
      ? cases.map((x) => (x.id === item.id ? item : x))
      : [...cases, item];
    if (storeCases(next)) {
      select(item);
      setNote('Cálculo guardado en este navegador.');
    }
  }
  function field(k: Field) {
    const disabled = (k === 'watts' || k === 'energy') && parse(v.runtime) === 0;
    return (
      <label key={k}>
        {labels[k]}
        <span className="pc-input">
          <input
            aria-label={labels[k]}
            inputMode="decimal"
            maxLength={14}
            placeholder={disabled ? '—' : 'Falta'}
            disabled={disabled}
            value={v[k]}
            aria-invalid={!!v[k] && invalid.includes(k)}
            onChange={(e) => change({ [k]: e.target.value })}
          />
          <small>{suffix[k]}</small>
        </span>
      </label>
    );
  }
  const list = cases
    .map((c) => ({ c, r: estimate(c.values).result! }))
    .sort((a, b) => (b.r[sort] ?? -Infinity) - (a.r[sort] ?? -Infinity));
  const gross = (parse(v.price) * parse(v.units) * 60) / parse(v.minutes);
  return (
    <div className="wb pc">
      <header>
        <div>
          <small>IMPRIMEARTE · {demo ? 'DEMO LOCAL' : 'MI TALLER'}</small>
          <h1>
            Rentabilidad<span>.</span>
          </h1>
        </div>
        <nav>
          <a href="#produccion">
            <ArrowLeft size={17} /> Mi taller
          </a>
          <button onClick={() => load({ id: '', name: '', values: blank })}>
            <Plus size={18} /> Nuevo cálculo
          </button>
        </nav>
      </header>
      {demo && (
        <p className="wb-demo">
          Simulación con costes ficticios. Tus cálculos de prueba se guardan solo en este navegador
          y no cambian los precios de la tienda.
        </p>
      )}
      <div className="pc-grid">
        <div className="pc-form">
          <section>
            <div className="wb-between">
              <h2>Producto y venta</h2>
              <select
                aria-label="Cargar producto o trabajo"
                value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (id === 'figure') load(initial);
                  else if (id === 'tirma')
                    load({
                      id: '',
                      name: 'Chocolatinas Tirma',
                      values: { ...blank, price: '1,20', units: '14' },
                    });
                  else {
                    const j = jobs.find((j) => jobId(j) === id);
                    if (j)
                      load(
                        {
                          id: '',
                          name: j.product,
                          values: {
                            ...blank,
                            units: String(j.quantity),
                            price: String(j.price ?? '').replace('.', ','),
                            minutes: String(j.personMinutes ?? ''),
                            runtime: String(j.machineMinutes ?? ''),
                          },
                        },
                        'Pedido #' +
                          j.orderId.slice(0, 8) +
                          ' · Comprueba el precio de esta línea y ajusta cualquier descuento del pedido.'
                      );
                  }
                }}
              >
                <option value="" disabled>
                  Cargar datos…
                </option>
                <option value="figure">Figura base · 50 €</option>
                <option value="tirma">Tirma · 14 unidades</option>
                {jobs.length > 0 && (
                  <optgroup label="Trabajos del taller">
                    {jobs.map((j) => (
                      <option key={jobId(j)} value={jobId(j)}>
                        #{j.orderId.slice(0, 8)} · {j.quantity} × {j.product}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            {source && <p>{source}</p>}
            <label>
              Nombre del cálculo
              <input
                className="pc-name"
                placeholder="Ej. Gorra con iniciales"
                maxLength={100}
                value={current.name}
                onChange={(e) => {
                  select({ ...current, name: e.target.value });
                  setNote('');
                }}
              />
            </label>
            <div className="pc-fields">
              {field('units')}
              {field('price')}
            </div>
            <p>Usa el precio por unidad después de descuentos, sin impuestos ni envío.</p>
          </section>
          <section>
            <h2>Costes por unidad</h2>
            <div className="pc-fields three">
              {field('material')}
              {field('supplies')}
              {field('pack')}
            </div>
            <p>
              Incluye la pieza base, la tinta o pintura y la caja. Si un coste no aplica, escribe 0.
            </p>
          </section>
          <section>
            <h2>Tiempo del lote completo</h2>
            <div className="pc-fields">
              {field('minutes')}
              {field('rate')}
            </div>
            <p>
              Cuenta el diseño, la preparación y el acabado de todas las unidades. Excluye la
              impresión desatendida.
            </p>
            <div className="pc-fields three">
              {field('runtime')}
              {field('watts')}
              {field('energy')}
            </div>
            <p>
              Para varias máquinas, incluye el consumo adicional en otros costes. Si no usas
              máquina, indica 0 minutos.
            </p>
          </section>
          <section>
            <h2>Otros gastos y objetivo</h2>
            <div className="pc-fields three">
              {field('other')}
              {field('fee')}
              {field('margin')}
            </div>
            <p>
              Incluye aquí mermas, desgaste o gastos fijos del lote. La comisión se aplica a la
              venta. El margen es el porcentaje de venta que quieres conservar después de cubrir los
              costes.
            </p>
          </section>
        </div>
        <div className="pc-side">
          <section className="pc-total" data-loss={!!r && r.profit < 0} aria-live="polite">
            <div className="wb-between">
              <b>{r ? 'Resultado del lote' : 'Cálculo pendiente'}</b>
              <Calculator size={22} />
            </div>
            {r ? (
              <>
                <div className="pc-value">{eur(r.profit)}</div>
                <p>
                  Margen {percent(r.margin)} · {eur(r.unitProfit)} por unidad
                </p>
                <div className="pc-pair">
                  <div>
                    Para pagarte por hora
                    <b>{r.availablePerHour === null ? '—' : eur(r.availablePerHour)}</b>
                  </div>
                  <div>
                    Beneficio por hora<b>{r.profitPerHour === null ? '—' : eur(r.profitPerHour)}</b>
                  </div>
                </div>
                <p>
                  La primera cifra descuenta los gastos. La segunda descuenta también tu tiempo a{' '}
                  {eur(parse(v.rate))}/h.
                </p>
              </>
            ) : (
              <>
                {Number.isFinite(gross) && gross > 0 && (
                  <>
                    <div className="pc-value">{eur(gross)}/h</div>
                    <p>Ingreso por hora antes de descontar gastos.</p>
                  </>
                )}
                <p>{reason || 'Completa o revisa los siguientes campos.'}</p>
                <ul>
                  {invalid.map((k) => (
                    <li key={k}>{labels[k]}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
          {r && (
            <section className="pc-distribution">
              <div className="wb-between">
                <h2>Coste del lote</h2>
                <strong>{eur(r.cost)}</strong>
              </div>
              <div className="pc-bar">
                {r.parts.map((part, i) => (
                  <i key={part.name} style={{ background: colors[i], flexGrow: part.value }} />
                ))}
              </div>
              {r.parts.map((part, i) => (
                <div className="pc-line" key={part.name}>
                  <i style={{ background: colors[i] }} />
                  {part.name}
                  {i === 3
                    ? ' · ' + r.kwh.toLocaleString('es-ES', { maximumFractionDigits: 3 }) + ' kWh'
                    : ''}
                  <b>{eur(part.value)}</b>
                </div>
              ))}
              <div className="pc-line pc-revenue">
                Venta del lote<b>{eur(r.revenue)}</b>
              </div>
              <div className="pc-pair">
                <div>
                  Cubrir costes<b>{eur(r.floor)}</b>
                </div>
                <div>
                  Margen del {percent(parse(v.margin))}
                  <b>{eur(r.target)}</b>
                </div>
              </div>
              <p>
                Precios por unidad para este lote. Estimación basada únicamente en los gastos
                introducidos.
              </p>
            </section>
          )}
          <div className="pc-actions">
            <button disabled={!r || !ready || !current.name.trim()} onClick={() => save()}>
              <Bookmark size={18} />
              {current.id ? 'Guardar cambios' : 'Guardar cálculo'}
            </button>
            {current.id && (
              <button disabled={!r || !ready || !current.name.trim()} onClick={() => save(true)}>
                Guardar copia
              </button>
            )}
          </div>
          <p role="status">
            {note ||
              'Se guarda en este navegador. Para comparar alternativas, cambia el nombre y guarda una copia.'}
          </p>
        </div>
      </div>
      <section className="pc-saved">
        <div className="wb-between">
          <h2>Comparar productos</h2>
          <select
            aria-label="Ordenar cálculos"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="profitPerHour">Beneficio por hora</option>
            <option value="profit">Beneficio del lote</option>
            <option value="margin">Margen</option>
          </select>
        </div>
        {!list.length && <p>Guarda tu primer cálculo para compararlo con otros productos.</p>}
        {list.map(({ c, r: res }) => (
          <div className="pc-row" key={c.id}>
            <button onClick={() => load(c)}>
              <strong>
                {c.name}
                <small>
                  {c.values.units} uds. · {eur(parse(c.values.price))} / ud.
                </small>
              </strong>
              <span>
                Beneficio del lote<b>{eur(res.profit)}</b>
              </span>
              <span>
                Margen<b>{percent(res.margin)}</b>
              </span>
              <span>
                Beneficio por hora<b>{res.profitPerHour === null ? '—' : eur(res.profitPerHour)}</b>
              </span>
            </button>
            {confirm === c.id ? (
              <div>
                <button
                  onClick={() => {
                    if (storeCases(cases.filter((x) => x.id !== c.id))) {
                      if (c.id === current.id) select({ ...current, id: '' });
                      remove('');
                      setNote('Cálculo eliminado.');
                    }
                  }}
                >
                  Eliminar
                </button>{' '}
                <button onClick={() => remove('')}>Cancelar</button>
              </div>
            ) : (
              <button aria-label={'Eliminar ' + c.name} onClick={() => remove(c.id)}>
                <Trash2 size={18} />
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
