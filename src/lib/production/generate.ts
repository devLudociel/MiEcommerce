import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { getSecurityHeaders, verifyAdminAuth, createSecureResponse as json } from '../auth-helpers';
import { getAdminAuth, getAdminDb } from '../firebase-admin';
import { emptyBudget, finish, monthKey, reserve, hold, type Budget } from './aiBudget';
import { fields, model, makePortrait } from './imageProvider';

const key = () => process.env.OPENAI_API_KEY || import.meta.env.OPENAI_API_KEY;
const fail = (error: string, status = 503) => json({ error }, status);
const denied = (logged: boolean) => fail('Acceso exclusivo de administración.', logged ? 403 : 401);
export const enabled = () =>
  (process.env.MINIYO_WORKFLOW || import.meta.env.MINIYO_WORKFLOW) === 'automatic' &&
  !!key() &&
  (process.env.MINIYO_CUSTOMER_PREVIEWS || import.meta.env.MINIYO_CUSTOMER_PREVIEWS) === 'true';
export async function generate(request: Request, scope: 'admin' | 'customer') {
  const comparison = scope === 'customer';
  let uid: string;
  if (comparison) {
    if (!enabled()) return fail('La vista previa no está disponible ahora.');
    const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!bearer) return fail('Inicia sesión para ver tus tres versiones.', 401);
    try {
      const identity = await getAdminAuth().verifyIdToken(bearer, true);
      if (!identity.email_verified || !identity.email || !identity.uid)
        return fail('Verifica tu correo para generar la comparativa.', 403);
      uid = identity.uid;
    } catch {
      return fail('Vuelve a iniciar sesión.', 401);
    }
  } else {
    const auth = await verifyAdminAuth(request);
    if (!auth.isAuthenticated || !auth.isAdmin || !auth.uid) return denied(auth.isAuthenticated);
    uid = auth.uid;
  }
  const token = key();
  if (!token) return fail('Falta configurar OPENAI_API_KEY en el servidor.');
  if (Number(request.headers.get('content-length')) > 4000000)
    return fail('Foto demasiado grande.', 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get('photo');
  if (!form || !file || typeof file === 'string' || file.size > 3500000 || !file.size)
    return fail('Selecciona una foto de hasta 3,5 MB.', 400);
  form.delete('photo');
  form.delete('style');
  const parsed = fields.safeParse(
    comparison
      ? {
          requestId: form.get('requestId'),
          consent: form.get('consent'),
          version: 'original',
          quality: 'medium',
          notes: '',
          job: '',
        }
      : Object.fromEntries(form)
  );
  if (!parsed.success)
    return fail('Revisa la versión, las indicaciones y la autorización de la foto.', 400);
  const g = parsed.data;
  let photo: Blob;
  try {
    const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 24000000 });
    const info = await source.metadata();
    if (!['jpeg', 'webp', 'png'].includes(info.format ?? '') || (info.pages ?? 1) > 1)
      throw Error();
    const bytes = await source
      .rotate()
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: 92 })
      .toBuffer();
    photo = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
  } catch {
    return fail('Foto no válida. Usa JPG, PNG o WebP de hasta 24 megapíxeles.', 400);
  }
  const month = monthKey();
  try {
    const db = getAdminDb();
    const ledger = db.collection('miniyoBudgets').doc(month);
    const action = db.collection('miniyoGenerations').doc(g.requestId);
    const quota = comparison
      ? db
          .collection('miniyoPreviewLimits')
          .doc(month + '-' + createHash('sha256').update(uid).digest('hex'))
      : null;
    const outcome = await db.runTransaction(async (tx) => {
      const seen = await tx.get(action);
      if (seen.exists) return 'duplicate';
      const prior = quota ? (await tx.get(quota)).data() : undefined;
      // Una repetición de taller se vincula al intento previo de la cuenta verificada.
      // Al reservar, el nuevo requestId consume el permiso incluso entre pestañas.
      if (prior?.active) {
        const grant = import.meta.env.DEV && import.meta.env.MINIYO_LOCAL_RETRY_SHA256;
        if (
          !grant ||
          typeof prior.requestId !== 'string' ||
          createHash('sha256').update(prior.requestId).digest('hex') !== grant
        )
          return 'used';
        const previous = (
          await tx.get(db.collection('miniyoGenerations').doc(prior.requestId))
        ).data();
        if (
          previous?.uid !== uid ||
          previous.month !== month ||
          previous.version !== 'comparison' ||
          previous.status !== 'completed'
        )
          return 'used';
      }
      const snapshot = await tx.get(ledger);
      const first = reserve((snapshot.data() as Budget | undefined) ?? emptyBudget(month));
      const next = comparison && first ? reserve(first) : first;
      if (!next) return 'limit';
      tx.set(ledger, next);
      if (quota) tx.set(quota, { active: true, requestId: g.requestId });
      tx.create(action, {
        month,
        uid,
        job: g.job,
        version: comparison ? 'comparison' : g.version,
        style: 'attitude',
        quality: g.quality,
        model,
        at: new Date(),
        status: 'reserved',
        reserved: comparison ? hold * 2 : hold,
      });
      return { prior };
    });
    if (outcome === 'used')
      return fail(
        'Ya has solicitado tu comparativa de este mes. Puedes seguir con tu pedido.',
        429
      );
    if (outcome === 'duplicate') return fail('Esta solicitud ya fue registrada.', 409);
    if (outcome === 'limit')
      return comparison
        ? fail('Se han agotado las vistas previas de este mes. Puedes seguir con tu pedido.', 429)
        : fail('No queda presupuesto suficiente para reservar otra imagen este mes.', 429);
    // Reservar ambas etapas antes de llamar al proveedor. Nunca reintentar una llamada incierta.
    const run = async (master?: Blob) => {
      try {
        return await makePortrait(token, g, photo, master);
      } catch {
        return { status: 'unknown', image: null, cost: 0, code: 0, providerId: null, usage: null };
      }
    };
    const { image: portrait, ...first } = await run();
    const master =
      comparison && portrait
        ? new Blob([new Uint8Array(Buffer.from(portrait, 'base64'))], { type: 'image/png' })
        : undefined;
    const second = master && first.cost <= hold ? await run(master) : null;
    const { image, ...last } = second ?? { image: comparison ? null : portrait, ...first };
    const stages = second ? [first, last] : [first];
    const uncertain = last.status === 'unknown';
    const record = comparison
      ? {
          ...last,
          stages,
          cost: second ? first.cost + last.cost : first.cost,
          status:
            uncertain || last.status === 'rejected'
              ? last.status
              : !image
                ? 'incomplete'
                : stages.some((s) => s.status === 'estimated')
                  ? 'estimated'
                  : 'completed',
        }
      : first;
    let budget: Budget | undefined;
    try {
      budget = await db.runTransaction(async (tx) => {
        const current = await tx.get(ledger);
        const entry = await tx.get(action);
        if (entry.data()?.status !== 'reserved') throw Error();
        let next = current.data() as Budget;
        for (const stage of stages) if (stage.status !== 'unknown') next = finish(next, stage.cost);
        if (comparison && !second) next = finish(next, 0);
        if (quota && record.status === 'rejected')
          tx.set(quota, outcome.prior ?? { active: false });
        tx.update(action, { ...record, reserved: uncertain ? hold : 0, finished: new Date() });
        tx.set(ledger, next);
        return next;
      });
    } catch {
      /* La reserva sigue cubriendo el intento. Se entrega la imagen si existe. */
    }
    if (master) {
      const response = new FormData();
      const add = async (name: string, blob: Blob) => {
        if (blob.size <= 1950000) response.set(name, blob, name + '.png');
        else {
          const webp = await sharp(Buffer.from(await blob.arrayBuffer()))
            .webp({ quality: 92 })
            .toBuffer();
          response.set(
            name,
            new Blob([new Uint8Array(webp)], { type: 'image/webp' }),
            name + '.webp'
          );
        }
      };
      await add('original', master);
      if (image)
        await add(
          'comparison',
          new Blob([new Uint8Array(Buffer.from(image, 'base64'))], { type: 'image/png' })
        );
      const headers = new Headers(getSecurityHeaders());
      headers.delete('Content-Type');
      headers.set('Cache-Control', 'private, no-store');
      return new Response(response, { headers });
    }
    if (uncertain)
      return fail('No se confirmó la generación. No se repetirá automáticamente.', 502);
    if (!image) {
      if (comparison)
        return fail('No se pudo crear tu comparativa. Puedes seguir con tu pedido.', 502);
      if (record.code === 401 || record.code === 403)
        return fail('Comprueba la clave de OpenAI y el acceso al modelo.', 502);
      if (record.code === 429)
        return fail('Comprueba el saldo o los límites de la cuenta de OpenAI.', 502);
      return fail(
        'El proveedor no devolvió una imagen. Comprueba el presupuesto y la referencia.',
        502
      );
    }
    const bytes = Buffer.from(image, 'base64');
    const large = bytes.length > 4000000;
    const output = large ? await sharp(bytes).webp({ quality: 96 }).toBuffer() : bytes;
    const headers = new Headers(getSecurityHeaders());
    headers.set('Content-Type', large ? 'image/webp' : 'image/png');
    if (!comparison) headers.set('X-Miniyo-Cents', String(record.cost));
    if (!comparison && budget) headers.set('X-Miniyo-Budget', JSON.stringify(budget));
    return new Response(new Uint8Array(output), { headers });
  } catch {
    return comparison
      ? fail('Vista previa no disponible. Puedes continuar sin ella.')
      : fail('No se pudo completar la operación. Revisa el presupuesto antes de repetir.');
  }
}
