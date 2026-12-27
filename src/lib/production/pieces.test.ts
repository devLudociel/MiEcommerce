import { it, expect } from 'vitest';
import { material, piece, suggested } from './pieces';
import { miniSlug } from '../miniyo';
it('sums individual materials and leaves pet weight open', () => {
  const s = suggested([
    {
      productSlug: miniSlug,
      quantity: 1,
      customization: { option_tamano: 'original', option_mascota: 'si' },
    },
  ]);
  expect(s.lines.length).toBe(2);
  expect(material(s)).toBe('');
  s.lines[1]!.grams = '20';
  expect(material(s)).toBe('3.50');
  s.lines.pop();
  expect(material(s)).toBe('2.80');
  s.lines[0]!.qty = '3';
  expect(material(s)).toBe('8.40');
  s.lines.push(piece('Taza', '0', '2', '3,50'));
  expect(material(s)).toBe('15.40');
  s.lines[0]!.qty = '0';
  expect(material(s)).toBe('');
});
