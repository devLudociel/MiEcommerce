import { featuredProducts } from './featuredProducts';

const aliases: ReadonlyMap<string, string> = new Map([
  [featuredProducts[0].slug, 'funko pop figuras resina'],
  [featuredProducts[1].slug, 'camisetas estampadas'],
]);

function words(value: string): string[] {
  return (
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/[a-z0-9]+/g) ?? []
  );
}

// Normalizar palabras completas evita que la etiqueta «té» coincida con «textil».
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ces')) return word.slice(0, -3) + 'z';
  if (/(?:[lrnd])es$/.test(word)) return word.slice(0, -2);
  return word.replace(/[aeiou]s$/, (suffix) => suffix[0]!);
}

export function matchesProductTag(tag: string, target: string): boolean {
  const key = (value: string) => words(value).map(singular).join(' ');
  return key(tag) === key(target);
}

export function matchesProductQuery(text: string, query: string, slug?: string): boolean {
  const terms = words(query);
  if (!terms.length) return !query.trim();
  const tokens = words([text, slug, aliases.get(slug ?? '')].join(' '));
  return terms.every((term) => {
    const key = singular(term);
    return tokens.some(
      (token) =>
        token === term || singular(token) === key || (term.length > 2 && token.startsWith(term))
    );
  });
}
