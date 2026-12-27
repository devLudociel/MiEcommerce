import { sheetSchema, material } from '../../../lib/production/pieces';
import {
  applyTemplate,
  initialTemplate,
  validRecipe,
  type Template,
} from '../../../lib/production/costTemplates';
import type { APIRoute } from 'astro';
import { getAdminDb } from '../../../lib/firebase-admin';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { validateCSRF } from '../../../lib/csrf';
import { keys, valid, saleRow } from '../../../lib/production/finance';

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const allowed = async (request: Request) => {
  const a = await verifyAdminAuth(request);
  return a.isAuthenticated && a.isAdmin;
};
const validId = (id: unknown): id is string => typeof id === 'string' && /^[-\w]{1,128}$/.test(id);
export const GET: APIRoute = async ({ request }) => {
  if (!(await allowed(request))) return reply(null, 403);
  const db = getAdminDb(),
    id = new URL(request.url).searchParams.get('pedido');
  if (id !== null && !validId(id)) return reply(null, 400);
  const orders = db.collection('orders');
  const docs = id
    ? [await orders.doc(id).get()]
    : (
        await orders
          .orderBy('createdAt', 'desc')
          .limit(501)
          .select(
            'createdAt',
            'total',
            'totalCents',
            'paymentStatus',
            'status',
            'source',
            'shipping',
            'shippingInfo.shippingMethodName',
            'deliveryMode',
            'items'
          )
          .get()
      ).docs;
  const rows = docs.slice(0, 500).flatMap((d) => {
    const row = d.exists && saleRow(d.id, d.data()!);
    return row ? [row] : [];
  });
  const refs = rows.map((r) => db.collection('adminOrderCosts').doc(r.id));
  if (refs.length) {
    const costs = await db.getAll(...refs);
    for (const [i, d] of costs.entries())
      if (d.exists) {
        const data = d.data()!;
        rows[i]!.sheet = data.sheet ?? null;
        rows[i]!.costs = data.costs;
        rows[i]!.version = data.version;
      }
  }
  const ids = [...new Set(rows.flatMap((r) => (r.profile ? [r.profile.key] : [])))];
  const templates = new Map<string, Template>();
  if (ids.length)
    for (const d of await db.getAll(
      ...ids.map((k) => db.collection('adminCostTemplates').doc(k))
    )) {
      templates.set(d.id, d.exists ? (d.data() as Template) : initialTemplate(d.id));
    }
  return reply({
    rows: rows.map((r) => applyTemplate(r, templates.get(r.profile?.key || ''))),
    truncated: docs.length > 500,
  });
};
export const POST: APIRoute = async ({ request }) => {
  if (!(await allowed(request)) || !validateCSRF(request).valid) return reply(null, 403);
  const {
    id,
    version,
    costs,
    sheet = null,
    action,
    recipe,
    key,
  } = (await request.json().catch(() => null)) ?? {};
  if (action === 'template') {
    if (!validId(id) || !validId(key) || !Number.isSafeInteger(version) || version < 0)
      return reply(null, 400);
    const db = getAdminDb(),
      ref = db.collection('adminCostTemplates').doc(key);
    const status = await db.runTransaction(async (tx) => {
      const order = await tx.get(db.collection('orders').doc(id));
      const p = order.exists ? saleRow(id, order.data()!)?.profile : null;
      if (!p || key !== p.key || (recipe !== null && !validRecipe(recipe, p))) return 400;
      const prev = await tx.get(ref);
      if ((prev.data()?.version ?? 0) !== version) return 409;
      tx.set(ref, { recipe, version: version + 1 });
      return 200;
    });
    return reply({ version: version + 1 }, status);
  }
  if (
    !validId(id) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !costs ||
    (sheet !== null &&
      (!sheetSchema.safeParse(sheet).success ||
        !material(sheet) ||
        material(sheet) !== costs.material)) ||
    Object.keys(costs).length !== keys.length ||
    keys.some((k) => typeof costs[k] !== 'string' || !valid(costs[k]))
  )
    return reply(null, 400);
  const db = getAdminDb(),
    ref = db.collection('adminOrderCosts').doc(id);
  const ok = await db.runTransaction(async (tx) => {
    const order = await tx.get(db.collection('orders').doc(id));
    if (!order.exists || !saleRow(id, order.data()!)) return false;
    const prev = await tx.get(ref);
    if ((prev.data()?.version ?? 0) !== version) return false;
    tx.set(ref, { costs, sheet, version: version + 1, updatedAt: new Date() });
    return true;
  });
  return ok ? reply({ version: version + 1 }) : reply(null, 409);
};
