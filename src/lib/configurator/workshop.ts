import { normalizeConfigurator } from './engine';
import { editions, miniExtras, miniSlug } from '../miniyo';

// Mantener las opciones de caja, foto y texto del taller. Las ediciones tienen identificadores
// propios para no volver a valorar un carrito antiguo como si fuese una figura MINIYO.
export function workshopConfig(slug: unknown, raw: unknown) {
  if (slug !== miniSlug) return normalizeConfigurator(raw);
  const source = raw as { attributes: { id: string }[] };
  return normalizeConfigurator({
    ...source,
    attributes: [
      ...source.attributes.map((a) =>
        a.id !== 'tamano'
          ? a
          : {
              ...a,
              label: 'Versión MINIYO',
              options: editions.map((e) => ({
                id: e.id,
                label: 'MINIYO ' + e.name + ' · ' + e.cm + ' cm',
              })),
            }
      ),
      ...miniExtras.map((x) => ({
        id: x.id,
        type: 'select',
        label: x.label,
        required: false,
        options: [{ id: 'si', label: x.label, surcharge: x.price, surchargeType: 'per_unit' }],
      })),
    ],
    pricing: {
      mode: 'matrix',
      quantityInput: { min: 1, step: 1 },
      rules: editions.map((e) => ({
        match: { tamano: e.id },
        tiers: [{ from: 1, price: e.price }],
      })),
    },
  });
}
