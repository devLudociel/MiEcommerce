import { describe, expect, it } from 'vitest';
import { generateCustomizationSummary, generateDesignPreviewHTML } from './designPreview';

describe('Personalización en correos de pedido', () => {
  it('conserva los diseños del configurador sin campos anidados', () => {
    const design = { designMode: 'send-later' };
    expect(generateCustomizationSummary(design)).toContain('diseño pendiente de envío');
    expect(generateDesignPreviewHTML('MINIYO', design)).toBe('');
  });

  it('distingue fotos válidas, opciones y campos vacíos', () => {
    const design = { fields: {
      photo: { label: 'Foto', type: 'image-upload', value: { url: 'https://example.test/1.jpg' } },
      empty: { label: 'Foto extra', type: 'image-upload', value: null },
      color: { label: 'Color', type: 'color', value: { hex: '#2563eb', name: 'Azul' } },
    }};
    expect(generateCustomizationSummary(design)).toBe('1 imagen, 1 opción');
    const html = generateDesignPreviewHTML('MINIYO', design);
    expect(html).toContain('https://example.test/1.jpg');
    expect(html).toContain('Azul');
  });

  it('tolera campos heredados incompletos sin interrumpir el correo', () => {
    const design = { fields: { photo: null } };
    expect(generateDesignPreviewHTML('MINIYO', design)).toBe('');
    expect(generateCustomizationSummary(design)).toBe('');
  });
});
