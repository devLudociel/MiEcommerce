import { editions, miniSlug } from './miniyo';
import catalogueThumbs from './catalogueThumbs.json';
/** Precios orientativos para una pieza, confirmados por el taller.
 * La tarifa final siempre procede del configurador de cada artículo.
 */
export const featuredProducts = [
  {
    slug: miniSlug,
    name: 'Figuras MINIYO · Attitude 08 y Pop Clásico',
    price: editions[0].price,
    variablePrice: false,
    lead: 'Mínimo 5 días de fabricación',
    shortName: 'Figuras 3D',
    action: 'Crear mi figura',
    image: '/tienda/figura.webp',
    alt: 'Ejemplo de una figura estilo pop junto a su foto de referencia',
  },
  {
    slug: 'camiseta-personalizada-100-algodon-disena-la-tuya',
    name: 'Camiseta estampada de algodón',
    price: null,
    variablePrice: true,
    lead: '3 días de fabricación',
    shortName: 'Camisetas',
    action: 'Diseñar mi camiseta',
    image: '/tienda/camiseta.webp',
    alt: 'Ejemplo de camisetas estampadas con un diseño de La Palma',
  },
] as const;

export const getFeaturedProduct = (slug: string | undefined) =>
  featuredProducts.find((item) => item.slug === slug);

export const displayPrice = (value: number) =>
  value.toLocaleString('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
  });

export const askWorkshop = (message: string) =>
  'https://wa.me/34645341452?text=' + encodeURIComponent(message);

// Sólo sustituimos la foto si sigue siendo la misma versión del catálogo.
const versions: Record<string, string> = catalogueThumbs;

const examples: Record<string, string> = {
  'polo-personalizado-con-tu-logo-o-diseno': 'coleccion/polo',
  'delantales-personalizados-con-tu-nombre-o-logo': 'coleccion/delantal',
  'sudadera-raglan-personalizada-disena-la-tuya': 'coleccion/raglan',
  'sudadera-personalizada-con-capucha-disena-la-tuya': 'coleccion/sudadera',
  'cuadros-de-madera-grabados-arte-en-laser': 'coleccion/cuadro',
  'decoracion-en-madera-personalizada-corte-laser': 'coleccion/nombre',
  'senalizacion-en-madera-personalizada': 'coleccion/cartel',
  'cajas-de-madera-personalizadas-grabado-laser': 'coleccion/caja',
  'placas-para-mascotas-personalizadas-grabado-laser': 'coleccion/placa',
  'llaveros-personalizados-en-madera': 'coleccion/llaveros',
  'gorra-personalizada-con-tu-logo-o-diseno': 'coleccion/gorra',
  'chuches-personalizadas': 'coleccion/fiesta',
  'totebag-personalizada-algodon': 'bolsa',
};

export function productCover(slug?: string, small = false) {
  const key = slug && Object.hasOwn(examples, slug) ? examples[slug] : undefined;
  return key ? '/tienda/' + key + (small ? '-sm' : '') + '.webp' : getFeaturedProduct(slug)?.image;
}

export function galleryImages(slug: string | undefined, images: string[]) {
  const cover = productCover(slug);
  if (!cover) return images;
  const stamp = slug === 'totebag-personalizada-algodon' ? '1775415962080' : slug && versions[slug];
  const rest = images.filter(
    (url) => url && url !== cover && !(slug && examples[slug] && stamp && url.includes(stamp + '_'))
  );
  return [cover, ...rest];
}

export function catalogueImage(slug: string | undefined, image: string): string {
  const cover = productCover(slug, true);
  if (cover) return cover;
  if (!slug) return image;
  if (slug === 'tazas-personalizadas-con-tu-foto-o-diseno') return '/tienda/taza.webp';
  const stamp = versions[slug];
  return stamp && image.includes(stamp + '_') ? '/tienda/' + stamp + '.webp' : image;
}
