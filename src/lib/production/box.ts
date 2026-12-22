// Coordenadas en píxeles de FunkoBoxEditable2.psd a 300 ppp.
// Contorno y ventana trazados sobre la capa alfa. Pliegues según las capas de guía.
export const sheet = { w: 4954, h: 4401, dpi: 300 };
export const mm = (pixels: number) => (pixels * 25.4) / sheet.dpi;
export const outline =
  'M 62 973 H1019 V1265 H1041 V120 Q1041 3 1164 3 H2269 Q2388 3 2388 120 V1265 H2411 V973 H3368 V1195 L3427 1265 H4773 L4952 1315 V3085 L4773 3132 H3427 L3368 3202 V3425 H2411 V3132 H2388 V4280 Q2388 4398 2269 4398 H1164 Q1041 4398 1041 4280 V3132 H1019 V3425 H62 V3202 L4 3132 V1265 L62 1195 Z';
export const pane =
  'M1334 1727 Q1480 1719 1559 1626 H3142 V2783 H1403 L1380 2766 Q1573 2741 1606 2543 C1696 2505 1696 2373 1606 2323 C1587 2110 1515 2037 1334 2024 Z';
export const folds =
  'M4 1265H1019 M4 3132H1019 M1041 1265H2388 M1041 3132H2388 M2411 1265H3427 M2411 3132H3427 M1161 240H2268 M1161 4164H2268 M1041 1265V3132 M2388 1265V1626 M2388 2783V3132 M3427 1265V3132 M4773 1265V3132';
export const inks = [
  { name: 'Lavanda', main: '#cbb3fc', text: '#421537', accent: '#7540bd' },
  { name: 'Coral', main: '#ff653e', text: '#36112b', accent: '#912045' },
  { name: 'Berenjena', main: '#501339', text: '#fff4dc', accent: '#ac5191' },
  { name: 'Azul', main: '#1E88E5', text: '#fffaf1', accent: '#142c70' },
  { name: 'Verde', main: '#43A047', text: '#fff9eb', accent: '#153a40' },
  { name: 'Rojo', main: '#E53935', text: '#fff', accent: '#82132c' },
  { name: 'Rosa', main: '#E91E63', text: '#fff', accent: '#9e1744' },
  { name: 'Fucsia', main: '#D81B60', text: '#fff', accent: '#83113e' },
  { name: 'Naranja', main: '#FB8C00', text: '#411330', accent: '#bb4111' },
  { name: 'Amarillo', main: '#FDD835', text: '#411330', accent: '#ec961c' },
  { name: 'Verde menta', main: '#80CBC4', text: '#153a40', accent: '#22726a' },
  { name: 'Turquesa', main: '#00BCD4', text: '#132743', accent: '#125e8d' },
  { name: 'Azul claro', main: '#42A5F5', text: '#152448', accent: '#194f9a' },
  { name: 'Azul marino', main: '#1A237E', text: '#fff', accent: '#11184c' },
  { name: 'Púrpura', main: '#8E24AA', text: '#fff', accent: '#531e70' },
  { name: 'Lila', main: '#CE93D8', text: '#421537', accent: '#8b4294' },
  { name: 'Gris', main: '#757575', text: '#fff', accent: '#383838' },
  { name: 'Negro', main: '#212121', text: '#fff', accent: '#4c4a4b' },
  { name: 'Blanco', main: '#FFFFFF', text: '#421537', accent: '#e3cff9' },
];
export function boxFile(name: string, version: string) {
  return (
    'MINIYO-' +
    version +
    '-' +
    (name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'caja')
  );
}
export async function exportBox(el: SVGSVGElement, kind: 'pdf' | 'svg' | 'cut', guides: boolean) {
  const svg = el.cloneNode(true) as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 4954 4401');
  svg.setAttribute('width', mm(sheet.w) + 'mm');
  svg.setAttribute('height', mm(sheet.h) + 'mm');
  svg.querySelector('#my-view')?.remove();
  svg.querySelector('[data-preview]')?.removeAttribute('clip-path');
  if (kind === 'cut') svg.querySelector('[data-art]')?.remove();
  if (!guides && kind !== 'cut') svg.querySelector('[data-guides]')?.remove();
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], {
    type: 'image/svg+xml;charset=utf-8',
  });
  if (kind !== 'pdf') return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = sheet.w;
    canvas.height = sheet.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, sheet.w, sheet.h);
    ctx.drawImage(image, 0, 0, sheet.w, sheet.h);
    const data = canvas.toDataURL('image/jpeg', 0.98);
    if (!data.startsWith('data:image/jpeg')) throw Error();
    const pdf = (await import('pdfmake/build/pdfmake')).default;
    const width = (sheet.w * 72) / sheet.dpi,
      height = (sheet.h * 72) / sheet.dpi;
    return await new Promise<Blob>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error()), 20000);
      pdf
        .createPdf({
          pageSize: { width, height },
          pageMargins: 0,
          content: [{ image: data, absolutePosition: { x: 0, y: 0 }, width, height }],
        })
        .getBlob((file: Blob) => {
          clearTimeout(timer);
          resolve(file);
        });
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
