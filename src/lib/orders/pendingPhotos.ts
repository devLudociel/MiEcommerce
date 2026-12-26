import { askWorkshop } from '../featuredProducts';
import { missingFile } from '../production/flow';

type Line = Parameters<typeof missingFile>[0] & { name?: string; productName?: string };

/** Piezas cuya foto o diseño falta, con el WhatsApp ya preparado para enviarlos. */
export function pendingPhotos(order: { id?: string; items?: Line[] }) {
  const missing = (order.items ?? []).filter(missingFile);
  if (!missing.length) return null;
  const names = missing.map((item) => item.name || item.productName || 'Artículo personalizado');
  return {
    count: missing.length,
    names,
    url: askWorkshop(
      `¡Hola! Os envío la foto o el diseño de mi pedido ${order.id ?? ''}, para: ${names.join(', ')}.`
    ),
  };
}
