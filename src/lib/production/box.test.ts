import { it, expect } from 'vitest';
import { mm, sheet, boxFile } from './box';
import { toJobs } from './board';
it('conserva el tamaño físico de la plantilla del taller', () => {
  expect(mm(sheet.w)).toBeCloseTo(419.439, 3);
  expect(mm(sheet.h)).toBeCloseTo(372.618, 3);
  expect(boxFile('Lucía / Tomás', 'original')).toBe('MINIYO-original-Lucia-Tomas');
});
it('incluye solo los datos de caja necesarios para las figuras', () => {
  const customization = {
    option_nombre_caja: 'Eva',
    option_estilo: 'portrait',
    option_tamano: 'premium',
    option_color_caja_label: 'Lila',
    option_mensaje_caja: 'Feliz día',
    uploadedImage: 'privado',
  };
  const [figure, other] = toJobs('a', '1', {
    items: [
      { productionMachine: 'resin', customization },
      { productionMachine: 'dtf', customization },
    ],
  });
  expect(figure?.box).toEqual({
    name: 'Eva',
    style: 'portrait',
    version: 'premium',
    color: 'Lila',
    message: 'Feliz día',
  });
  expect(other?.box).toBeUndefined();
});
