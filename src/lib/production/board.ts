import { currentStage, type Stage } from './stages';
import { missingFile } from './flow';
import { workshopCategory } from '../workshopCatalog';
import { calcularFechaLimite, claveDia } from './calculations';
import type { DeliveryMode } from './types';

export const machines = {
  dtf: 'DTF textil',
  resin: 'Resina y pintura',
  laser: 'Láser Elegoo',
  omni: 'Omni 01',
  cap: 'Plancha de gorras',
  a1: 'Bambu A1',
  ams: 'A1 · AMS 4 colores',
  manual: 'Trabajo manual',
  other: 'Sin asignar',
};
export type Machine = keyof typeof machines;
export const statuses = { pending: 'Pendiente', in_production: 'En marcha', ready: 'Listo' };
export type Status = keyof typeof statuses;
export interface Plan {
  machine: Machine;
  day: string;
  due: string;
  personMinutes: number | null;
  machineMinutes: number | null;
  status: Status;
}
export interface Job extends Plan {
  notice?: string;
  stage?: Stage;
  productSlug?: string;
  approvedAt?: string | null;
  phone?: string;
  customer?: string;
  orderId: string;
  version: string;
  itemIndex: number;
  product: string;
  price?: number;
  quantity: number;
  box?: { style?: string; name?: string; message?: string; version?: string; color?: string };
  source: string;
  suggested: boolean;
  pendingPayment: boolean;
  needsFile: boolean;
}
export const jobId = (job: Job) => job.orderId + ':' + job.itemIndex;
export const dateKey = (date: Date) =>
  date.toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' });
export function readDay(input: unknown) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  const d =
    typeof input === 'object' && 'toDate' in input && typeof input.toDate === 'function'
      ? input.toDate()
      : new Date(input as string);
  return Number.isFinite(d.getTime()) ? dateKey(d) : '';
}
function infer(slug?: string,route?:string): Machine {
  switch (route || workshopCategory(slug)?.slug) {
    case 'figuras':
      return 'resin';
    case 'sudaderas':
    case 'talegas':
    case 'textiles':
      return 'dtf';
    case 'gorras':
      return 'cap';
    case 'corte-grabado':
      return 'laser';
    case 'eventos':
      return 'manual';
    default:
      return 'other';
  }
}
type Item = {
  productionRoute?:string;
  productionStage?: string;
  approvedAt?: string | null;
  name?: string;
  productName?: string;
  price?: number;
  unitPrice?: number;
  productSlug?: string;
  quantity?: number;
  productionStatus?: string;
  productionDay?: string;
  productionMachine?: string;
  productionDueDate?: unknown;
  personMinutes?: number | null;
  machineMinutes?: number | null;
  customization?: {
    designMode?: string;
    uploadedImage?: string;
    uploadedImagePath?: string;
    option_nombre_caja?: string;
    option_mensaje_caja?: string;
    option_tamano?: string;
    option_estilo?: string;
    option_color_caja_label?: string;
  };
  uploadedFiles?: string[];
};
type RecordData = {
  customerPhone?: string;
  shippingInfo?: { phone?: string; fullName?: string; firstName?: string };
  items?: Item[];
  source?: string;readyNotice?:string;
  promisedDate?: unknown;
  deliveryMode?: DeliveryMode;
  paymentStatus?: string;
  status?: string;
};
export function toJobs(orderId: string, version: string, data: RecordData): Job[] {
  const promised = readDay(data.promisedDate);
  const deadline =
    promised && data.deliveryMode && ['pickup', 'local', 'island'].includes(data.deliveryMode)
      ? claveDia(calcularFechaLimite(new Date(promised + 'T12:00:00'), data.deliveryMode))
      : '';
  return (data.items ?? []).flatMap((item, itemIndex) => {
    if (item.productionStatus === 'shipped') return [];
    const machine =
      item.productionMachine && Object.hasOwn(machines, item.productionMachine)
        ? (item.productionMachine as Machine)
        : infer(item.productSlug,item.productionRoute);
    const title = item.name || item.productName || 'Pedido personalizado';
    const suffix =
      machine === 'resin' && item.customization?.option_nombre_caja
        ? ' · ' + item.customization.option_nombre_caja
        : '';
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const suggested = item.personMinutes === undefined && infer(item.productSlug,item.productionRoute) === 'resin';
    return [
      {
        orderId,
        version,
        itemIndex,
        productSlug: item.productSlug,
        notice:data.readyNotice,stage: currentStage(item),
        approvedAt: item.approvedAt,
        phone: data.shippingInfo?.phone || data.customerPhone,
        customer: data.shippingInfo?.firstName || data.shippingInfo?.fullName,
        quantity,
        machine,
        suggested,
        ...(machine === 'resin' && item.customization
          ? {
              box: {
                name: item.customization.option_nombre_caja,
                message: item.customization.option_mensaje_caja,
                version: item.customization.option_tamano,
                style: item.customization.option_estilo,
                color: item.customization.option_color_caja_label,
              },
            }
          : {}),
        price: item.price ?? item.unitPrice,
        product: suffix && title.endsWith(suffix) ? title.slice(0, -suffix.length) : title,
        source:
          data.source === 'workshop-test'
            ? 'Prueba'
            : data.source === 'whatsapp'
              ? 'WhatsApp'
              : 'Tienda',
        day: readDay(item.productionDay),
        due: readDay(item.productionDueDate) || deadline,
        status:
          item.productionStatus === 'ready' || item.productionStatus === 'in_production'
            ? item.productionStatus
            : 'pending',
        personMinutes: suggested ? 420 * quantity : (item.personMinutes ?? null),
        machineMinutes: item.machineMinutes ?? null,
        pendingPayment: data.paymentStatus
          ? data.paymentStatus !== 'paid'
          : data.status === 'pending',
        needsFile: missingFile(item),
      } as Job,
    ];
  });
}
export function loadFor(jobs: Job[], day: string) {
  const active = jobs.filter((j) => j.day === day && j.status !== 'ready');
  const manual = active.reduce((a, j) => a + (j.personMinutes ?? 0), 0);
  const equipment = Object.keys(machines)
    .map((key) => {
      const rows = active.filter((j) => j.machine === key);
      return {
        key: key as Machine,
        count: rows.length,
        minutes: rows.reduce((t, j) => t + (j.machineMinutes ?? 0), 0),
        missing: rows.some((j) => j.machineMinutes === null),
      };
    })
    .filter((m) => m.count);
  return {
    manual,
    equipment,
    missing: active.filter((j) => j.personMinutes === null).length,
    count: active.length,
  };
}
export function attention(j: Job, today: string) {
  if (j.status === 'ready') return j.notice==='manual'?'Avisar al cliente':['failed','pending'].includes(j.notice||'')?'Revisar aviso':'';
  if (j.due && j.due < today) return 'Plazo vencido';
  if (j.due && j.day > j.due) return 'Fuera de plazo';
  if (j.day && j.day < today) return 'Reprogramar';
  if (j.due === today) return 'Vence hoy';
  if (j.pendingPayment) return 'Comprobar pago';
  if (j.needsFile) return 'Revisar archivo';
  return '';
}
