import { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  Truck,
  Plus,
  Minus,
  ZoomIn,
  X,
  Upload,
  MessageCircle,
  Pencil,
  ShoppingBag,
  Palette,
  ChevronDown,
} from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import MiniCompare from './MiniCompare';
import { MiniSelector, MiniViews } from './Miniyo';
import { editionFor, miniPhotos, miniExtras, views } from '../../lib/miniyo';
import { getUnitPrice } from '../../lib/configurator';
import { displayPrice as money, getFeaturedProduct, askWorkshop } from '../../lib/featuredProducts';
import type {
  ConfigurableProduct,
  ConfiguratorSelections,
  ConfiguratorPricing,
  DesignMode,
} from '../../types/configurator';
import type { getSizePricing } from './sizePricing';
import { commissions, figurePhoto, commissionLink } from '../../lib/figureGallery';
import { offeredPrint } from '../../lib/workshopCatalog';
import './studio.css';
import studioImages from './studioImages.json';

function quickPhoto(src: string) {
  const stamp = src.match(/(\d{13})_/u)?.[1];
  return (stamp && (studioImages as Record<string, string>)[stamp]) || src;
}

interface Props {
  product: ConfigurableProduct;
  selections: ConfiguratorSelections;
  pricing: ConfiguratorPricing;
  sizes: ReturnType<typeof getSizePricing> | null;
  sizeQuantities: Record<string, number>;
  step: number;
  added: boolean;
  busy: boolean;
  onOption: (id: string, value: string) => void;
  onSize: (id: string, n: number) => void;
  surcharge: (id: string) => number;
  onQuantity: (n: number) => void;
  onMode: (m: DesignMode) => void;
  onPlacement: (id: string) => void;
  onNotes: (s: string) => void;
  onFile: (file?: File) => void;
  onStep: (n: number) => void;
  onAdd: () => void;
}

