export const miniSlug = 'figuras-personalizadas-3d';
export const editions = [
  {
    id: 'esencial',
    name: 'Esencial',
    cm: 9,
    price: 44.9,
    detail: 'Pelo liso, ropa de colores planos y base estándar. Sin accesorios.',
  },
  {
    id: 'original',
    name: 'Original',
    cm: 11,
    price: 54.9,
    detail: 'Mechones grandes, ropa con detalles, un accesorio sencillo y base con nombre.',
  },
  {
    id: 'premium',
    name: 'Premium',
    cm: 14,
    price: 89.9,
    detail:
      'Cabello con degradados, sombras, ropa detallada, hasta dos accesorios y base personalizada.',
  },
] as const;
export const editionFor = (value?: string | null) =>
  editions.find((e) => e.id === value) ?? editions[1];
export const miniPhotos = [
  '/tienda/mini-01-Estilos.webp',
  '/tienda/miniyo-attitude-frente.webp',
  '/tienda/miniyo-cajas.webp',
  '/tienda/miniyo-bases.webp',
  '/tienda/mini-06-Parejas.webp',
  '/tienda/mini-07-Familias.webp',
];
export const views = ['Estilos', 'Tamaños', 'Cajas', 'Bases', 'Parejas', 'Familias'];
export const miniExtras = [
  { id: 'mascota', label: 'Mascota', price: 15 },
  { id: 'bebe', label: 'Bebé en brazos', price: 20 },
  { id: 'tarjeta', label: 'Tarjeta con dedicatoria', price: 3.9 },
  { id: 'envoltorio', label: 'Envoltorio de regalo', price: 4.9 },
  { id: 'paisaje', label: 'Base temática en lugar de la incluida', price: 12 },
];
