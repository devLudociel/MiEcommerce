import { miniSlug, miniExtras, editions } from '../miniyo';
import { styles } from '../miniPack';
import { workshopCategory } from '../workshopCatalog';
export type Item = {
  productionRoute?:string;
  productSlug?: string;
  productId?: string;
  quantity?: number;
  customization?: Record<string, unknown>;
};
export function profile(items: Item[]) {
  let key = '',
    label = '',
    count = 0;
  for (const item of items) {
    const slug = item.productSlug || item.productId || '';
    if ((!workshopCategory(slug)&&!item.productionRoute) || !Number.isInteger(item.quantity) || !(item.quantity! > 0))
      return null;
    let code = slug,
      title = slug.replaceAll('-', ' ');
    if (slug === miniSlug) {
      const c = item.customization;
      const edition = editions.find((e) => e.id === c?.option_tamano);
      const style = styles.find((s) => s.id === c?.option_estilo);
      if (
        !edition ||
        !style ||
        miniExtras.some((e) => c?.['option_' + e.id] && c['option_' + e.id] !== 'no')
      )
        return null;
      code = 'mini-' + edition.id + '-' + style.id;
      title = 'MINIYO ' + edition.name + ' · ' + style.name;
    }
    if (key && key !== code) return null;
    key = code;
    label = title;
    count += item.quantity!;
  }
  return count
    ? {
        key: key + '-' + count,
        label: label + ' × ' + count,
        count,
        resin: key.startsWith('mini-'),
      }
    : null;
}
