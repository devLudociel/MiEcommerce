import { record } from '../../../lib/production/history';
import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import { getAdminDb } from '../../../lib/firebase-admin';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { validateCSRF } from '../../../lib/csrf';
import { publicCatalog } from '../../../lib/workshopCatalog';
import { makeOrder, orderSchema, photoName, photoPath } from '../../../lib/orders/whatsapp';
import { z } from 'zod';
const attach = z
  .object({
    id: z.string().regex(/^[\w-]{1,128}$/),
    index: z.number().int().min(0).max(47),
    file: photoName,
  })
  .strict();
const reply = (status: number, body: object = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
export const POST: APIRoute = async ({ request }) => {
  if (
    !validateCSRF(request).valid ||
    !request.headers.get('content-type')?.startsWith('application/json')
  )
    return reply(403);
  const auth = await verifyAdminAuth(request);
  if (!auth.isAuthenticated || !auth.isAdmin || !auth.uid) return reply(403);
  const uid = auth.uid;
  const data = await request.json().catch(() => null);
  try {
    const db = getAdminDb();
    const photo = attach.safeParse(data);
    if (photo.success) {
      const { id, index, file } = photo.data;
      const ref = db.collection('orders').doc(id);
      const path = photoPath(uid, file);
      return await db.runTransaction(async (tx) => {
        const order = (await tx.get(ref)).data(),
          piece = order?.items?.[index];
        if (
          !order ||
          order.source !== 'whatsapp' ||
          !['pending', 'processing', 'confirmed', 'paid'].includes(order.status) ||
          piece?.customization?.designMode !== 'send-later'
        )
          return reply(409);
        const items = [...order.items];
        items[index] = {
          ...piece,
          customization: { ...piece.customization, designMode: 'ready', uploadedImagePath: path },
        };
        tx.update(ref, {
          ...record(order, 'Foto recibida', 'Nº ' + (index + 1)),
          items,
          updatedAt: new Date(),
        });
        return reply(200, { id });
      });
    }
    const parsed = orderSchema.safeParse(data);
    if (!parsed.success)
      return reply(400, { error: 'Revisa los datos del cliente, los productos y la entrega.' });
    const draft = parsed.data;
    const digest = (s: string) => createHash('sha256').update(s).digest('hex');
    const id = digest(uid + ':whatsapp:' + draft.key).slice(0, 24);
    const ref = db.collection('orders').doc(id);
    const fingerprint = digest(JSON.stringify(draft));
    const snap = await db.collection('products').where('active', '==', true).get();
    const { products } = publicCatalog(snap.docs.map((doc) => doc.data()));
    if (!draft.groups.every((g) => products.some((p) => p.slug === g.slug)))
      return reply(400, { error: 'Elige productos publicados en tienda.' });
    const order = makeOrder(draft, uid, new Date(), products);
    return await db.runTransaction(async (tx) => {
      const previous = await tx.get(ref);
      if (previous.exists)
        return previous.data()?.whatsappFingerprint === fingerprint
          ? reply(200, { id })
          : reply(409, { error: 'Ya existe un pedido con esta referencia. Comprueba el listado.' });
      if (order.totalCents !== draft.totalCents)
        return reply(409, { error: 'La tarifa ha cambiado. Revisa el importe antes de guardar.' });
      tx.create(ref, { ...order, whatsappFingerprint: fingerprint });
      return reply(201, { id });
    });
  } catch {
    return reply(503, {
      error: 'No se pudo confirmar el registro. Reintenta sin cerrar esta pantalla.',
    });
  }
};
