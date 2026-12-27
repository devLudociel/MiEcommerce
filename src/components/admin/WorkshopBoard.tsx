import { useBatch } from './useBatch';
import { transition } from '../../lib/production/batch';
import { isTrial } from '../../lib/production/trial';
import { Messages, PieceControls } from './PieceControls';
import { steps, stageStatus, stageUpdate, type Stage } from '../../lib/production/stages';
import OrderJourney from './OrderJourney';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  RefreshCw,
  Search,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import {
  machines,
  statuses,
  attention,
  jobId,
  loadFor,
  dateKey,
  type Job,
  type Machine,
  type Plan,
} from '../../lib/production/board';
import {
  claveDia,
  sumarDias,
  formatearMinutos as duration,
} from '../../lib/production/calculations';
import './workshop-board.css';
import BoxStudio from './BoxStudio';
import ProfitPanel from './ProfitPanel';

const machineList = Object.keys(machines) as Machine[];
const palette: Record<Machine, string> = {
  resin: '#e5d6ff',
  dtf: '#ffddc6',
  cap: '#c8ebff',
  laser: '#f4dfbb',
  omni: '#ffd9e8',
  manual: '#fee99f',
  a1: '#c3eedf',
  ams: '#c8defe',
  other: '#ecebef',
};
const date = (day: string) => new Date(day + 'T12:00:00');
const short = (day: string) =>
  day ? date(day).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : 'Sin fecha';
