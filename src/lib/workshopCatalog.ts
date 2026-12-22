export const workshopCategories = [
  { slug: 'figuras', name: 'Figuras MINIYO', products: ['figuras-personalizadas-3d'] },
  {
    slug: 'textiles',
    name: 'Camisetas',
    products: ['camiseta-personalizada-100-algodon-disena-la-tuya'],
  },
  {
    slug: 'sudaderas',
    name: 'Sudaderas',
    products: [
      'sudadera-raglan-personalizada-disena-la-tuya',
      'sudadera-personalizada-con-capucha-disena-la-tuya',
    ],
  },
  { slug: 'talegas', name: 'Talegas', products: ['totebag-personalizada-algodon'] },
  { slug: 'gorras', name: 'Gorras 3D', products: ['gorra-personalizada-con-tu-logo-o-diseno'] },
  {
    slug: 'tazas',
    name: 'Tazas',
    products: [
      'tazas-personalizadas-con-tu-foto-o-diseno',
      'taza-magica-personalizada-sorprende-con-tu-foto',
    ],
  },
];
export function shopName(slug?: string) {
  return slug === 'totebag-personalizada-algodon' ? 'Talega personalizada de algodón' : undefined;
}
// Las condiciones de la tarifa aún hacen referencia al bordado. Filtrar solo en la interfaz.
export function offeredPrint(value: { id: string; label: string }) {
  return !/bordado/i.test(value.id + ' ' + value.label);
}
export const treatsSlug = 'chuches-personalizadas';
export const treatsDescription =
  'Chocolatinas Tirma, Pringles pequeñas y papas de bolsa personalizadas para celebraciones.';
export const workshopCategory = (slug?: string) =>
  slug ? workshopCategories.find((c) => c.products.includes(slug)) : undefined;
export function workshopText(text: string, slug?: string) {
  if (slug === treatsSlug) return treatsDescription;
  if (slug === 'gorra-personalizada-con-tu-logo-o-diseno')
    return 'Personaliza tu gorra con vinilo flock en relieve 3D. Elige un nombre, iniciales o tu logo.';
  return text.replace(/(?:\s+(?:o|y)|[,/])?\s*\bbordad[oa]s?\b/gi, '').trim();
}
