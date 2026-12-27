import {paidAmount} from '../../../lib/production/finance';
import {productionEvent} from '../../../lib/production/history';
import {notifyReady} from '../../../lib/orders/readyNotice';
import { workshopCollection, trialId } from '../../../lib/production/trial';
import { stageUpdate } from '../../../lib/production/stages';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { verifyAdminAuth, getSecurityHeaders } from '../../../lib/auth-helpers';
import { getAdminDb } from '../../../lib/firebase-admin';
import { dateKey, machines, toJobs, type Machine } from '../../../lib/production/board';
const active = ['paid', 'processing', 'confirmed', 'pending'];
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: getSecurityHeaders() });
const minutes = z.number().int().min(0).max(600000).nullable();
const schema = z
  .object({
    orderId: z
      .string()
      .min(1)
      .max(512)
      .regex(/^[^/]+$/),
    itemIndex: z.number().int().nonnegative(),
    version: z.string().min(1),
    due: z.union([z.literal(''), z.string().date()]),
    day: z.union([z.literal(''), z.string().date()]),
    stage: z.string().optional(),
    status: z.enum(['pending', 'in_production', 'ready']),
    machine: z.enum(Object.keys(machines) as [Machine, ...Machine[]]),
    personMinutes: minutes,
    machineMinutes: minutes,
  })
  .strict();
const allowed = async (request: Request) => {
  const auth = await verifyAdminAuth(request);
  return auth.isAuthenticated && auth.isAdmin
    ? null
    : reply({ error: 'Se requiere acceso de administrador.' }, auth.isAuthenticated ? 403 : 401);
};
export const GET: APIRoute = async ({ request }) => {
  const denied = await allowed(request);
  if (denied) return denied;
  try {
    const snapshot = await getAdminDb()
      .collection('orders')
      .where('status', 'in', active)
      .select(
        'status',
        'items',
        'source','readyNotice',
        'deliveryMode',
        'promisedDate',
        'paymentStatus',
        'shippingInfo.phone',
        'shippingInfo.firstName','shippingInfo.fullName',
        'customerPhone'
      )
      .get();
    const docs = snapshot.docs;
    if (import.meta.env.DEV) {
      const trial = await getAdminDb().collection(workshopCollection(trialId)).doc(trialId).get();
      if (trial.exists && active.includes(trial.get('status')))
        docs.push(trial as (typeof docs)[number]);
    }
    let overview;
    if (new URL(request.url).searchParams.has('inicio')) {
      const now = new Date();
      const [sent, recent] = await Promise.all([
        getAdminDb().collection('orders').where('status', '==', 'shipped').select('carrier').get(),
        getAdminDb()
          .collection('orders')
          .where('createdAt', '>=', new Date(now.getTime() - 26 * 3600000))
          .select('status', 'paymentStatus', 'createdAt', 'total', 'totalCents')
          .get(),
      ]);
      const cents = recent.docs.reduce((sum, d) => {
        const o = d.data();
        if(!o.createdAt?.toDate || dateKey(o.createdAt.toDate())!==dateKey(now))return sum;
        return sum+(paidAmount(o)??0);
      }, 0);
      overview = { sent: sent.size, cents };
    }
    return reply({
      overview,
      jobs: docs.flatMap((d) => toJobs(d.id, d.updateTime.valueOf(), d.data())),
    });
  } catch {
    return reply({ error: 'No se pudieron cargar los pedidos.' }, 500);
  }
};
export const POST: APIRoute = async ({ request }) => {
  const denied = await allowed(request);
  if (denied) return denied;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Revisa los datos de producción.' }, 400);
  const { orderId, itemIndex, version, day, due, status, machine, personMinutes, machineMinutes } =
    parsed.data;
  try {
    const db = getAdminDb();
    const ref = db.collection(workshopCollection(orderId)).doc(orderId);
    const saved = await db.runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      const data = doc.data();
      if (
        !data ||
        doc.updateTime?.valueOf() !== version ||
        !active.includes(data.status) ||
        !Array.isArray(data.items)
      )
        return false;
      const item = data.items[itemIndex];
      if (!item || item.productionStatus === 'shipped') return false;
      const changes = stageUpdate(
        item,
        parsed.data.stage ?? (status === 'in_production' ? 'design' : status),
        new Date().toISOString()
      );
      if (!changes || changes.productionStatus !== status) return false;
      const items = [...data.items];
      const previousDue = toJobs(orderId, version, data).find(
        (j) => j.itemIndex === itemIndex
      )?.due;
      const deadline =
        previousDue === due ? {} : { productionDueDate: due ? new Date(due + 'T12:00:00Z') : null };
      items[itemIndex] = {
        ...item,
        ...deadline,
        productionDay: day,
        productionMachine: machine,
        personMinutes,
        machineMinutes,
        ...changes,
      };
      const log=productionEvent(data,items,[itemIndex]);
      tx.update(ref,{items,...log,updatedAt:new Date()});
      return 'readyNotice' in log&&log.readyNotice==='pending'?'notify':true;
    });
    if(saved==="notify")await notifyReady(ref);
    return saved
      ? reply({ ok: true })
      : reply(
          { error: 'El pedido ha cambiado. Cierra la ficha y actualiza la lista antes de editar.' },
          409
        );
  } catch {
    return reply({ error: 'No se pudo guardar la planificación.' }, 500);
  }
};
