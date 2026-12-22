import { askWorkshop, featuredProducts } from './featuredProducts';

export const figureSlug = featuredProducts[0].slug;
export const commissions = [
  {
    id: 'novios',
    title: 'El día de la boda',
    alt: 'Pareja de novios con un perro entre ambos',
    detail: 'El ramo, la corbata azul y un invitado de cuatro patas.',
    request: 'una pareja de novios con su perro',
  },
  {
    id: 'mascota',
    title: 'Siempre juntos',
    alt: 'Figura de una chica con su perrito en brazos',
    detail: 'Hasta la pequeña placa con forma de hueso del collar.',
    request: 'una persona con su mascota en brazos',
  },
  {
    id: 'moto',
    title: 'Pasión por las motos',
    alt: 'Figura con casco rojo y negro sobre una moto en miniatura',
    detail: 'Un casco con sus colores y una réplica de su moto.',
    request: 'un motorista con su moto',
  },
].map((item) => ({
  ...item,
  src: '/tienda/encargo-' + item.id + '-1200.webp',
  thumb: '/tienda/encargo-' + item.id + '-600.webp',
}));
export const figurePhoto = (url?: string) => commissions.find((p) => p.src === url);
export function commissionLink(src?: string) {
  const item = figurePhoto(src);
  return item
    ? askWorkshop(
        '¡Hola! Me gustaría pedir presupuesto para una figura especial. Me inspira el ejemplo «' +
          item.title +
          '», de ' +
          item.request +
          '. ¿Qué fotos y detalles necesitáis?'
      )
    : '';
}
