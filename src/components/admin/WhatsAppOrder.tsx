import { useState, useEffect } from 'react';
import { MessageCircle, Plus, Trash2, Check, Camera } from 'lucide-react';
import { editions, miniExtras, miniSlug } from '../../lib/miniyo';
import { styles } from '../../lib/miniPack';
import {
  blankGroup,
  blankPiece,
  euros,
  orderSchema,
  quote,
  type Draft,
  type Group,
} from '../../lib/orders/whatsapp';
import { postOrder, uploadPhoto } from './OrderPhoto';
import './whatsapp-order.css';
function Photo({ file, onChange }: { file?: File; onChange: (f?: File) => void }) {
  const [src, set] = useState('');
  useEffect(() => {
    if (!file) {
      set('');
      return;
    }
    const url = URL.createObjectURL(file);
    set(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="wa-photo">
      <label>
        {src ? <img src={src} alt="Referencia" /> : <Camera size={19} />}{' '}
        {file ? 'Cambiar' : 'Añadir foto'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onChange(f);
            e.target.value = '';
          }}
        />
      </label>
      {file && (
        <button type="button" onClick={() => onChange()}>
          Quitar
        </button>
      )}
    </div>
  );
}
type Line = Group & { local: string; files: (File | undefined)[] };
const line = (slug?: string): Line => ({
  ...blankGroup(slug),
  local: crypto.randomUUID(),
  files: [],
});
import {usePublicCatalog} from '../hooks/usePublicCatalog';
export default function WhatsAppOrder() {
  const {products}=usePublicCatalog();
  const [rows, update] = useState<Line[]>(() => [line()]);
  const [delivery, ship] = useState<Draft['delivery']>('pickup');
  const [paid, mark] = useState(false),
    [busy, wait] = useState(false),
    [error, tell] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const [add, choose] = useState(miniSlug);
  const totals = quote(rows, delivery);
  const missing = rows.reduce(
    (n, r) => n + (r.slug === miniSlug ? r.pieces.filter((_, i) => !r.files[i]).length : 0),
    0
  );
  function change(i: number, patch: Partial<Line>) {
    update((old) => old.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  }
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    tell('');
    const fields = Object.fromEntries(new FormData(form));
    const groups = rows.map(({ local, files, ...g }) => g);
    const result = orderSchema.safeParse({
      address: '',
      zipCode: '',
      city: '',
      ...fields,
      delivery,
      key,
      paid,
      groups,
      totalCents: totals.total,
    });
    if (!result.success) {
      tell(
        'Revisa el teléfono, el correo, los importes y la dirección. Usa un código postal de Canarias y evita los signos < y >.'
      );
      return;
    }
    if (
      paid &&
      !confirm(
        '¿Confirmas que ya has recibido ' +
          euros(totals.total) +
          '? Este registro no realiza ningún cobro.'
      )
    )
      return;
    wait(true);
    try {
      for (const [i, g] of result.data.groups.entries())
        for (const [j, p] of g.pieces.entries()) {
          const f = rows[i]?.files[j];
          if (f) p.file = await uploadPhoto(f);
        }
      const id = await postOrder(result.data);
      location.replace('/admin/orders/' + encodeURIComponent(id));
    } catch (e) {
      tell(
        e instanceof Error && !e.message.includes('Firebase')
          ? e.message
          : 'No se pudo guardar. Revisa las fotos y vuelve a intentarlo.'
      );
      wait(false);
    }
  }
  return (
    <div className="wa-wrap">
      <a href="/admin/orders">← Pedidos</a>
      <h1>Pedido de WhatsApp</h1>
      <p>Registra lo acordado con el cliente. Podrás compartir el seguimiento desde la ficha.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <fieldset disabled={busy}>
          <section>
            <h2>1. Cliente</h2>
            <div className="wa-grid">
              <label>
                Nombre
                <input name="firstName" required maxLength={70} autoComplete="off" />
              </label>
              <label>
                Apellidos
                <input name="lastName" maxLength={90} />
              </label>
              <label>
                WhatsApp
                <input type="tel" name="phone" required placeholder="+34 600 000 000" />
              </label>
              <label>
                Correo opcional
                <input type="email" name="email" />
              </label>
            </div>
          </section>
          <section>
            <h2>2. Productos</h2>
            {rows.map((r, i) => {
              const mini = r.slug === miniSlug;
              return (
                <div className="wa-group" key={r.local}>
                  <div className="wa-row">
                    <select
                      aria-label="Producto"
                      value={r.slug}
                      onChange={(e) => {
                        if (
                          (r.files.some(Boolean) ||
                            r.pieces.some(
                              (p) => p.name || p.notes || p.message || p.extras.length
                            ) ||
                            r.cents) &&
                          !confirm('¿Sustituir este producto y quitar su personalización?')
                        )
                          return;
                        change(i, line(e.target.value));
                      }}
                    >
                      {products.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        aria-label="Quitar producto"
                        onClick={() => {
                          if (confirm('¿Quitar este producto del pedido?'))
                            update(rows.filter((x) => x !== r));
                        }}
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                  {mini ? (
                    <>
                      <div className="wa-grid">
                        <label>
                          Estilo del grupo
                          <select
                            value={r.style}
                            onChange={(e) => change(i, { style: e.target.value as Group['style'] })}
                          >
                            {styles.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Tamaño
                          <select
                            value={r.edition}
                            onChange={(e) =>
                              change(i, { edition: e.target.value as Group['edition'] })
                            }
                          >
                            {editions.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} · {v.cm} cm
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="wa-count">
                        {[1, 2, 3, 4].map((n) => (
                          <button
                            type="button"
                            key={n}
                            aria-pressed={n === r.quantity}
                            onClick={() => {
                              if (
                                n < r.quantity &&
                                !confirm('Se quitarán las últimas figuras y sus datos. ¿Continuar?')
                              )
                                return;
                              change(i, {
                                quantity: n,
                                pieces: Array.from(
                                  { length: n },
                                  (_, k) => r.pieces[k] ?? blankPiece()
                                ),
                                files: r.files.slice(0, n),
                              });
                            }}
                          >
                            {n === 1 ? '1 figura' : n + ' figuras'}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="wa-grid">
                      <label>
                        Unidades
                        <input
                          type="number"
                          min="1"
                          max="500"
                          required
                          defaultValue="1"
                          onChange={(e) => change(i, { quantity: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        Precio por unidad (€)
                        <input
                          type="number"
                          required
                          min="0.01"
                          step="0.01"
                          onChange={(e) =>
                            change(i, { cents: Math.round(Number(e.target.value) * 100) })
                          }
                        />
                      </label>
                    </div>
                  )}
                  {r.pieces.map((p, j) => {
                    const patch = (v: Partial<typeof p>) =>
                      change(i, { pieces: r.pieces.map((x, k) => (k === j ? { ...x, ...v } : x)) });
                    return (
                      <div className="wa-person" key={j}>
                        <div className="wa-row">
                          <b>{mini ? 'Figura ' + (j + 1) : 'Personalización'}</b>
                          <Photo
                            file={r.files[j]}
                            onChange={(f) => {
                              const files = r.files.slice();
                              files[j] = f;
                              change(i, { files });
                            }}
                          />
                        </div>
                        {mini && (
                          <div className="wa-grid">
                            <label>
                              Nombre en la caja
                              <input
                                value={p.name}
                                onChange={(e) => patch({ name: e.target.value })}
                                maxLength={65}
                              />
                            </label>
                            <label>
                              Dedicatoria
                              <input
                                value={p.message}
                                onChange={(e) => patch({ message: e.target.value })}
                                maxLength={150}
                              />
                            </label>
                          </div>
                        )}
                        <label>
                          Detalles
                          <input
                            placeholder={
                              mini
                                ? 'Ropa, pose, color de caja…'
                                : 'Talla, color, diseño y ubicación…'
                            }
                            value={p.notes}
                            maxLength={600}
                            onChange={(e) => patch({ notes: e.target.value })}
                          />
                        </label>
                        {mini && (
                          <details>
                            <summary>
                              Extras {p.extras.length ? '· ' + p.extras.length : ''}
                            </summary>
                            {miniExtras.map((x) => (
                              <label className="wa-check" key={x.id}>
                                <input
                                  type="checkbox"
                                  checked={p.extras.includes(x.id)}
                                  onChange={(e) =>
                                    patch({
                                      extras: e.target.checked
                                        ? [...p.extras, x.id]
                                        : p.extras.filter((id) => id !== x.id),
                                    })
                                  }
                                />
                                {x.label} · {euros(Math.round(x.price * 100))}
                              </label>
                            ))}
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <small>
              Fotos JPG, PNG o WebP de hasta 5 MB. Puedes adjuntar las fotos de MINIYO más tarde.
            </small>
            <div className="wa-row">
              <select
                aria-label="Otro producto"
                value={add}
                onChange={(e) => choose(e.target.value)}
              >
                {products.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={rows.length >= 12}
                onClick={() => update([...rows, line(add)])}
              >
                <Plus size={16} /> Añadir
              </button>
            </div>
          </section>
          <section>
            <h2>3. Entrega y pago</h2>
            <div className="wa-grid">
              <label>
                Entrega
                <select
                  value={delivery}
                  onChange={(e) => ship(e.target.value as Draft['delivery'])}
                >
                  <option value="pickup">Recogida en taller</option>
                  <option value="correos">Correos · Canarias</option>
                  <option value="mrw">MRW · Canarias</option>
                </select>
              </label>
              <label>
                Entrega prevista (opcional)
                <input type="date" name="date" />
              </label>
              {delivery !== 'pickup' && (
                <>
                  <label className="wa-wide">
                    Dirección
                    <input name="address" required />
                  </label>
                  <label>
                    Localidad
                    <input name="city" required />
                  </label>
                  <label>
                    Código postal
                    <input
                      name="zipCode"
                      required
                      inputMode="numeric"
                      pattern="(35|38)[0-9]{3}"
                      title="Código postal de Canarias"
                    />
                  </label>
                </>
              )}
              <label>
                Método de pago
                <select name="method">
                  <option value="bizum">Bizum</option>
                  <option value="transfer">Transferencia</option>
                  <option value="cash">Efectivo</option>
                </select>
              </label>
              <label className="wa-check">
                <input type="checkbox" checked={paid} onChange={(e) => mark(e.target.checked)} />
                Pago ya recibido
              </label>
            </div>
          </section>
        </fieldset>
        <aside>
          <h2>
            <MessageCircle size={21} /> Resumen
          </h2>
          {rows.map((r, i) => (
            <div className="wa-cost" key={r.local}>
              <span>
                {r.quantity} × {products.find((p) => p.slug === r.slug)?.name}
                {r.slug === miniSlug && (
                  <small>
                    {styles.find((s) => s.id === r.style)?.name} ·{' '}
                    {editions.find((e) => e.id === r.edition)?.name}
                    {r.edition === 'original' &&
                    r.quantity > 1 &&
                    totals.lines[i]!.some((n) => n < 5490)
                      ? ' · Pack Reyes'
                      : ''}
                  </small>
                )}
              </span>
              <b>{euros(totals.lines[i]!.reduce((a, b) => a + b, 0))}</b>
            </div>
          ))}
          <div className="wa-cost">
            <span>
              {delivery === 'pickup' ? 'Recogida' : delivery === 'mrw' ? 'MRW' : 'Correos'}
            </span>
            <b>{totals.shipping ? euros(totals.shipping) : 'Gratis'}</b>
          </div>
          <div className="wa-cost wa-total">
            Total <b>{euros(totals.total)}</b>
          </div>
          <p>
            {paid ? 'Pago recibido' : 'Pendiente de pago'}
            {missing > 0 ? ' · Fotos pendientes (' + missing + ')' : ''}
          </p>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} type="submit">
            <Check size={18} />
            {busy ? 'Guardando…' : 'Crear pedido'}
          </button>
          <small>Se guardará en el taller sin cobrar ni enviar mensajes.</small>
        </aside>
      </form>
    </div>
  );
}
