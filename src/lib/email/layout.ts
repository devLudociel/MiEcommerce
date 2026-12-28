const shop = 'https://imprimearte.es';
export const trackingSlot = '<!--imprimearte-seguimiento-->';
export function text(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
export const button = (href: string, label: string) =>
  `<div style="text-align:center;margin:20px 0 12px"><a href="${text(href)}" style="display:inline-block;background:#41153e;color:#fff;text-decoration:none;padding:14px 22px;border-radius:28px;font:bold 16px/22px Arial,sans-serif">${text(label)}</a></div>`;
export const panel = (content: string) =>
  `<div style="background:#f6f1fc;border:1px solid #e8dcf5;border-radius:16px;padding:18px;margin:18px 0;color:#361733">${content}</div>`;
export const row = (label: string, value: string) =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:6px 6px 6px 0;font-size:15px">${text(label)}</td><td align="right" style="padding:6px 0;font-size:16px;font-weight:bold">${text(value)}</td></tr></table>`;

export function layout(title: string, content: string, id?: string) {
  const ref = id ? 'Pedido #' + text(id.slice(0, 8)) : 'Desde el taller';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${text(title)}</title></head>
<body style="margin:0;background:#f7f5fa;color:#19181d;font:16px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f7f5fa"><tr><td align="center" style="padding:18px 8px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:560px;border-radius:22px;border:1px solid #ebe6f0;text-align:left;table-layout:fixed">
<tr><td style="padding:22px 22px 18px;border-bottom:1px solid #eee9f2">
<a href="${shop}" style="color:#19181d;font:bold 23px Arial,sans-serif;text-decoration:none;letter-spacing:-1px"><img alt="" src="${shop}/logoFac.png" width="32" height="32" style="vertical-align:middle;border:0;margin-right:8px">ImprimeArte</a></td></tr>
<tr><td style="padding:24px 22px;font:16px/1.5 Arial,sans-serif;overflow-wrap:anywhere;word-break:break-word">
<span style="background:#ffea94;color:#31182f;border-radius:20px;font:bold 13px/28px Arial;padding:6px 12px">${ref}</span>
<h1 style="font:bold 28px/1.12 Arial,sans-serif;letter-spacing:-.8px;color:#351531;margin:16px 0">${text(title)}</h1>
${content}
${id ? trackingSlot : ''}
</td></tr>
<tr><td align="center" style="background:#21162e;color:#fff;border-radius:0 0 21px 21px;padding:20px 12px;font:14px/1.6 Arial,sans-serif">
<strong>ImprimeArte · La Palma</strong><br>
<a href="https://wa.me/34645341452" style="color:#ffea94">WhatsApp</a> &nbsp;·&nbsp; <a href="mailto:info@imprimearte.es" style="color:white">info@imprimearte.es</a>
</td></tr></table></td></tr></table></body></html>`;
}

export function readyTemplate(id: string, pickup: boolean) {
  const title = pickup
    ? 'Tu pedido está listo para recoger'
    : 'Tu pedido está preparado para el envío';
  const content = pickup
    ? 'Ya hemos terminado todas las piezas. Escríbenos para acordar cuándo pasar por el taller.' +
      button(
        'https://wa.me/34645341452?text=' +
          encodeURIComponent('Hola, quiero acordar la recogida de mi pedido #' + id.slice(0, 8)),
        'Acordar la recogida'
      )
    : 'Ya hemos terminado todas las piezas de tu pedido. En cuanto el paquete salga del taller, te enviaremos el localizador por correo.';
  return {
    title,
    subject: 'ImprimeArte · ' + title + ' #' + id.slice(0, 8),
    html: layout(title, content, id),
  };
}
