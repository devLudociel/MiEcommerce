import { miniPrices, styles } from '../miniPack';
import { getUnitPrice, normalizeConfigurator } from '../configurator';
import type { OrderItemInput } from './pricing';

type Config = ReturnType<typeof normalizeConfigurator>;
type Group = { signature: string; quantity: number; first: number };

export function priceWorkshopItems(
  items: OrderItemInput[],
  configs: Map<string, Config>,
  now = Date.now()
) {
  const packs = new Map<string, { style: string; version: string; indices: number[] }>();
  const amounts = new Map<number, number>();
  items.forEach((item, index) => {
    const cfg = configs.get(item.productId.trim());
    const c = item.customization;
    if (!cfg?.attributes?.some((a) => a.id === 'tamano') || !c?.groupId) return;
    const style = String(c.option_estilo),
      version = String(c.option_tamano);
    if (typeof c.groupId !== 'string' || !styles.some((s) => s.id === style) || item.quantity !== 1)
      throw Error('Figura no válida');
    const key = JSON.stringify([item.productId.trim(), c.groupId]);
    const pack = packs.get(key) ?? { style, version, indices: [] as number[] };
    if (pack.style !== style || pack.version !== version)
      throw Error('El pack debe tener un solo estilo y tamaño');
    pack.indices.push(index);
    packs.set(key, pack);
  });
  for (const { version, indices } of packs.values()) {
    const prices = miniPrices(version, indices.length, now);
    indices.forEach((index, i) => amounts.set(index, prices[i]!));
  }
  const groups = new Map<string, Group>();
  const lines = items.map((item, index) => {
    const cfg = configs.get(item.productId.trim());
    if (!cfg) return null;
    const c = item.customization;
    if (!c || !Number.isSafeInteger(item.quantity) || item.quantity < 1)
      throw Error('Personalización incompleta');
    const opts: Record<string, string> = {};
    for (const a of cfg.attributes ?? []) {
      const value = String(c['option_' + a.id] ?? '');
      if (!value) continue;
      if (a.type !== 'freetext' && !a.options.some((o) => o.id === value))
        throw Error('Opción no disponible');
      opts[a.id] = value;
    }
    const textile = cfg.attributes?.some((a) => a.id === 'size');
    if (textile ? !opts.size || !opts.print_type || !opts.color : !opts.tamano)
      throw Error('Faltan opciones del producto');
    let surcharge = 0;
    if (!textile) {
      for (const attr of cfg.attributes ?? []) {
        const selected = attr.options.find((opt) => opt.id === opts[attr.id]);
        surcharge += selected?.surcharge ?? 0;
      }
    }
    if (textile) {
      const placement = cfg.placement?.options.find((p) => p.id === c.placement);
      if (!placement) throw Error('Falta seleccionar la posición');
      if (opts.print_type === 'bordado') {
        if (!placement.embroideryAllowed) throw Error('Esta zona no permite bordado');
        surcharge = Number(placement.embroideryFixedSurcharge ?? 0);
      } else if (opts.print_type === 'vinilo') {
        const count = Number(opts.print_colors);
        if (!Number.isSafeInteger(count) || count <= 0) throw Error('Número de colores incorrecto');
        surcharge = count * (placement.vinylPerColorSurcharge ?? 0);
      } else surcharge = Number(placement.surcharge ?? 0);
    }
    const groupId =
      textile && typeof c.groupId === 'string' && c.groupId
        ? item.productId + ':' + c.groupId
        : 'line:' + index;
    const signature = JSON.stringify([
      { ...opts, size: undefined },
      c.placement,
      c.designMode,
      c.designNotes,
      c.uploadedImage,
    ]);
    const group = groups.get(groupId) ?? { signature, quantity: 0, first: index };
    if (group.signature !== signature) throw Error('Las tallas no corresponden al mismo diseño');
    group.quantity += item.quantity;
    groups.set(groupId, group);
    return {
      cfg,
      opts,
      group,
      surcharge,
      design: c.designMode === 'need-design' ? Number(cfg.design.designServicePrice) : 0,
    };
  });
  return lines.map((line, i) => {
    if (!line) return null;
    const { cfg, opts, group, surcharge, design } = line;
    const rate = getUnitPrice(cfg, opts, group.quantity);
    if (!rate.ok || !Number.isFinite(rate.unitPrice) || rate.unitPrice <= 0)
      throw Error('Tarifa no disponible para esta combinación');
    if (!Number.isFinite(surcharge) || surcharge < 0 || !Number.isFinite(design) || design < 0)
      throw Error('Suplemento no disponible');
    const extra = group.first === i ? design : 0;
    const quantity = items[i]!.quantity;
    const total =
      Math.round((((amounts.get(i) ?? rate.unitPrice) + surcharge) * quantity + extra) * 100) / 100;
    return { unitPrice: total / quantity, lineTotal: total };
  });
}
