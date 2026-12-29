import { z } from 'zod';
import { editionFor, miniSlug, miniExtras } from '../miniyo';
import { miniPrices, styles } from '../miniPack';
import { workshopCategories } from '../workshopCatalog';

const names = [
  'MINIYO',
  'Camiseta',
  'Sudadera raglán',
  'Sudadera con capucha',
  'Talega',
  'Gorra',
  'Taza personalizada',
  'Taza mágica',
];
export const products = workshopCategories
  .flatMap((c) => c.products)
  .map((slug, i) => ({ slug, name: names[i] || slug }));
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^<>]*$/);
export const photoName = z.string().regex(/^[a-f0-9-]{36}\.(jpeg|png|webp)$/);
export const photoPath = (uid: string, file: string) =>
  'personalizaciones/' + uid + '/' + miniSlug + '/' + file;
export const pieceSchema = z
  .object({
    name: text(65),
    message: text(150),
    notes: text(600),
    file: z.union([photoName, z.literal('')]),
    extras: z
      .array(z.string().refine((id) => miniExtras.some((x) => x.id === id)))
      .max(miniExtras.length),
  })
  .strict();
const groupSchema = z
  .object({
    slug: z
      .string()
      .max(200)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    style: z.enum(['attitude', 'pop']),
    edition: z.enum(['esencial', 'original', 'premium']),
    quantity: z.number().int().min(1).max(500),
    cents: z.number().int().min(0).max(1000000),
    pieces: z.array(pieceSchema).min(1).max(4),
  })
  .strict()
  .refine(
    (g) =>
      g.slug === miniSlug
        ? g.pieces.length === g.quantity && g.cents === 0
        : g.cents > 0 && g.pieces.length === 1 && !g.pieces[0]?.extras.length,
    'Revisa el importe y las piezas.'
  );
export const orderSchema = z
  .object({
    key: z.string().uuid(),
    firstName: text(70).refine(Boolean),
    lastName: text(90),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d ()-]{7,26}$/)
      .refine((s) => /^\d{7,15}$/.test(s.replace(/\D/g, ''))),
    email: z.union([z.literal(''), z.string().email().max(180)]),
    delivery: z.enum(['pickup', 'correos', 'mrw']),
    address: text(180),
    city: text(100),
    zipCode: text(5),
    date: z.union([z.literal(''), z.string().date()]),
    method: z.enum(['bizum', 'cash', 'transfer']),
    paid: z.boolean(),
    groups: z.array(groupSchema).min(1).max(12),
    totalCents: z.number().int().positive().max(10000000),
  })
  .strict()
  .refine(
    (d) => d.delivery === 'pickup' || (d.address && d.city && /^(35|38)\d{3}$/.test(d.zipCode)),
    'Completa la dirección de Canarias.'
  );
export type Group = z.infer<typeof groupSchema>;
export type Draft = z.infer<typeof orderSchema>;
export const blankPiece = () => ({
  name: '',
  notes: '',
  message: '',
  file: '',
  extras: [] as string[],
});
export function blankGroup(slug = miniSlug): Group {
  return {
    slug,
    style: 'attitude',
    edition: 'original',
    quantity: 1,
    cents: 0,
    pieces: [blankPiece()],
  };
}
export const euros = (n: number) =>
  (n / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
export function quote(groups: Group[], delivery: Draft['delivery'], now = Date.now()) {
  const lines = groups.map((g) => {
    if (g.slug !== miniSlug) return [g.quantity * g.cents];
    return miniPrices(g.edition, g.quantity, now).map(
      (price, i) =>
        Math.round(price * 100) +
        miniExtras.reduce(
          (s, e) => s + (g.pieces[i]?.extras.includes(e.id) ? Math.round(e.price * 100) : 0),
          0
        )
    );
  });
  const subtotal = lines.flat().reduce((s, c) => s + c, 0);
  const shipping = delivery === 'mrw' ? 1400 : delivery === 'correos' && subtotal < 10000 ? 880 : 0;
  return { lines, subtotal, shipping, total: subtotal + shipping };
}
export function makeOrder(
  d: Draft,
  uid: string,
  now = new Date(),
  catalog: { name: string; slug: string; productionRoute?: string }[] = products
) {
  const q = quote(d.groups, d.delivery, now.getTime());
  const pickup = d.delivery === 'pickup';
  const items = d.groups.flatMap((g, index) =>
    g.pieces.map((p, i) => {
      const mini = g.slug === miniSlug,
        edition = editionFor(g.edition),
        style = styles.find((s) => s.id === g.style)!;
      const c: Record<string, string> = {
        designMode: p.file ? 'ready' : mini ? 'send-later' : 'manual',
        option_detalles: p.notes,
        option_detalles_label: p.notes,
      };
      if (p.file) c.uploadedImagePath = photoPath(uid, p.file);
      if (mini) {
        Object.assign(c, {
          groupId: d.key + '-' + index,
          option_estilo: g.style,
          option_estilo_label: style.name,
          option_tamano: g.edition,
          option_tamano_label: edition.name + ' · ' + edition.cm + ' cm',
          option_nombre_caja: p.name,
          option_nombre_caja_label: p.name,
          option_mensaje_caja: p.message,
          option_mensaje_caja_label: p.message,
        });
        for (const e of miniExtras)
          if (p.extras.includes(e.id)) {
            c['option_' + e.id] = 'si';
            c['option_' + e.id + '_label'] = e.label;
          }
      }
      return {
        productId: g.slug,
        productSlug: g.slug,
        ...(catalog.find((a) => a.slug === g.slug)?.productionRoute
          ? { productionRoute: catalog.find((a) => a.slug === g.slug)!.productionRoute }
          : {}),
        name: mini
          ? 'MINIYO ' + edition.name + ' · ' + style.name
          : catalog.find((a) => a.slug === g.slug)!.name,
        quantity: mini ? 1 : g.quantity,
        price: (mini ? q.lines[index]![i]! : g.cents) / 100,
        customization: c,
        productionStage: 'pending',
        productionStatus: 'pending',
      };
    })
  );
  const shippingMethodName = pickup
    ? 'Recogida en taller'
    : d.delivery === 'mrw'
      ? 'MRW'
      : 'Correos';
  return {
    source: 'whatsapp',
    createdBy: uid,
    userId: null,
    customerEmail: d.email,
    customerPhone: d.phone,
    analyticsConsent: false,
    items,
    shippingInfo: {
      firstName: d.firstName,
      lastName: d.lastName,
      fullName: [d.firstName, d.lastName].join(' ').trim(),
      phone: d.phone,
      email: d.email,
      address: pickup ? '' : d.address,
      city: pickup ? '' : d.city,
      zipCode: pickup ? '' : d.zipCode,
      state: pickup ? '' : d.zipCode.startsWith('35') ? 'Las Palmas' : 'Santa Cruz de Tenerife',
      country: 'España',
      shippingMethodName,
      shippingMethodId: d.delivery,
    },
    deliveryMode: pickup ? 'pickup' : 'island',
    ...(d.date ? { promisedDate: d.date } : {}),
    paymentMethod: d.method,
    paymentInfo: { method: d.method },
    paymentStatus: d.paid ? 'paid' : 'pending',
    status: d.paid ? 'processing' : 'pending',
    ...(d.paid ? { paymentConfirmedAt: now, paymentConfirmedBy: uid } : {}),
    subtotal: q.subtotal / 100,
    shipping: q.shipping / 100,
    shippingCost: q.shipping / 100,
    total: q.total / 100,
    totalCents: q.total,
    createdAt: now,
    updatedAt: now,
  };
}
