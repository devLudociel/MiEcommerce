import type { APIRoute } from 'astro';
import { getAdminDb } from '../../../lib/firebase-admin';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { validateCSRF } from '../../../lib/csrf';
import { record } from '../../../lib/production/history';
import { workflow } from '../../../lib/production/flow';
import { workshopCollection } from '../../../lib/production/trial';

export const POST: APIRoute = async ({ request }) => {
  const auth = await verifyAdminAuth(request);
  if (!auth.isAuthenticated || !auth.isAdmin || !validateCSRF(request).valid)
    return new Response(null, { status: 403 });
  const id = (await request.json().catch(() => null))?.id;
  if (typeof id !== 'string' || !/^[-\w]{1,128}$/.test(id))
    return new Response(null, { status: 400 });
  const db = getAdminDb();
  const ref = db.collection(workshopCollection(id)).doc(id);
  const ok = await db.runTransaction(async (tx) => {
    const order = (await tx.get(ref)).data();
    if (
      !order ||
      workflow(order).stage !== 2 ||
      !['manual', 'failed', 'pending'].includes(order.readyNotice)
    )
      return false;
    tx.update(ref, {
      ...record(order, 'Cliente avisado', 'Confirmado por el taller'),
      readyNotice: 'done',
    });
    return true;
  });
  return Response.json({ ok }, { status: ok ? 200 : 409 });
};
