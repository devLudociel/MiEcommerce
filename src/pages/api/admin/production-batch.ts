import {productionEvent} from '../../../lib/production/history';
import {notifyReady} from '../../../lib/orders/readyNotice';
import type { APIRoute } from 'astro';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { validateCSRF } from '../../../lib/csrf';
import { getAdminDb } from '../../../lib/firebase-admin';
import { batchSchema, planBatch, type BatchOrder } from '../../../lib/production/batch';
import { workshopCollection } from '../../../lib/production/trial';

const reply = (status: number) =>
  Response.json(
    { success: status === 200 },
    { status, headers: { 'Cache-Control': 'private, no-store' } }
  );
export const POST: APIRoute = async ({ request }) => {
  if (!validateCSRF(request).valid) return reply(403);
  const auth = await verifyAdminAuth(request);
  if (!auth.isAuthenticated || !auth.isAdmin) return reply(403);
  const result = batchSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return reply(400);
  const ids = [...new Set(result.data.lines.map((l) => l.orderId))];
  if (new Set(ids.map(workshopCollection)).size > 1) return reply(400);
  try {
    const db = getAdminDb();
    const refs = ids.map((id) => db.collection(workshopCollection(id)).doc(id));
    const ok = await db.runTransaction(async (tx) => {
      const snapshots = await Promise.all(refs.map((ref) => tx.get(ref)));
      const orders = new Map<string, BatchOrder>();
      for (const doc of snapshots) {
        const data = doc.data();
        if (!data || !Array.isArray(data.items)) return false;
        orders.set(doc.id, { ...data, items: data.items });
      }
      const now = new Date();
      const updates = planBatch(result.data, orders, now.toISOString());
      if (!updates) return false;
      const pending=[];
      for(const ref of refs){
        const items=updates.get(ref.id)!;
        const log=productionEvent(orders.get(ref.id)!,items,result.data.lines.filter(l=>l.orderId===ref.id).map(l=>l.itemIndex));
        tx.update(ref,{items,...log,updatedAt:now});
        if('readyNotice' in log&&log.readyNotice==='pending')pending.push(ref);
      }
      return pending;
    });
    if(ok)await Promise.all(ok.map(notifyReady));
    return reply(ok ? 200 : 409);
  } catch {
    return reply(503);
  }
};
