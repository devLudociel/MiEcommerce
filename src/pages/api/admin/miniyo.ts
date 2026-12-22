import type { APIRoute } from 'astro';
import { generate } from '../../../lib/production/generate';
import { verifyAdminAuth, createSecureResponse as json } from '../../../lib/auth-helpers';
import { getAdminDb } from '../../../lib/firebase-admin';
import { emptyBudget, monthKey } from '../../../lib/production/aiBudget';
const key = () => process.env.OPENAI_API_KEY || import.meta.env.OPENAI_API_KEY;
const fail = (error: string, status = 503) => json({ error }, status);
const denied = (logged: boolean) => fail('Acceso exclusivo de administración.', logged ? 403 : 401);
export const GET: APIRoute = async ({ request }) => {
  const auth = await verifyAdminAuth(request);
  if (!auth.isAuthenticated || !auth.isAdmin) return denied(auth.isAuthenticated);
  if (!key()) return fail('Falta configurar OPENAI_API_KEY en el servidor.');
  try {
    const month = monthKey();
    const doc = await getAdminDb().collection('miniyoBudgets').doc(month).get();
    return json({ budget: doc.data() ?? emptyBudget(month) });
  } catch {
    return fail('No se pudo consultar el presupuesto. Generación desactivada.');
  }
};
export const POST: APIRoute = ({ request }) => generate(request, 'admin');