const shift = (day: string, n: number) => claveDia(sumarDias(date(day), n));
const tag = (m: Machine) => (
  <span className="wb-tag" style={{ background: palette[m] }}>
    {machines[m]}
  </span>
);
const prefs = 'imprimearte:horas-jornada';
const tabs = [
  'Todos',
  'Día elegido',
  'Por planificar',
  'Atención',
  'Por aprobar',
  'Listos',
] as const;
type Tab = (typeof tabs)[number];
export default function WorkshopBoard({ demo }: { demo?: Job[] }) {
  const today = dateKey(new Date());
  const [section, setSection] = useState('');
  const [scope, setScope] = useState(demo ? 'demo' : '');
  useEffect(() => {
    const sync = () => setSection(location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const [day, pickDay] = useState(today);
  const [jobs, setJobs] = useState<Job[]>(demo ?? []);
  const [outgoing, track] = useState<Record<string, { status: string; lines: Job[] }>>({});
  const [q, search] = useState('');
  const focus = q.trim().replace(/^#/, '');
  const archived = demo && Object.hasOwn(outgoing, focus) ? outgoing[focus] : undefined;
  const lines = archived?.lines ?? jobs.filter((j) => j.orderId === focus);
  const [busy, setBusy] = useState(!demo);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [editing, edit] = useState<Job>();
  const [filter, filterBy] = useState<Tab>('Todos');
  const [machine, choose] = useState('');
  const [hours, setHours] = useState(7);
  const [saving, setSaving] = useState(false);
  const [saveError, fail] = useState('');
  const editor = useRef<HTMLDialogElement>(null);
  async function api(body?: object) {
    const { auth } = await import('../../lib/firebase');
    await auth.authStateReady();
    const token = await auth.currentUser?.getIdToken();
    setScope(auth.currentUser?.uid ?? '');
    if (!token) throw Error('Vuelve a iniciar sesión para consultar el taller.');
    const result = await fetch('/api/admin/workshop-board', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = await result.json();
    if (!result.ok) throw Error(data.error || 'No se pudo consultar el taller.');
    return data;
  }
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      track({});
      setJobs(demo ?? (await api()).jobs);
    } catch {
      setError('No se pudieron cargar los pedidos. Actualiza la lista o vuelve a iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('pedido');
    if (requested) search(requested);
    if (!demo) {
      try {
        const hours = Number(localStorage.getItem(prefs));
        if (hours > 0 && hours <= 24) setHours(hours);
      } catch {}
      void refresh();
    }
  }, []);
  useEffect(() => {
    if (editing) editor.current?.showModal();
  }, [editing]);
  async function save(form: HTMLFormElement) {
    const job = editing;
    if (!job || saving) return;
    const data = Object.fromEntries(new FormData(form));
    const stage = data.stage as Stage;
    const changes = stageUpdate(
      {
        name: job.product,
        productSlug: job.productSlug,
        productionStatus: job.status,
        productionStage: job.stage,
        approvedAt: job.approvedAt,
      },
      stage,
      new Date().toISOString()
    );
    if (!changes) return fail('Guarda la aprobación antes de fabricar.');
    if (
      !demo &&
      stage === 'approved' &&
      job.stage !== stage &&
      !confirm('¿El cliente ha aprobado este diseño por WhatsApp?')
    )
      return;
    if (
      !demo &&
      job.approvedAt &&
      ['pending', 'design', 'waiting'].includes(stage) &&
      !confirm('Se quitarán la aprobación y la referencia a la imagen definitiva. ¿Continuar?')
    )
      return;
    const plan: Plan & { stage: Stage } = {
      stage,
      machine: data.machine as Machine,
      status: stageStatus(stage),
      day: String(data.day),
      due: String(data.due),
      personMinutes: data.person === '' ? null : Number(data.person),
      machineMinutes: data.equipment === '' ? null : Number(data.equipment),
    };
    setMessage('');
    setSaving(true);
    fail('');
    try {
      if (demo)
        setJobs((old) =>
          old.map((j) =>
            jobId(j) === jobId(job)
              ? {
                  ...j,
                  ...plan,
                  approvedAt: 'approvedAt' in changes ? changes.approvedAt : j.approvedAt,
                  suggested: false,
                }
              : j
          )
        );
      else {
        await api({
          ...plan,
          orderId: job.orderId,
          itemIndex: job.itemIndex,
          version: job.version,
        });
        await refresh();
      }
      editor.current?.close();
      setMessage(job.product + ' · ' + steps[stage] + ' · ' + short(plan.day));
    } catch (e) {
      fail(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  }
  const start = shift(day, -((date(day).getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => shift(start, i));
  const load = loadFor(jobs, day),
    limit = hours * 60,
    excess = load.manual - limit;
  const matches = (j: Job, t: Tab) =>
    t === 'Todos' ||
    (t === 'Por aprobar'
      ? j.stage === 'waiting'
      : t === 'Listos'
        ? j.status === 'ready'
        : j.status !== 'ready' &&
          (t === 'Día elegido'
            ? j.day === day
            : t === 'Atención'
              ? !!attention(j, today)
              : !j.day || j.machine === 'other' || j.personMinutes === null));
  const rows = jobs
    .filter(
      (j) =>
        matches(j, filter) &&
        (!machine || j.machine === machine) &&
        [j.product, j.orderId, j.box?.name, j.box?.style, j.source, machines[j.machine]]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase().replace(/^#/, ''))
    )
    .sort(
      (a, b) =>
        Number(a.status === 'ready') - Number(b.status === 'ready') ||
        Number(!!attention(b, today)) - Number(!!attention(a, today)) ||
        (a.due || 'z').localeCompare(b.due || 'z') ||
        (a.day || 'z').localeCompare(b.day || 'z')
    );
  const clear = () => {
    choose('');
    filterBy('Todos');
    search('');
  };
  const batchRows = rows.map((j) => ({
    orderId: j.orderId,
    itemIndex: j.itemIndex,
    label: j.box?.name || j.product + ' · ' + (j.itemIndex + 1),
    ...transition(
      {
        name: j.product,
        productSlug: j.productSlug,
        productionStage: j.stage,
        productionStatus: j.status,
        approvedAt: j.approvedAt,
      },
      !j.pendingPayment,
      j.needsFile
    ),
  }));
  const batch = useBatch(batchRows, busy || saving || !!editing, refresh);
  if (section === '#miniyo') return <BoxStudio jobs={jobs} demo={!!demo} />;
  if (section === '#rentabilidad')
    return (
      <ProfitPanel demo={!!demo} jobs={jobs.filter((j) => !isTrial(j.orderId))} scope={scope} />
    );
  return (
    <div className="wb">
      <header>
        <div>
          <small>IMPRIMEARTE · {demo ? 'DEMO LOCAL' : 'PRODUCCIÓN'}</small>
          <h1>
            Mi taller<span>.</span>
          </h1>
        </div>
        <nav>
          {!demo && (
            <a href="/admin/produccion?vista=semana">
              <CalendarDays size={17} /> Tareas manuales
            </a>
          )}
          <a href="#rentabilidad">
            Rentabilidad <ArrowUpRight size={16} />
          </a>
          <button
            disabled={busy || saving}
            onClick={() => {
              clear();
              setMessage('');
              pickDay(today);
              void refresh();
            }}
          >
            <RefreshCw size={16} />
            {demo ? 'Reiniciar demo' : 'Actualizar'}
          </button>
        </nav>
      </header>
      {demo && (
        <p className="wb-demo">Pedidos y tiempos de ejemplo. Los cambios se borran al recargar.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p role="status">Cargando trabajos…</p>
      ) : (
        !error && (
          <>
            <div className="wb-summary">
              <section className="wb-time">
                <div className="wb-between">
                  <h2>
                    <Clock3 size={21} /> Trabajo manual
                  </h2>
                  <label>
                    Jornada{' '}
                    <select
                      aria-label="Horas de jornada"
                      value={hours}
                      onChange={(e) => {
                        const h = Number(e.target.value);
                        setHours(h);
                        if (!demo)
                          try {
                            localStorage.setItem(prefs, String(h));
                          } catch {}
                      }}
                    >
                      {[...new Set([4, 5, 6, 7, 8, 9, 10, 12, hours])]
                        .sort((a, b) => a - b)
                        .map((n) => (
                          <option key={n} value={n}>
                            {n} h
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="wb-hours">
                  {duration(load.manual)} <span>/ {duration(limit)}</span>
                </div>
                <meter
                  min={0}
                  max={limit}
                  value={Math.min(limit, load.manual)}
                  aria-label="Trabajo manual previsto"
                />
                <p>
                  {excess > 0 ? (
                    <b>Superas la jornada en {duration(excess)}</b>
                  ) : (
                    duration(-excess) + ' sin asignar'
                  )}
                  {load.missing > 0 ? ' · ' + load.missing + ' sin estimar' : ''}
                </p>
                <div className="wb-between wb-week">
                  <button aria-label="Semana anterior" onClick={() => pickDay(shift(day, -7))}>
                    <ChevronLeft size={17} />
                  </button>
                  <strong>
                    {short(start)} – {short(week[6]!)} · {date(day).getFullYear()}
                  </strong>
                  <button aria-label="Semana siguiente" onClick={() => pickDay(shift(day, 7))}>
                    <ChevronRight size={17} />
                  </button>
                  <button onClick={() => pickDay(today)}>Hoy</button>
                </div>
                <div className="wb-days">
                  {week.map((d, i) => {
                    const daily = loadFor(jobs, d);
                    return (
                      <button
                        key={d}
                        aria-label={short(d) + ', ' + duration(daily.manual)}
                        aria-pressed={d === day}
                        onClick={() => {
                          pickDay(d);
                          filterBy('Día elegido');
                          choose('');
                          search('');
                        }}
                      >
                        {'LMXJVSD'[i]}
                        <strong>{date(d).getDate()}</strong>
                        <i
                          style={{
                            background:
                              daily.manual > limit
                                ? '#dd3a63'
                                : daily.count
                                  ? '#edb036'
                                  : 'transparent',
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
              <section className="wb-machines">
                <div className="wb-between">
                  <h2>Máquinas y puestos</h2>
                  <strong>{short(day)}</strong>
                </div>
                <p>{load.count} trabajos pendientes · Tiempo de máquina</p>
                {!load.count && <p>Sin trabajos programados para este día.</p>}
                {load.equipment.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => {
                      choose(m.key);
                      filterBy('Día elegido');
                      search('');
                    }}
                  >
                    {tag(m.key)}
                    <span>× {m.count}</span>
                    <b>
                      {m.key === 'manual'
                        ? '—'
                        : m.minutes
                          ? duration(m.minutes) + (m.missing ? ' + ?' : '')
                          : m.missing
                            ? 'Sin estimar'
                            : '0 m'}
                    </b>
                    <ArrowUpRight size={17} />
                  </button>
                ))}
              </section>
            </div>
            <div className="wb-between wb-caption">
              <h2>Cola de producción</h2>
              <div className="wb-filters">
                <label>
                  <Search size={17} />
                  <input
                    aria-label="Buscar pedido o producto"
                    placeholder="Pedido, nombre o producto"
                    type="search"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <label>
                  <SlidersHorizontal size={16} />
                  <select
                    aria-label="Filtrar por máquina"
                    value={machine}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">Todos los puestos</option>
                    {machineList.map((key) => (
                      <option key={key} value={key}>
                        {machines[key]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="wb-tabs">
              {tabs.map((t) => (
                <button key={t} aria-pressed={filter === t} onClick={() => filterBy(t)}>
                  {t === 'Día elegido' ? short(day) : t} ·{' '}
                  {jobs.filter((j) => matches(j, t)).length}
                </button>
              ))}
            </div>
            <div role="status">{message}</div>
            {lines.length > 0 &&
              (demo ? (
                <OrderJourney
                  demo
                  busy={false}
                  order={{
                    id: focus,
                    status: archived?.status ?? 'processing',
                    paymentStatus: lines.some((j) => j.pendingPayment) ? 'pending' : 'paid',
                    items: lines.map((j) => ({
                      productionStatus: j.status,
                      customization: { designMode: j.needsFile ? 'send-later' : '' },
                    })),
                  }}
                  onAdvance={() => {
                    const pay = lines.some((j) => j.pendingPayment),
                      file = lines.some((j) => j.needsFile);
                    setJobs((old) =>
                      old.map((j) =>
                        j.orderId !== focus
                          ? j
                          : pay
                            ? { ...j, pendingPayment: false }
                            : file
                              ? { ...j, needsFile: false }
                              : j.status === 'pending'
                                ? {
                                    ...j,
                                    status: 'in_production',
                                    stage: 'approved',
                                    approvedAt: new Date().toISOString(),
                                  }
                                : {
                                    ...j,
                                    status: 'ready',
                                    stage: 'ready',
                                    approvedAt: j.approvedAt || new Date().toISOString(),
                                  }
                      )
                    );
                  }}
                  onShip={() => {
                    track((o) => ({ ...o, [focus]: { status: 'shipped', lines } }));
                    setJobs((old) => old.filter((j) => j.orderId !== focus));
                  }}
                  onDeliver={() =>
                    track((o) => ({ ...o, [focus]: { status: 'delivered', lines } }))
                  }
                />
              ) : (
                <a
                  className="block my-4 font-bold underline"
                  href={'/admin/orders/' + encodeURIComponent(focus)}
                >
                  Abrir pedido · {lines.filter((j) => j.status === 'ready').length} de{' '}
                  {lines.length} trabajos listos →
                </a>
              ))}

            {demo && archived && (
              <Messages
                demo
                messages={{
                  tracking:
                    '¡Hola! 😊 Tu pedido de ImprimeArte ya ha salido con Correos. El número de seguimiento es DEMO-123.',
                }}
              />
            )}
            {!demo && rows.length > 0 && batch.toolbar}
            <div className="wb-list">
              {!rows.length && !archived && (
                <p>
                  No hay trabajos en esta vista. <button onClick={clear}>Ver todos</button>
                </p>
              )}
              {rows.map((j, index) => (
                <div className="ia-batch-row" key={jobId(j)}>
                  {!demo && batch.check(batchRows[index]!)}
                  <button
                    className="wb-row"
                    disabled={batch.busy}
                    onClick={() => {
                      fail('');
                      edit(j);
                    }}
                  >
                    <div>
                      <small>
                        #{j.orderId.slice(0, 8).toUpperCase()} · {j.source}
                      </small>
                      <strong>
                        {j.quantity} × {j.product}
                        {j.box?.name && ' · ' + j.box.name}
                      </strong>
                      {(j.needsFile || j.pendingPayment) && (
                        <em>
                          {[j.needsFile && 'Revisar archivo', j.pendingPayment && 'Comprobar pago']
                            .filter(Boolean)
                            .join(' · ')}
                        </em>
                      )}
                    </div>
                    <div>{tag(j.machine)}</div>
                    <div>
                      <strong>{short(j.day)}</strong>
                      <small>{j.due ? 'Límite ' + short(j.due) : 'Sin límite'}</small>
                      {attention(j, today) &&
                        !['Comprobar pago', 'Revisar archivo'].includes(attention(j, today)) && (
                          <em>{attention(j, today)}</em>
                        )}
                    </div>
                    <div>
                      <strong>
                        {j.personMinutes === null
                          ? 'Sin estimar'
                          : duration(j.personMinutes) + (j.suggested ? ' aprox.' : '')}
                      </strong>
                      <small>
                        {j.machineMinutes === null
                          ? 'Manual'
                          : 'Manual · ' + duration(j.machineMinutes) + ' máq.'}
                      </small>
                    </div>
                    <div>
                      <i data-status={j.status} />
                      {j.stage ? steps[j.stage] : statuses[j.status]}
                    </div>
                    <ArrowUpRight size={19} />
                  </button>
                </div>
              ))}
            </div>
            <p className="wb-note">
              Solo pedidos abiertos. La jornada suma las horas manuales pendientes de los pedidos
              del día, sin incluir las tareas de «Mi semana». El tiempo de máquina se cuenta aparte.
            </p>
          </>
        )
      )}
      <dialog
        ref={editor}
        aria-labelledby="job-heading"
        onClose={() => edit(undefined)}
        onCancel={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        {editing && (
          <form
            key={jobId(editing)}
            onSubmit={(e) => {
              e.preventDefault();
              void save(e.currentTarget);
            }}
          >
            <div className="wb-between">
              <small>
                #{editing.orderId.slice(0, 8).toUpperCase()} · {editing.source}
              </small>
              <button
                type="button"
                aria-label="Cerrar"
                disabled={saving}
                onClick={() => editor.current?.close()}
              >
                <X />
              </button>
            </div>
            <h2 id="job-heading">
              {editing.quantity} × {editing.product}
            </h2>

            <PieceControls
              piece={{
                name: [editing.product, editing.box?.name].filter(Boolean).join(' · '),
                productSlug: editing.productSlug,
                productionStage: editing.stage,
                productionStatus: editing.status,
                approvedAt: editing.approvedAt,
              }}
              phone={editing.phone}
              customer={editing.customer}
              position={editing.itemIndex + 1}
              allowReady={
                !editing.pendingPayment &&
                !editing.needsFile &&
                jobs.filter((j) => j.orderId === editing.orderId).length === 1
              }
              demo={!!demo || isTrial(editing.orderId)}
            />
            {editing.suggested && (
              <p>Estimación por figura · 30 min de modelado, 6 h de pintura y 30 min de caja.</p>
            )}
            <label>
              Puesto principal
              <select name="machine" defaultValue={editing.machine}>
                {machineList.map((key) => (
                  <option key={key} value={key}>
                    {machines[key]}
                  </option>
                ))}
              </select>
            </label>
            <div className="wb-fields">
              <label>
                Día de trabajo
                <input type="date" name="day" defaultValue={editing.day} />
              </label>
              <label>
                Límite de producción
                <input type="date" name="due" defaultValue={editing.due} />
              </label>
            </div>
            <button
              type="button"
              className="wb-assign"
              onClick={(e) => {
                const input = e.currentTarget.form?.elements.namedItem('day') as HTMLInputElement;
                input.value = day;
              }}
            >
              Usar el día elegido · {short(day)}
            </button>
            <div className="wb-fields">
              <label>
                Manual (min)
                <input
                  type="number"
                  min="0"
                  max="600000"
                  name="person"
                  placeholder="Sin estimar"
                  defaultValue={editing.personMinutes ?? ''}
                />
              </label>
              <label>
                Máquina (min)
                <input
                  type="number"
                  min="0"
                  max="600000"
                  name="equipment"
                  placeholder="Sin estimar"
                  defaultValue={editing.machineMinutes ?? ''}
                />
              </label>
            </div>
            <p>Indica el tiempo total de este trabajo. Deja en blanco lo que aún no sepas.</p>

            <p>El estado es interno. No cambia el pago ni avisa al cliente.</p>
            {saveError && <p role="alert">{saveError}</p>}
            <button className="wb-save" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar planificación'}
            </button>
            {!demo && (
              <a href={'/admin/orders/' + encodeURIComponent(editing.orderId)}>
                Abrir pedido completo ↗
              </a>
            )}
          </form>
        )}
      </dialog>
    </div>
  );
}
