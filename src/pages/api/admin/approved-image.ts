import { workshopCollection } from '../../../lib/production/trial';
import type { APIRoute } from 'astro';
import { getStorage } from 'firebase-admin/storage';
import sharp from 'sharp';
import { getAdminDb, getAdminApp } from '../../../lib/firebase-admin';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { workflow } from '../../../lib/production/flow';
const error = (status: number) => new Response(null, { status });
const handle: APIRoute = async ({ request, url }) => {
  const auth = await verifyAdminAuth(request);
  if (!auth.success || !auth.isAdmin) return error(403);
  const id = url.searchParams.get('id') || '';
  const line = url.searchParams.get('line') || '';
  if (!/^[^/]{1,255}$/.test(id) || !/^\d{1,5}$/.test(line)) return error(400);
  try {
    const ref = getAdminDb().collection(workshopCollection(id)).doc(id);
    const snap = await ref.get();
    const order = snap.data();
    const item = order?.items?.[Number(line)];
    if (!order || !item?.approvedAt || item.approvedAt !== url.searchParams.get('approval'))
      return error(409);
    const dir = 'workshop-approved/' + encodeURIComponent(id) + '/' + line + '/';
    const bucket = getStorage(getAdminApp()).bucket();
    if (request.method === 'GET') {
      if (!item.approvedImage?.startsWith(dir)) return error(404);
      const [bytes] = await bucket.file(item.approvedImage).download();
      const content =
        url.searchParams.get('preview') === '1'
          ? await sharp(bytes)
              .resize(280, 320, { fit: 'inside', withoutEnlargement: true })
              .png()
              .toBuffer()
          : bytes;
      return new Response(new Uint8Array(content), {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
      });
    }
    if (!workflow(order).active || item.productionStatus === 'shipped') return error(409);
    const limit = 4 * 1024 * 1024;
    if (Number(request.headers.get('content-length')) > limit) return error(413);
    const input = Buffer.from(await request.arrayBuffer());
    if (input.length > limit) return error(413);
    const image = sharp(input, { limitInputPixels: 24000000 });
    const info = await image.metadata().catch(() => null);
    if (!info?.format || !['png', 'jpeg', 'webp'].includes(info.format)) return error(400);
    const file = bucket.file(dir + crypto.randomUUID() + '.png');
    await file.save(await image.rotate().png().toBuffer(), {
      resumable: false,
      contentType: 'image/png',
    });
    const items = [...order.items];
    items[Number(line)] = { ...item, approvedImage: file.name };
    try {
      await ref.update({ items, updatedAt: new Date() }, { lastUpdateTime: snap.updateTime! });
    } catch {
      await file.delete().catch(() => {});
      return error(409);
    }
    if (item.approvedImage?.startsWith(dir))
      await bucket
        .file(item.approvedImage)
        .delete()
        .catch(() => {});
    return Response.json({ saved: true });
  } catch {
    return error(500);
  }
};
export const GET = handle;
export const POST = handle;
