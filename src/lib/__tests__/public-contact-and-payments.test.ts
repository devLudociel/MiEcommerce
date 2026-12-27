import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STATIC_SYSTEM_PROMPT } from '../chatbot-prompt';
import { newCouponCampaignTemplate } from '../campaignEmailTemplates';
import { newsletterWelcomeTemplate } from '../emailTemplates';

const read = (path: string) => readFileSync(path, 'utf8');

// Dominios que no existen: un correo o un enlace a ellos se pierde.
const deadDomains = /imprimeartes?\.com/i;
const retiredPayments = /paypal|contra ?reembolso|transferencia bancaria|tarjeta o transferencia/i;

const publicTexts = [
  'src/pages/como-funciona.astro',
  'src/components/sections/HowItWorks.tsx',
  'src/components/pages/FAQComponent.tsx',
  'src/components/pages/TerminosCondicionesComponent.tsx',
  'src/components/pages/PoliticaPrivacidadComponent.tsx',
  'src/components/support/ChatWidget.tsx',
  'src/lib/faqs.ts',
];

describe('contacto y formas de pago que ve el cliente', () => {
  it.each(publicTexts)('%s no ofrece pagos retirados ni dominios que no existen', (path) => {
    expect(read(path)).not.toMatch(retiredPayments);
    expect(read(path)).not.toMatch(deadDomains);
  });

  it.each(publicTexts)('%s menciona Bizum', (path) => {
    expect(read(path)).toMatch(/bizum/i);
  });

  it('el asistente da el correo real y ofrece tarjeta y Bizum', () => {
    expect(STATIC_SYSTEM_PROMPT).toContain('info@imprimearte.es');
    expect(STATIC_SYSTEM_PROMPT).toMatch(/tarjeta.*bizum/i);
    expect(STATIC_SYSTEM_PROMPT).not.toMatch(deadDomains);
  });

  it('los correos enlazan a la tienda real y permiten darse de baja', () => {
    const welcome = newsletterWelcomeTemplate('laura@example.com').html;
    const coupon = newCouponCampaignTemplate({
      couponCode: 'PRUEBA',
      discountValue: '10%',
      expiryDate: '31/12/2030',
    }).html;

    for (const html of [welcome, coupon]) {
      expect(html).not.toMatch(deadDomains);
      expect(html).toContain('href="https://imprimearte.es"');
    }
    expect(welcome).toContain(
      'href="mailto:info@imprimearte.es?subject=Baja%20del%20bolet%C3%ADn"'
    );
  });
});
