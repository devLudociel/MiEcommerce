export const labels = {
  units: 'Unidades',
  price: 'Venta por unidad',
  material: 'Materiales',
  supplies: 'Consumibles',
  pack: 'Embalaje',
  minutes: 'Trabajo manual',
  rate: 'Valor de tu hora',
  runtime: 'Uso de máquina',
  watts: 'Potencia media',
  energy: 'Tarifa eléctrica',
  other: 'Otros costes del lote',
  fee: 'Comisión de venta',
  margin: 'Margen deseado',
};
export type Field = keyof typeof labels;
export type Inputs = Record<Field, string>;
export const keys = Object.keys(labels) as Field[];
export const blank: Inputs = {
  units: '1',
  price: '',
  material: '',
  supplies: '',
  pack: '',
  minutes: '',
  rate: '',
  runtime: '',
  watts: '',
  energy: '',
  other: '0',
  fee: '0',
  margin: '20',
};
export const figure: Inputs = { ...blank, price: '50', minutes: '420' };
export const parse = (value: string) =>
  /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(',', '.')) : NaN;
const cents = (n: number) => Math.round(n * 100 + 1e-8);
const roundUp = (n: number) => Math.ceil(n - 1e-8) / 100;

export function estimate(raw: Inputs) {
  const v = Object.fromEntries(keys.map((key) => [key, parse(raw[key])])) as Record<Field, number>;
  if (v.runtime === 0) {
    v.watts = 0;
    v.energy = 0;
  }
  const invalid = keys.filter(
    (k) =>
      !Number.isFinite(v[k]) ||
      v[k] < 0 ||
      v[k] > 1000000 ||
      (k === 'units' && (!Number.isInteger(v.units) || v.units < 1 || v.units > 10000)) ||
      (k === 'price' && v.price <= 0) ||
      (['margin', 'fee'].includes(k) && v[k] >= 100)
  );
  if (invalid.length) return { invalid, result: null, reason: '' };
  if (v.margin + v.fee >= 100)
    return {
      invalid: [] as Field[],
      result: null,
      reason: 'El margen y la comisión deben sumar menos del 100 %.',
    };
  const revenue = cents(v.price * v.units);
  if (!revenue)
    return {
      invalid: ['price'] as Field[],
      result: null,
      reason: 'El importe del lote debe alcanzar un céntimo.',
    };
  const commission = (totalCents: number) => Math.round((totalCents * v.fee) / 100 + 1e-8);
  const kwh = ((v.runtime / 60) * v.watts) / 1000;
  const parts = [
    { name: 'Materiales', value: cents(v.material * v.units) },
    { name: 'Consumibles', value: cents(v.supplies * v.units) },
    { name: 'Embalaje', value: cents(v.pack * v.units) },
    { name: 'Electricidad', value: cents(kwh * v.energy) },
    { name: 'Otros costes', value: cents(v.other) },
    { name: 'Trabajo manual', value: cents((v.minutes / 60) * v.rate) },
    { name: 'Comisión', value: commission(revenue) },
  ];
  const cost = parts.reduce((s, p) => s + p.value, 0);
  const profit = revenue - cost;
  const base = cost - parts[6]!.value;
  const minimum = (margin: number) => {
    let amount = roundUp(base / (1 - (v.fee + margin) / 100) / v.units);
    // La comisión se redondea una vez por lote. Ajustar si ese céntimo deja corto el objetivo.
    const total = cents(amount * v.units);
    if (total - base - commission(total) < (total * margin) / 100 - 1e-8)
      amount = roundUp((base + 0.50000001) / (1 - (v.fee + margin) / 100) / v.units);
    return amount;
  };
  return {
    invalid,
    reason: '',
    result: {
      revenue: revenue / 100,
      parts: parts.map((p) => ({ ...p, value: p.value / 100 })),
      cost: cost / 100,
      profit: profit / 100,
      unitCost: cost / 100 / v.units,
      unitProfit: profit / 100 / v.units,
      margin: (profit * 100) / revenue,
      kwh,
      availablePerHour: v.minutes ? ((profit + parts[5]!.value) * 0.6) / v.minutes : null,
      profitPerHour: v.minutes ? (profit * 0.6) / v.minutes : null,
      floor: minimum(0),
      target: minimum(v.margin),
    },
  };
}
