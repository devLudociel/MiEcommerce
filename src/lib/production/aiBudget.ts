// Céntimos enteros. Una bolsa común para todos los usuarios de Estudio MINIYO.
export const cap = 1000;
export const hold = 50;
export type Quality = 'medium' | 'high';
export type Budget = {
  month: string;
  spent: number;
  reserved: number;
  count: number;
  blocked: boolean;
};
export function monthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Atlantic/Canary',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  return (
    parts.find((x) => x.type === 'year')!.value + '-' + parts.find((x) => x.type === 'month')!.value
  );
}
export function emptyBudget(month = monthKey()): Budget {
  return { month, spent: 0, reserved: 0, count: 0, blocked: false };
}
export function available(b: Budget) {
  return b.blocked ? 0 : Math.max(0, cap - b.spent - b.reserved);
}
export function reserve(b: Budget) {
  if (
    ![b.spent, b.reserved, b.count].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    available(b) < hold
  )
    return null;
  return { ...b, reserved: b.reserved + hold };
}
export function finish(b: Budget, cost: number) {
  if (b.reserved < hold || !Number.isSafeInteger(cost) || cost < 0) throw Error('Reserva inválida');
  return {
    ...b,
    reserved: b.reserved - hold,
    spent: b.spent + cost,
    count: b.count + (cost > 0 ? 1 : 0),
    blocked: b.blocked || cost > hold,
  };
}
