import { ANALYTICS_READY_EVENT, FB } from '../../lib/analytics';
import { useEffect, useRef, useState } from 'react';
import { getAuth } from 'firebase/auth';
import { ref, uploadBytes } from 'firebase/storage';
import { storage } from '../../lib/firebase';
import { addFigureSet, type CartItem } from '../../store/cartStore';
import { editionFor, miniExtras, miniSlug } from '../../lib/miniyo';
import { miniPrices, styles } from '../../lib/miniPack';
import { displayPrice } from '../../lib/featuredProducts';
import type { ConfigurableProduct } from '../../types/configurator';
import { PackPicker } from './PackPicker';
type Person = {
  name: string;
  color: string;
  message: string;
  notes: string;
  file?: File;
  later: boolean;
  extras: string[];
};
function Preview({ file }: { file: File }) {
  const [url, set] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(file);
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url ? <img src={url} alt="Foto elegida" width="100" /> : null;
}
async function upload(file: File, id: string) {
  const uid = getAuth().currentUser?.uid;
  const path =
    (uid ? 'personalizaciones/' + uid + '/' + miniSlug : 'configurator-uploads/' + id) +
    '/' +
    crypto.randomUUID() +
    '.' +
    file.type.split('/')[1];
  const result = await uploadBytes(ref(storage, path), file);
  return result.metadata.fullPath;
}
export default function MiniOrder({ product }: { product: ConfigurableProduct }) {
  const params = new URLSearchParams(location.search);
  const [styleId, setStyleId] = useState(params.get('estilo') === 'pop' ? 'pop' : 'attitude');
  const [edition, setEdition] = useState<string>(editionFor(params.get('version')).id);
  const [quantity, setQuantity] = useState(
    [2, 3, 4].find((n) => n === Number(params.get('cantidad'))) ?? 1
  );
  const colors = product.configurator.attributes?.find((a) => a.id === 'color_caja')?.options ?? [];
  const [people, set] = useState<Person[]>(() =>
    Array.from({ length: 4 }, () => ({
      name: '',
      color: colors[0]?.id ?? '',
      message: '',
      notes: '',
      later: false,
      extras: [],
    }))
  );
  const [busy, lock] = useState(false),
    [error, warn] = useState('');
  const update = (i: number, patch: Partial<Person>) =>
    set((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const style = styles.find((s) => s.id === styleId)!;
  const selected = editionFor(edition);
  const prices = miniPrices(edition, quantity);
  const rows = people.slice(0, quantity).map((p, i) => {
    const extras = miniExtras.filter((e) => p.extras.includes(e.id));
    return {
      p,
      extras,
      price: Math.round((prices[i]! + extras.reduce((v, e) => v + e.price, 0)) * 100) / 100,
    };
  });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    const track = () => {
      if (started.current) return;
      const name = 'MINIYO ' + style.name + ' · ' + selected.name;
      const items = rows.map(({ price }) => ({ slug: miniSlug, name, price, quantity: 1 }));
      if (!FB.trackFBFigureSet('CustomizeProduct', items)) return;
      started.current = true;
    };
    track();
    window.addEventListener(ANALYTICS_READY_EVENT, track);
    return () => window.removeEventListener(ANALYTICS_READY_EVENT, track);
  }, [rows, selected.name, style.name]);

  const total = rows.reduce((sum, r) => sum + r.price, 0);
  const image =
    '/tienda/mini-' +
    (quantity > 2
      ? '07-Familias'
      : quantity === 2
        ? '06-Parejas'
        : styleId === 'pop'
          ? '03-Pop'
          : '02-Attitude') +
    '.webp';
  async function save() {
    if (busy) return;
    for (const [i, { p }] of rows.entries()) {
      const fail = !p.name.trim()
        ? 'Escribe el nombre.'
        : !p.color
          ? 'Elige el color de la caja.'
          : p.message.trim().split(/\s+/).length > 6
            ? 'El mensaje admite hasta seis palabras.'
            : p.extras.includes('tarjeta') && !p.notes.trim()
              ? 'Escribe la dedicatoria en detalles.'
              : !p.later && !p.file
                ? 'Selecciona una foto o indica que la enviarás después.'
                : !p.later &&
                    p.file &&
                    (!['image/jpeg', 'image/webp', 'image/png'].includes(p.file.type) ||
                      p.file.size > 10 * 1024 * 1024)
                  ? 'Usa una foto JPG, PNG o WebP de hasta 10 MB.'
                  : '';
      if (fail) {
        warn('Figura ' + (i + 1) + ' · ' + fail);
        requestAnimationFrame(() =>
          document.querySelector('.mp-order [role=alert]')?.scrollIntoView({ block: 'center' })
        );
        return;
      }
    }
    warn('');
    lock(true);
    try {
      const groupId = crypto.randomUUID();
      const items = await Promise.all(
        rows.map(async ({ p, price, extras }, i): Promise<CartItem> => {
          const path = !p.later && p.file ? await upload(p.file, product.id) : undefined;
          const c: NonNullable<CartItem['customization']> = {
            configuratorId: product.id,
            groupId,
            option_estilo: style.id,
            option_estilo_label: style.name,
            option_tamano: edition,
            option_tamano_label: 'MINIYO ' + selected.name + ' · ' + selected.cm + ' cm',
            option_nombre_caja: p.name.trim(),
            option_color_caja: p.color,
            option_color_caja_label: colors.find((a) => a.id === p.color)?.label ?? p.color,
            option_mensaje_caja: p.message.trim(),
            option_detalles: p.notes.trim(),
            designMode: path ? 'ready' : 'send-later',
          };
          for (const key of ['nombre_caja', 'mensaje_caja', 'detalles'])
            c['option_' + key + '_label'] = c['option_' + key];
          if (path) {
            c.uploadedImagePath = path;
            c.designFileName = p.file!.name;
          }
          for (const e of extras) {
            c['option_' + e.id] = 'si';
            c['option_' + e.id + '_label'] = e.label;
          }
          return {
            id: product.id,
            slug: miniSlug,
            productSlug: miniSlug,
            name: 'MINIYO ' + style.name + ' · ' + selected.name,
            price,
            quantity: 1,
            variantKey: groupId + '-' + i,
            image,
            customization: c,
          };
        })
      );
      await addFigureSet(items);
      location.assign('/cart');
    } catch {
      warn(
        'No pudimos guardar las figuras. Comprueba la conexión o marca la opción de enviar la foto después.'
      );
      lock(false);
    }
  }
  return (
    <main className="mp-order">
      <aside>
        <a href={'/producto/' + miniSlug}>← Volver a MINIYO</a>
        <img src={image} alt="Ejemplos de figuras MINIYO" />
        <p>Ejemplos orientativos. Modelamos y pintamos cada figura a mano en La Palma.</p>
      </aside>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy}>
          <h1>Tu MINIYO</h1>
          <PackPicker {...{ styleId, setStyleId, edition, setEdition, quantity, setQuantity }} />
          {rows.map(({ p, price }, i) => (
            <section key={i} id={'person-' + i}>
              <h2>
                Figura {i + 1} · {p.name || style.name} <span>{displayPrice(price)}</span>
              </h2>
              <label>
                Nombre en la caja
                {edition !== 'esencial' && !p.extras.includes('paisaje') ? ' y la base' : ''}
                <input
                  required
                  maxLength={40}
                  value={p.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
              </label>
              <label>
                Color de la caja
                <select value={p.color} onChange={(e) => update(i, { color: e.target.value })}>
                  {colors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Mensaje opcional · hasta 6 palabras
                <input
                  maxLength={90}
                  value={p.message}
                  onChange={(e) => update(i, { message: e.target.value })}
                />
              </label>
              <label>
                Foto de la persona {i + 1} · hasta 10 MB
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={p.later}
                  onChange={(e) => update(i, { file: e.target.files?.[0] })}
                />
              </label>
              {p.file && !p.later && <Preview file={p.file} />}
              <label>
                <input
                  type="checkbox"
                  checked={p.later}
                  onChange={(e) => update(i, { later: e.target.checked })}
                />{' '}
                Enviaré esta foto después con el número de pedido
              </label>
              <label>
                Detalles para el taller
                <textarea
                  maxLength={500}
                  placeholder="Ropa, postura, dedicatoria o a quién representar si es una foto de grupo"
                  value={p.notes}
                  onChange={(e) => update(i, { notes: e.target.value })}
                />
              </label>
              <details>
                <summary>Extras opcionales ({p.extras.length})</summary>
                {miniExtras.map((x) => (
                  <label key={x.id}>
                    <input
                      type="checkbox"
                      checked={p.extras.includes(x.id)}
                      onChange={(e) =>
                        update(i, {
                          extras: e.target.checked
                            ? [...p.extras, x.id]
                            : p.extras.filter((id) => id !== x.id),
                        })
                      }
                    />{' '}
                    {x.label} · +{displayPrice(x.price)}
                  </label>
                ))}
              </details>
            </section>
          ))}
          <p>
            {quantity} × {style.name} · {selected.name} de {selected.cm} cm
          </p>
          {error && <p role="alert">{error}</p>}
          <button type="submit">
            {busy ? 'Guardando…' : 'Añadir al carrito · ' + displayPrice(total)}
          </button>
        </fieldset>
      </form>
    </main>
  );
}
