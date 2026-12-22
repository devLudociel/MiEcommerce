import { editionFor } from './miniyo';
export const styles = [
  { id: 'attitude', name: 'Attitude 08', detail: 'Mirada pícara y expresiva' },
  { id: 'pop', name: 'Pop Clásico', detail: 'Ojos redondos y negros' },
] as const;
export const packs = [
  { count: 2, total: 10490 },
  { count: 3, total: 14990 },
  { count: 4, total: 19490 },
];
export const reyes = (now = Date.now()) => now < Date.parse('2027-01-07T00:00:00Z');
export function miniPrices(version: string, n: number, now = Date.now()) {
  const unit = Math.round(editionFor(version).price * 100);
  const pack = version === 'original' && reyes(now) && packs.find((p) => p.count === n);
  const total = pack ? pack.total : unit * n;
  return Array.from(
    { length: n },
    (_, i) => (Math.floor(total / n) + (i < total % n ? 1 : 0)) / 100
  );
}
export const miniTotal = (version: string, n: number) =>
  miniPrices(version, n).reduce((a, b) => a + b, 0);
