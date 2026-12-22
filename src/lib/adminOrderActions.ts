import { isTrial } from './production/trial';
export function figurePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(configurator-uploads\/[^/]+|personalizaciones\/[^/]+\/figuras-personalizadas-3d)\/[a-f0-9-]+\.(jpeg|png|webp)$/.test(
      value
    )
  );
}
export function photoFilename(index: number, label: unknown, path: string) {
  const name = String(label || 'figura')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .slice(0, 50);
  return index + '_' + name + '.' + path.split('.').pop();
}
export async function changeOrderStatus(
  token: string,
  orderId: string,
  status: string,
  fromList: boolean
) {
  if (!token) throw Error('Vuelve a iniciar sesión.');
  const post = (url: string, data: object) =>
    fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  const res = await post(
    fromList ? '/api/update-order-status' : '/api/admin/update-order-status',
    fromList ? { orderId, status } : { id: orderId, status }
  );
  if (!res.ok || !(await res.json()).success)
    throw Error('No se pudo confirmar el cambio. Recarga el pedido antes de reintentar.');
  if (isTrial(orderId)) return 'Simulación guardada sin enviar avisos.';
  try {
    const mail = await post('/api/send-email', {
      orderId,
      type: 'status-update',
      newStatus: status,
    });
    const sent = mail.ok && (await mail.json());
    if (sent?.success && sent.emailId) return 'El servicio de correo aceptó el aviso al cliente.';
  } catch {}
  return 'No se pudo confirmar el envío del correo. Comprueba el aviso antes de repetirlo.';
}
