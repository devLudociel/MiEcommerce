import { it, expect } from 'vitest';
import { pendingPhotos } from './pendingPhotos';

const later = { customization: { designMode: 'send-later' } };

it('no pide nada cuando todos los artículos tienen su archivo', () => {
  const ready = { customization: { designMode: 'ready', uploadedImagePath: 'foto.jpg' } };
  expect(pendingPhotos({ id: 'P1', items: [ready, {}] })).toBeNull();
  expect(pendingPhotos({ id: 'P1' })).toBeNull();
});
it('prepara el WhatsApp con el pedido completo y las piezas que faltan', () => {
  const pending = pendingPhotos({
    id: 'ABCDEFGH123456',
    items: [{ name: 'MINIYO · Lucía', ...later }, { name: 'Taza' }, { name: 'Camiseta', ...later }],
  });
  expect(pending?.count).toBe(2);
  const text = new URL(pending!.url).searchParams.get('text');
  expect(pending!.url).toContain('https://wa.me/34645341452');
  expect(text).toContain('ABCDEFGH123456');
  expect(text).toContain('MINIYO · Lucía');
  expect(text).toContain('Camiseta');
  expect(text).not.toContain('Taza');
});
