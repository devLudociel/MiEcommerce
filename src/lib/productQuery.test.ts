import { describe, expect, it } from 'vitest';
import { matchesProductQuery, matchesProductTag } from './productQuery';
import { featuredProducts } from './featuredProducts';

describe('búsqueda de productos', () => {
  it.each([
    ['Camiseta de algodón', 'camisetas ALGODON'],
    ['Camisetas personalizadas', 'camiseta'],
    ['Álbum de fotos', 'fotos album'],
    ['Grabados con láser', 'laseres'],
    ['Tazas estampadas', 'taza estam'],
    ['Lápiz de madera', 'lápices'],
    ['Camisetas para grupos', '    '],
  ])('encuentra %s al buscar %s', (text, query) => {
    expect(matchesProductQuery(text, query)).toBe(true);
  });

  it('exige todos los términos significativos', () => {
    expect(matchesProductQuery('Camiseta azul', 'camiseta roja')).toBe(false);
  });

  it('permite encontrar los dos destacados por sus nombres habituales', () => {
    expect(matchesProductQuery('Mi figura', 'funko pop resina', featuredProducts[0].slug)).toBe(
      true
    );
    expect(matchesProductQuery('Algodón', 'Camiseta estampada', featuredProducts[1].slug)).toBe(
      true
    );
    expect(matchesProductQuery('Taza', 'Funko Pop')).toBe(false);
  });

  it('solo acepta la etiqueta entera, con independencia del plural o los acentos', () => {
    expect(matchesProductTag('camisetas', 'camiseta')).toBe(true);
    expect(matchesProductTag('corazón', 'corazones')).toBe(true);
    expect(matchesProductTag('camiseta infantil', 'camisetas')).toBe(false);
    expect(matchesProductTag('camisetas', 'cami')).toBe(false);
  });
});