function Photo({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return url ? <img src={url} alt="Archivo seleccionado" /> : null;
}

function SizeInput({
  label,
  qty,
  change,
}: {
  label: string;
  qty: number;
  change: (n: number) => void;
}) {
  const [empty, setEmpty] = useState(false);
  return (
    <input
      type="number"
      aria-label={'Cantidad talla ' + label}
      inputMode="numeric"
      min={0}
      max={999}
      value={empty ? '' : qty}
      onChange={(e) => {
        setEmpty(!e.target.value);
        if (e.target.value) change(e.target.valueAsNumber);
      }}
      onBlur={() => setEmpty(false)}
    />
  );
}

export default function Studio(p: Props) {
  const { product, selections: s, step, onOption, pricing, sizeQuantities, busy } = p;
  const cfg = product.configurator;
  const featured = getFeaturedProduct(product.slug)!;
  const shirt = featured.variablePrice;
  const o = s.options;
  const options = (id: string) => cfg.attributes?.find((a) => a.id === id)?.options ?? [];
  const pick = (id: string) => options(id).find((opt) => opt.id === o[id]);
  const colorId = shirt ? 'color' : 'color_caja';
  const color = pick(colorId);
  const [slide, show] = useState(0);
  const [error, warn] = useState('');
  const [fileError, fileWarn] = useState('');
  const zoom = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [editing, edit] = useState(false);
  const { onStep } = p;
  useEffect(() => {
    // Los archivos locales no se guardan en el borrador.
    if (step === 3 && s.designMode === 'ready' && !s.designFile) {
      onStep(2);
      fileWarn('Vuelve a seleccionar tu archivo para completar el pedido.');
    }
  }, [step, s.designMode, s.designFile, onStep]);
  const pictures = [...product.images];
  if (!shirt) pictures.splice(0, 0, ...miniPhotos, ...commissions.map((item) => item.src));
  if (shirt && color?.previewImage) pictures.unshift(color.previewImage);
  const image = quickPhoto(pictures[slide] ?? featured.image);
  const fields = shirt
    ? ['Prenda', 'Estampado', 'Diseño', 'Resumen']
    : ['Figura', 'Caja', 'Foto', 'Resumen'];
  const heading = shirt
    ? ['Tu camiseta', 'Elige el estampado', 'Tu diseño', 'Revisa tu camiseta']
    : ['Elige tu MINIYO', 'Personaliza la caja', 'Tu foto de referencia', 'Revisa tu figura'];
  const instructions = shirt
    ? [
        'Elige el color y las tallas. En el siguiente paso verás el precio con tu estampado.',
        'Elige la técnica y dónde irá tu diseño.',
        'Puedes adjuntar el archivo ahora o enviarlo después.',
        'Comprueba las tallas, el estampado y el precio antes de añadirla.',
      ]
    : [
        'Elige tu tamaño y personaliza la caja. En el paso 3 podrás subir tu foto para que preparemos tu MINIYO en el taller.',
        'Elige un color y escribe el nombre tal como quieres que aparezca.',
        'Elige una foto con buena luz donde se vean la cara y la ropa. En el taller prepararemos tu diseño con ayuda de IA y lo revisaremos antes de fabricar la figura.',
        'Comprueba el tamaño y los textos de la caja antes de añadirla.',
      ];
  const count = shirt ? Object.values(sizeQuantities).reduce((sum, n) => sum + n, 0) : s.quantity;
  const selectedSize = editionFor(o.tamano).id;
  // La matriz de la figura depende del tamaño. Completar solo la consulta de precio,
  // sin guardar elecciones de caja hasta que el cliente las indique.
  const figureSizes = options('tamano').map((opt) => {
    const rate = getUnitPrice(
      cfg,
      {
        ...o,
        tamano: opt.id,
        color_caja: o.color_caja || options('color_caja')[0]?.id || '',
        nombre_caja: o.nombre_caja || 'Ejemplo',
      },
      s.quantity
    );
    return {
      id: opt.id,
      label: opt.label.split('—')[0]?.trim(),
      amount: rate.ok ? rate.unitPrice : 0,
    };
  });
  const figure = figureSizes.find((opt) => opt.id === selectedSize);
  const technique = pick('print_type');
  const needsColors = cfg.attributes
    ?.find((a) => a.id === 'print_colors')
    ?.visibleWhen?.print_type?.includes(o.print_type ?? '');
  const zones = cfg.placement?.options ?? [];
  const zone = zones.find((z) => z.id === s.placement);
  const words = o.mensaje_caja?.trim().match(/\S+/g)?.length ?? 0;
  const canPrint = !!(technique && zone && (!needsColors || o.print_colors) && p.sizes?.valid);
  const extras = miniExtras.filter((x) => o[x.id] === 'si');
  const total = shirt
    ? canPrint
      ? pricing.total
      : 0
    : step < 2
      ? ((figure?.amount ?? 0) + extras.reduce((sum, x) => sum + x.price, 0)) * count
      : pricing.total;
  const labels = shirt
    ? ['Elegir estampado', 'Elegir diseño', 'Revisar pedido', 'Añadir al carrito']
    : ['Personalizar caja', 'Elegir foto', 'Revisar pedido', 'Añadir al carrito'];
  const selected = options('size').filter((a) => sizeQuantities[a.id]);
  const checks = [
    shirt
      ? !color
        ? 'Selecciona el color de la camiseta.'
        : count < cfg.quantity.min
          ? 'Añade al menos una camiseta en tu talla.'
          : ''
      : !figure?.amount
        ? 'Elige un tamaño disponible.'
        : '',
    shirt
      ? !technique
        ? 'Elige una técnica de estampado.'
        : needsColors && !o.print_colors
          ? 'Elige cuántos colores lleva tu diseño.'
          : !zone
            ? 'Selecciona una zona para el estampado.'
            : !canPrint
              ? 'Revisa las tallas elegidas.'
              : ''
      : !color
        ? 'Elige un color para la caja.'
        : !o.nombre_caja?.trim()
          ? 'Escribe el nombre para la caja.'
          : words > 6
            ? 'Acorta el mensaje a seis palabras.'
            : '',
    !shirt && o.tarjeta === 'si' && !o.detalles?.trim()
      ? 'Escribe la dedicatoria de la tarjeta.'
      : !s.designMode
        ? 'Elige cómo enviar tu ' + (shirt ? 'diseño.' : 'foto.')
        : s.designMode === 'ready' && !s.designFile
          ? 'Selecciona el archivo que quieres adjuntar.'
          : s.designMode === 'need-design' && !s.designNotes?.trim()
            ? 'Cuéntanos qué diseño necesitas.'
            : '',
  ];
  const go = (n: number) => {
    warn('');
    fileWarn('');
    show(!shirt && n === 1 ? 2 : 0);
    p.onStep(n);
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  };
  const submit = () => {
    if (busy) return;
    const invalid = checks.findIndex((v, i) => i <= step && !!v);
    if (invalid >= 0) {
      if (invalid !== step) go(invalid);
      warn(checks[invalid]!);
      return;
    }
    if (!shirt && !o.tamano) onOption('tamano', selectedSize);
    if (step === 3) {
      if (total > 0) p.onAdd();
      else warn('No se pudo calcular el precio. Revisa las opciones.');
      return;
    }
    if (editing && checks.every((v) => !v)) {
      edit(false);
      go(3);
    } else go(step + 1);
  };
  const updateSize = (id: string, n: number) =>
    p.onSize(id, Number.isFinite(n) ? Math.min(999, Math.max(0, Math.floor(n))) : 0);
  const swatches = (
    <fieldset>
      <legend>
        Color {shirt ? 'de la camiseta' : 'de la caja'} <span>{color?.label}</span>
      </legend>
      <div className="st-swatches">
        {options(colorId).map((c) => (
          <button
            type="button"
            key={c.id}
            title={c.label}
            aria-label={c.label}
            aria-pressed={o[colorId] === c.id}
            onClick={() => {
              onOption(colorId, c.id);
              show(0);
            }}
          >
            <span style={{ backgroundColor: c.value }}>
              {o[colorId] === c.id && <Check size={18} />}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
  const box = (
    <div className="st-sample" style={{ borderColor: color?.value ?? '#ddc6fc' }}>
      <b>{o.nombre_caja || 'Tu nombre'}</b>
      <span>{o.mensaje_caja}</span>
    </div>
  );
  const file = s.designFile;
  const modeName =
    s.designMode === 'send-later'
      ? shirt
        ? 'Lo enviaré después'
        : 'La enviaré después'
      : s.designMode === 'need-design'
        ? 'Servicio de diseño'
        : file?.name;
  const wa =
    commissionLink(image) ||
    askWorkshop(
      '¡Hola! Tengo una duda sobre ' +
        (shirt ? 'la camiseta estampada' : 'la figura de resina') +
        '.'
    );
  if (p.added)
    return (
      <section className="st st-done">
        <Check size={32} />
        <h1>¡Ya está en tu carrito!</h1>
        <p>
          {count} × {featured.name} · {money(total)}
        </p>
        <a className="st-main" href="/checkout">
          Revisar pedido y pagar <ArrowRight />
        </a>
        <a href="/cart">Ver mi carrito</a>
        <a href={location.pathname + location.search}>
          Personalizar otra {shirt ? 'camiseta' : 'figura'}
        </a>
        <a href="/productos">Seguir comprando</a>
      </section>
    );
  return (
    <section className={'st' + (shirt ? ' st-tee' : '') + (step ? ' st-inner' : '')}>
      <div className="st-wrap">
        <div className="st-top">
          <a href="/productos">
            <ArrowLeft size={16} />
            Catálogo
          </a>
          <span>/</span>
          {featured.shortName}
        </div>
        <div className="st-layout">
          <aside>
            {!shirt && <MiniViews slide={slide} show={show} />}
            <button
              type="button"
              className={'st-hero' + (image === featured.image ? ' st-cover' : '')}
              aria-label="Ampliar imagen"
              onClick={() => zoom.current?.showModal()}
            >
              <img
                key={image}
                src={image}
                alt={
                  image === featured.image
                    ? featured.alt
                    : !shirt && views[slide]
                      ? 'Comparativa MINIYO · ' + views[slide]
                      : (figurePhoto(image)?.alt ?? product.name)
                }
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  if (!e.currentTarget.src.endsWith(featured.image))
                    e.currentTarget.src = featured.image;
                }}
              />
              <span>
                <ZoomIn size={20} />
              </span>
            </button>
            <dialog ref={zoom} aria-label="Imagen ampliada">
              <button
                type="button"
                aria-label="Cerrar imagen"
                onClick={() => zoom.current?.close()}
              >
                <X />
              </button>
              <img src={image} alt={product.name} />
            </dialog>
            {figurePhoto(image) && (
              <p className="st-tip">
                Encargo especial · Foto retocada con IA. Consulta el precio de los extras con el
                taller.
              </p>
            )}
            <div className="st-album">
              {pictures.map((src, i) => (
                <button
                  type="button"
                  key={src + i}
                  aria-label={'Imagen ' + (i + 1)}
                  aria-pressed={slide === i}
                  onClick={() => show(i)}
                >
                  <img alt="" src={figurePhoto(src)?.thumb ?? quickPhoto(src)} />
                </button>
              ))}
              <a href={wa} target="_blank" rel="noreferrer">
                <FaWhatsapp size={19} />
                Consultar al taller
              </a>
            </div>
          </aside>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            onChange={() => warn('')}
            onClickCapture={() => warn('')}
          >
            <nav aria-label="Pasos de personalización">
              {fields.map((name, i) => (
                <button
                  key={name}
                  disabled={i >= step || busy}
                  type="button"
                  aria-current={i === step ? 'step' : undefined}
                  onClick={() => {
                    edit(false);
                    go(i);
                  }}
                >
                  {i < step ? <Check size={15} /> : i + 1 + '.'} {name}
                </button>
              ))}
            </nav>
            {!shirt && (
              <MiniCompare
                visible={step === 0}
                value={selectedSize}
                file={file}
                choose={(id) => onOption('tamano', id)}
                attach={(photo) => {
                  p.onMode('ready');
                  p.onFile(photo);
                }}
              />
            )}
            <div key={step} className="st-body">
              <h1 tabIndex={-1} ref={title}>
                {heading[step]}
              </h1>
              <p className="st-desc">{instructions[step]}</p>
              {!shirt && step === 0 && (
                <>
                  <strong>Elige el tamaño</strong>
                  <MiniSelector value={selectedSize} choose={(id) => onOption('tamano', id)} />
                  <div className="st-qty">
                    <b>Cantidad</b>
                    <div>
                      <button
                        type="button"
                        aria-label="Quitar una figura"
                        disabled={count <= cfg.quantity.min}
                        onClick={() => p.onQuantity(count - 1)}
                      >
                        <Minus size={17} />
                      </button>
                      {count}
                      <button
                        type="button"
                        aria-label="Añadir una figura"
                        disabled={count >= 999}
                        onClick={() => p.onQuantity(count + 1)}
                      >
                        <Plus size={17} />
                      </button>
                    </div>
                  </div>
                </>
              )}
              {shirt && step === 0 && (
                <>
                  {swatches}
                  <fieldset>
                    <legend>
                      Unidades por talla{' '}
                      <span>{count ? count + ' en total' : 'Combina varias tallas'}</span>
                    </legend>
                    {s.quantity > 1 && s.quantity !== count && (
                      <p className="st-tip" role="status">
                        Elegiste {s.quantity} camisetas en la ficha. El pedido se calcula con las
                        unidades que repartas por talla.
                      </p>
                    )}
                    <div className="st-sizes">
                      {options('size').map(({ id, label }) => {
                        const n = sizeQuantities[id] ?? 0;
                        return (
                          <div key={id} data-active={n > 0}>
                            <button
                              type="button"
                              aria-pressed={n > 0}
                              aria-label={'Añadir talla ' + label}
                              onClick={() => updateSize(id, n + 1)}
                            >
                              {label} {n > 0 && <Check size={14} />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {selected.map(({ id, label }) => {
                      const qty = sizeQuantities[id] ?? 0;
                      return (
                        <div className="st-qty st-line" key={id}>
                          <b>Talla {label}</b>
                          <div>
                            <button
                              type="button"
                              aria-label={'Restar talla ' + label}
                              onClick={() => updateSize(id, qty - 1)}
                            >
                              <Minus size={16} />
                            </button>
                            <SizeInput label={label} qty={qty} change={(n) => updateSize(id, n)} />
                            <button
                              type="button"
                              aria-label={'Sumar talla ' + label}
                              onClick={() => updateSize(id, qty + 1)}
                            >
                              <Plus size={16} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </fieldset>
                </>
              )}
              {!shirt && step === 1 && (
                <>
                  {swatches}
                  <label>
                    {selectedSize === 'esencial' || o.paisaje === 'si'
                      ? 'Nombre de la caja'
                      : 'Nombre de la caja y la base'}
                    <input
                      placeholder="Ej. Alicia"
                      value={o.nombre_caja ?? ''}
                      onChange={(e) => onOption('nombre_caja', e.target.value)}
                    />
                  </label>
                  <label>
                    Mensaje opcional <span>{words}/6 palabras</span>
                    <input
                      aria-invalid={words > 6}
                      placeholder="Ej. Para mi compañera de aventuras"
                      value={o.mensaje_caja ?? ''}
                      onChange={(e) => onOption('mensaje_caja', e.target.value)}
                    />
                  </label>
                  {box}
                  <div className="my-extras">
                    <strong>Extras opcionales por figura</strong>
                    {miniExtras.map((x) => (
                      <button
                        type="button"
                        key={x.id}
                        aria-pressed={o[x.id] === 'si'}
                        onClick={() => onOption(x.id, o[x.id] === 'si' ? '' : 'si')}
                      >
                        {x.label}
                        <b>+{money(x.price)}</b>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {shirt && step === 1 && (
                <>
                  <fieldset>
                    <legend>Técnica</legend>
                    <div className="st-choices">
                      {options('print_type')
                        .filter(offeredPrint)
                        .map((t) => (
                          <button
                            type="button"
                            key={t.id}
                            aria-pressed={t.id === o.print_type}
                            onClick={() => {
                              if (t.id !== o.print_type) onOption('print_type', t.id);
                            }}
                          >
                            {t.label}
                          </button>
                        ))}
                    </div>
                    <p className="st-tip">
                      {technique
                        ? (
                            {
                              dtf: 'Para fotos e ilustraciones a todo color.',
                              vinilo: 'Para nombres y formas de colores planos.',
                            } as Record<string, string>
                          )[technique.id]
                        : 'DTF para fotos a todo color y vinilo para nombres o formas simples.'}
                    </p>
                  </fieldset>
                  {needsColors && (
                    <fieldset>
                      <legend>Colores del diseño</legend>
                      <div className="st-choices">
                        {options('print_colors').map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            aria-pressed={o.print_colors === c.id}
                            onClick={() => onOption('print_colors', c.id)}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {technique && (!needsColors || o.print_colors) && (
                    <fieldset>
                      <legend>
                        Zona de estampado <span>Extra por camiseta</span>
                      </legend>
                      <div className="st-rows">
                        {zones.map((z) => (
                          <button
                            type="button"
                            key={z.id}
                            aria-pressed={z.id === s.placement}
                            onClick={() => p.onPlacement(z.id)}
                          >
                            {z.label}
                            <b>+{money(p.surcharge(z.id))}</b>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </>
              )}
              {step === 2 && (
                <>
                  <div className="st-rows">
                    {(
                      [
                        ['ready', shirt ? 'Subir mi diseño' : 'Subir mi foto', Upload],
                        [
                          'send-later',
                          shirt ? 'Lo envío después' : 'La envío después',
                          MessageCircle,
                        ],
                        [
                          'need-design',
                          'Necesito diseño · +' + money(cfg.design.designServicePrice),
                          Palette,
                        ],
                      ] as const
                    ).map(([id, label, Icon]) =>
                      id === 'need-design' && !cfg.design.designServicePrice ? null : (
                        <button
                          type="button"
                          key={id}
                          aria-pressed={s.designMode === id}
                          onClick={() => {
                            p.onMode(id);
                            fileWarn('');
                          }}
                        >
                          <Icon size={19} />
                          {label}
                          {s.designMode === id && <Check size={18} />}
                        </button>
                      )
                    )}
                  </div>
                  {s.designMode === 'ready' && (
                    <label className="st-file">
                      {file?.type.startsWith('image/') && <Photo file={file} />}
                      {file ? file.name : 'Seleccionar archivo'}
                      <small>{cfg.design.formats.join(', ')} · Hasta 50 MB</small>
                      <input
                        aria-label="Seleccionar archivo"
                        type="file"
                        accept={cfg.design.formats
                          .map((f) => (f === 'JPG' ? '.jpg,.jpeg' : '.' + f.toLowerCase()))
                          .join(',')}
                        onChange={(e) => {
                          const f = e.currentTarget.files?.[0];
                          if (!f) return;
                          const ext = f.name
                            .split('.')
                            .pop()
                            ?.toUpperCase()
                            .replace(/^JPEG$/, 'JPG');
                          if (
                            !ext ||
                            !cfg.design.formats.includes(ext) ||
                            f.size > 50 * 1024 * 1024 ||
                            !f.size
                          ) {
                            fileWarn('Comprueba el formato y el tamaño del archivo.');
                            p.onFile(undefined);
                            e.target.value = '';
                            return;
                          }
                          fileWarn('');
                          p.onFile(f);
                        }}
                      />
                    </label>
                  )}
                  {fileError && <p role="alert">{fileError}</p>}
                  {s.designMode === 'send-later' && (
                    <p className="st-tip">
                      Después del pedido, envíanos el archivo por WhatsApp o correo con tu número de
                      pedido.
                    </p>
                  )}
                  {s.designMode === 'need-design' && (
                    <label>
                      Describe tu idea
                      <textarea
                        value={s.designNotes ?? ''}
                        onChange={(e) => p.onNotes(e.target.value)}
                        placeholder="Texto, estilo, colores…"
                      />
                    </label>
                  )}
                  {!shirt && (
                    <label>
                      {o.tarjeta === 'si' ? (
                        'Dedicatoria de la tarjeta y detalles de la figura'
                      ) : (
                        <>
                          Detalles que quieres destacar <span>Opcional</span>
                        </>
                      )}
                      <textarea
                        rows={2}
                        placeholder={
                          o.tarjeta === 'si'
                            ? 'Escribe aquí la dedicatoria de la tarjeta y los detalles de la figura'
                            : 'Ej. Sus gafas redondas y su cámara de fotos'
                        }
                        value={o.detalles ?? ''}
                        onChange={(e) => onOption('detalles', e.target.value)}
                      />
                    </label>
                  )}
                </>
              )}
              {step === 3 && (
                <>
                  {!shirt && box}
                  <div className="st-review">
                    {[
                      shirt
                        ? [
                            color?.label,
                            ...selected.map(
                              (a) =>
                                a.label +
                                ' × ' +
                                sizeQuantities[a.id] +
                                ' · ' +
                                money((p.sizes?.unitPrices[a.id] ?? 0) * sizeQuantities[a.id]!)
                            ),
                          ]
                        : [
                            count +
                              ' × ' +
                              figure?.label +
                              ' · ' +
                              money(figure?.amount ?? 0) +
                              ' / ud.',
                          ],
                      shirt
                        ? [technique?.label, pick('print_colors')?.label, zone?.label]
                        : [
                            color?.label,
                            o.nombre_caja,
                            o.mensaje_caja,
                            ...extras.map((x) => x.label + ' +' + money(x.price) + ' / ud.'),
                          ],
                      [
                        modeName,
                        s.designNotes,
                        o.detalles,
                        pricing.designPrice ? '+' + money(pricing.designPrice) : null,
                      ],
                    ].map((values, i) => (
                      <div key={i}>
                        <div>
                          <b>{fields[i]}</b>
                          <p>{values.filter(Boolean).join(' · ')}</p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={'Editar ' + fields[i]}
                          onClick={() => {
                            edit(true);
                            go(i);
                          }}
                        >
                          <Pencil size={15} />
                          Editar
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="st-tip">
                    El envío se calcula en el siguiente paso con tu código postal.
                  </p>
                </>
              )}
            </div>
            <div className="st-actions">
              {error && <p role="alert">{error}</p>}
              <div>
                {step > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    className="st-back"
                    aria-label="Anterior"
                    onClick={() => {
                      edit(false);
                      go(step - 1);
                    }}
                  >
                    <ArrowLeft size={20} />
                  </button>
                )}
                <button type="submit" className="st-main" disabled={busy}>
                  {busy ? 'Añadiendo…' : editing && step < 3 ? 'Volver al resumen' : labels[step]}
                  {total > 0 && <span aria-live="polite">{money(total)}</span>}
                  {step === 3 ? <ShoppingBag size={19} /> : <ArrowRight size={20} />}
                </button>
              </div>
            </div>
            <div className="st-facts">
              <span>
                <Clock3 size={16} />
                {featured.lead}
              </span>
              <span>
                <Truck size={17} />
                Envíos a toda Canarias
              </span>
            </div>
            {step === 0 && (
              <div className="st-info">
                <details>
                  <summary>
                    {shirt ? '¿Cómo se calcula el precio?' : '¿Qué incluye la figura?'}
                    <ChevronDown size={18} />
                  </summary>
                  <p>
                    {shirt
                      ? 'El precio depende de las tallas, la cantidad y el estampado. El descuento por volumen se calcula sumando las tallas del mismo diseño. Verás el total al elegir la zona.'
                      : 'Una figura de resina basada en tu foto y una caja con el color y el nombre que elijas. También puedes añadir un mensaje de hasta seis palabras.'}
                  </p>
                </details>
                <details>
                  <summary>
                    {shirt ? '¿Y si aún no tengo el diseño?' : '¿Qué foto necesito?'}
                    <ChevronDown size={18} />
                  </summary>
                  <p>
                    {shirt
                      ? 'Puedes enviarlo después de hacer el pedido o contratar el servicio de diseño al personalizar la camiseta.'
                      : 'Una foto clara, de frente y con buena luz. Puedes subirla durante la compra o enviarla más tarde. Las imágenes de la galería son orientativas.'}
                  </p>
                </details>
              </div>
            )}
            <a className="st-wa" href={wa} target="_blank" rel="noreferrer">
              <FaWhatsapp size={19} />
              Consultar al taller
            </a>
          </form>
        </div>
      </div>
    </section>
  );
}
