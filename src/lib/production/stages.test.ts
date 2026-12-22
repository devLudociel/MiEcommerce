import { it, expect } from 'vitest';
import { routeFor, stageUpdate, whatsappPhone, currentStage } from './stages';
it('selecciona la fabricación de cada producto', () => {
  for (const [name, phase] of Object.entries({
    MINIYO: 'cure',
    Camiseta: 'press',
    Sudadera: 'dtf',
    Talega: 'press',
    Gorra: 'cut',
    Taza: 'mug',
    Otro: 'make',
  }))
    expect(routeFor({ name })).toContain(phase);
});
it('no fabrica sin aprobación y reinicia al pedir cambios', () => {
  const piece = { name: 'MINIYO' };
  expect(stageUpdate(piece, 'model', 'now')).toBeNull();
  expect(stageUpdate(piece, 'ready', 'now')).toBeNull();
  const approved = { ...piece, ...stageUpdate(piece, 'approved', 'now') };
  expect(stageUpdate(approved, 'mug', 'now')).toBeNull();
  expect(stageUpdate(approved, 'paint', 'later')).toMatchObject({
    approvedAt: 'now',
    productionStatus: 'in_production',
  });
  expect(stageUpdate(approved, 'waiting', 'later')).toMatchObject({
    approvedAt: null,
    approvedImage: null,
  });
  expect(currentStage({ productionStatus: 'ready' })).toBe('ready');
});
it('prepara WhatsApp con teléfonos nacionales e internacionales', () => {
  expect(whatsappPhone('612 345 678')).toBe('34612345678');
  expect(whatsappPhone('+34 612345678')).toBe('34612345678');
  expect(whatsappPhone('00 44 7777 111222')).toBe('447777111222');
  expect(whatsappPhone('sin teléfono')).toBe('');
});
