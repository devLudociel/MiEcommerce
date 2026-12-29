import { workshopCategory } from '../workshopCatalog';
export const steps = {
  pending: 'Pendiente de diseño',
  design: 'Preparando diseño',
  waiting: 'Esperando aprobación',
  approved: 'Diseño aprobado',
  model: 'Modelado 3D',
  print: 'Impresión 3D',
  cure: 'Lavado y curado',
  paint: 'Pintura y acabado',
  dtf: 'Impresión DTF',
  press: 'Planchado textil',
  cut: 'Corte de vinilo',
  cap: 'Aplicación en gorra',
  transfer: 'Impresión para sublimar',
  mug: 'Sublimación de taza',
  make: 'En fabricación',
  check: 'Control de calidad',
  pack: 'Empaquetado',
  ready: 'Listo',
};
export type Stage = keyof typeof steps;
export type Piece = {
  productionRoute?:string;
  name?: string;
  productName?: string;
  productSlug?: string;
  productionStage?: string;
  productionStatus?: string;
  approvedAt?: string | null;
  approvedImage?: string | null;
};
export function routeFor(item: Piece) {
  const name = item.name || item.productName || '';
  const cat = item.productionRoute || workshopCategory(item.productSlug)?.slug;
  const kind =
    cat ||
    (/miniyo|mini yo|figura|funko|pop cl.sico/i.test(name)
      ? 'figuras'
      : /gorra/i.test(name)
        ? 'gorras'
        : /taza/i.test(name)
          ? 'tazas'
          : /camiseta|sudadera|talega|tote ?bag/i.test(name)
            ? 'textiles'
            : 'otros');
  const production: Stage[] =
    kind === 'figuras'
      ? ['model', 'print', 'cure', 'paint']
      : kind === 'gorras'
        ? ['cut', 'cap']
        : kind === 'tazas'
          ? ['transfer', 'mug']
          : kind === 'otros'
            ? ['make']
            : ['dtf', 'press'];
  const path: Stage[] = [
    'pending',
    'design',
    'waiting',
    'approved',
    ...production,
    'check',
    'pack',
    'ready',
  ];
  return path;
}
export function currentStage(item: Piece): Stage {
  if (item.productionStatus === 'ready' || item.productionStatus === 'shipped') return 'ready';
  if (routeFor(item).includes(item.productionStage as Stage)) return item.productionStage as Stage;
  return item.productionStatus === 'in_production' ? 'design' : 'pending';
}
export function stageStatus(s: Stage) {
  return s === 'ready' ? 'ready' : s === 'pending' ? 'pending' : 'in_production';
}
export function stageUpdate(item: Piece, next: string, now: string) {
  const stage = next as Stage;
  const route = routeFor(item);
  if (!route.includes(stage)) return null;
  const before = currentStage(item);
  if (before === stage) return { productionStatus: stageStatus(stage) };
  const pre = route.indexOf(stage) < route.indexOf('approved');
  if (!pre && stage !== 'approved' && !item.approvedAt) return null;
  return {
    productionStage: stage,
    productionStatus: stageStatus(stage),
    approvedAt: pre ? null : stage === 'approved' ? now : item.approvedAt,
    ...(pre ? { approvedImage: null } : {}),
  };
}
export function whatsappPhone(raw: string) {
  const value = raw.trim();
  if (!/^[+\d ().-]+$/.test(value)) return '';
  const digits = value.replace(/\D/g, '').replace(/^00/, '');
  if (!/^(\+|00)/.test(value) && /^[6789]\d{8}$/.test(digits)) return '34' + digits;
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : '';
}
export function drafts(product: string, person: string, figure: boolean) {
  const greeting = '¡Hola' + (person ? ' ' + person : '') + '! 😊 Soy de ImprimeArte. ';
  return {
    photos:
      greeting +
      'Para preparar ' +
      product +
      ', ¿me puedes enviar ' +
      (figure
        ? 'una foto de frente con buena luz y otra de cuerpo entero donde se vea bien la ropa?'
        : 'la foto o el diseño en la mejor calidad que tengas?'),
    proposal:
      greeting +
      'Te paso la propuesta de ' +
      product +
      '. ¿Te gusta así o quieres ajustar algún detalle? Espero tu aprobación para empezar a fabricar.',
    approved:
      greeting +
      '¡Gracias por aprobar el diseño de ' +
      product +
      '! Ya podemos pasar a producción.',
    ready: greeting + '¡Ya hemos terminado ' + product + '! Te escribo para coordinar la entrega.',
  };
}
