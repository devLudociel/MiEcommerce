import type { APIRoute } from 'astro';
import { generate, enabled } from '../../lib/production/generate';
import { model } from '../../lib/production/imageProvider';
import { createSecureResponse } from '../../lib/auth-helpers';
export const GET: APIRoute = () =>
  createSecureResponse({ enabled: enabled(), ...(import.meta.env.DEV ? { model } : {}) });
export const POST: APIRoute = ({ request }) => generate(request, 'customer');
