import { material, suggested, type Sheet } from './pieces';
import { profile, type Item } from './costProfile';
import type { Template } from './costTemplates';
import { readDay } from './board';
import { parse } from './profit';

export const fields = {
  material: 'Material o resina (€)',
  supplies: 'Pintura y consumibles (€)',
  packaging: 'Embalaje (€)',
  hours: 'Horas manuales',
  rate: 'Valor de tu hora (€)',
  shipping: 'Transporte real (€)',
  fee: 'Comisión de cobro (€)',
  other: 'Electricidad y otros (€)',
};
export type Costs = Record<keyof typeof fields, string>;
export const keys = Object.keys(fields) as (keyof Costs)[];
export function valid(v: string) {
  return v === '' || (/^\d{1,5}([.,]\d{1,4})?$/.test(v) && parse(v) <= 10000);
}
const cents = (n: number) => Math.round(n * 100 + 1e-8);
export function breakdown(c: Costs) {
  if (keys.some((k) => !c[k] || !valid(c[k]))) return null;
  const labor = cents(parse(c.hours) * parse(c.rate));
  const expenses = keys.reduce(
    (sum, k) => (k === 'hours' || k === 'rate' ? sum : sum + cents(parse(c[k]))),
    0
  );
  return { labor, expenses, total: labor + expenses };
}

type Sale = {
  paymentStatus?: string;
  status?: string;
  totalCents?: number;
  total?: number;
  shipping?: number;
  createdAt?: unknown;
  source?: string;
  deliveryMode?: string;
  shippingInfo?: { shippingMethodName?: string };
  items?: ({ name?: string } & Item)[];
};
export function paidAmount(o: Pick<Sale, 'paymentStatus' | 'totalCents' | 'status' | 'total'>) {
  const amount = o.totalCents ?? cents(Number(o.total));
  if (
    o.paymentStatus !== 'paid' ||
    /cancel|refund|reembols|anulad/i.test(o.status || '') ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  )
    return null;
  return amount;
}
export function saleRow(id: string, o: Sale, saved?: { costs?: Costs; version?: number }) {
  const amount = paidAmount(o);
  if (amount === null) return null;
  const method = o.shippingInfo?.shippingMethodName || '';
  const shipping =
    o.deliveryMode === 'pickup' || /recogida/i.test(method)
      ? '0'
      : /mrw/i.test(method)
        ? '14'
        : /correos/i.test(method)
          ? '8,80'
          : '';
  const items = (o.items || []).map((i) => ({
    name: i.name || 'Otros',
    qty: Number(i.quantity) || 1,
  }));
  const sheet = suggested(o.items || []);
  return {
    id,
    amount,
    day: readDay(o.createdAt),
    channel: o.source === 'whatsapp' ? 'WhatsApp' : 'Web',
    method,
    sheet: saved?.costs ? null : (sheet as Sheet | null),
    profile: profile(o.items || []),
    template: { version: 0, recipe: null } as Template,
    charged: cents(o.shipping || 0),
    items,
    version: saved?.version || 0,
    costs: saved?.costs ?? {
      material: material(sheet),
      supplies: '',
      packaging: '',
      hours: '',
      rate: '10',
      shipping,
      fee: '',
      other: '',
    },
  };
}
export type Row = NonNullable<ReturnType<typeof saleRow>>;
export function stats(rows: Row[]) {
  let sales = 0,
    covered = 0,
    profit = 0,
    complete = 0,
    units = 0;
  const products = new Map<string, number>();
  for (const r of rows) {
    sales += r.amount;
    for (const i of r.items) {
      units += i.qty;
      products.set(i.name, (products.get(i.name) || 0) + i.qty);
    }
    const b = breakdown(r.costs);
    if (b) {
      covered += r.amount;
      profit += r.amount - b.total;
      complete++;
    }
  }
  return {
    sales,
    covered,
    profit,
    complete,
    units,
    average: rows.length ? Math.round(sales / rows.length) : 0,
    margin: covered ? profit / covered : null,
    products: [...products].sort((a, b) => b[1] - a[1]),
  };
}
