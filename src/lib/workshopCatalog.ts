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

export type Publication = 'draft' | 'hidden' | 'published';
export type CatalogFields = {
  publication?: Publication;
  shopSection?: string;
  sectionName?: string;
  productionRoute?: string;
};
export function catalogSlug(name: string) {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
export function assignedSection(input: unknown) {
  const p = input as CatalogFields & { slug?: string };
  if (!p?.shopSection) return workshopCategory(p?.slug);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.shopSection)) return;
  return (
    workshopCategories.find((c) => c.slug === p.shopSection) ??
    (typeof p.sectionName === 'string' && p.sectionName.trim()
      ? { slug: p.shopSection, name: p.sectionName.trim(), products: [] as string[] }
      : undefined)
  );
}
// Legacy records must stay on the original allowlist until individually published.
export function publishedSection(input: unknown) {
  const p = input as CatalogFields & { slug?: string; active?: boolean };
  if (!p?.slug || p.active !== true) return;
  if (p.publication === undefined) return workshopCategory(p.slug);
  if (p.publication === 'published' && p.shopSection) return assignedSection(p);
  return undefined;
}
export function catalogSections(rows: unknown[], admin = false) {
  const sections = new Map(workshopCategories.map((c) => [c.slug, c]));
  for (const row of rows) {
    const c = admin ? assignedSection(row) : publishedSection(row);
    if (c) sections.set(c.slug, c);
  }
  return [...sections.values()];
}

export function routeForProduct(row: unknown) {
  const p = row as CatalogFields;
  const category = p.productionRoute || assignedSection(row)?.slug || '';
  if (['talegas', 'sudaderas'].includes(category)) return 'textiles';
  return ['figuras', 'textiles', 'gorras', 'tazas'].includes(category) ? category : 'otros';
}

export function publicCatalog(rows: Record<string, unknown>[]) {
  const visible = rows.filter((p) => publishedSection(p));
  const products = visible.map((p) => ({
    slug: String(p.slug),
    name: shopName(String(p.slug)) || String(p.name || p.slug),
    productionRoute: routeForProduct(p),
  }));
  const sections = catalogSections(visible).filter((c) =>
    visible.some((p) => publishedSection(p)?.slug === c.slug)
  );
  return { sections, products };
}
