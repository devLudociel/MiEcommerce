import { trackFBContact } from '../../lib/analytics/facebookPixel';
// src/components/analytics/CookieConsent.tsx
import { useEffect, useState } from 'react';
import { getAnalyticsConsent, setAnalyticsConsent } from '../../lib/analytics/consent';

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setVisible(getAnalyticsConsent() === 'unset');
    if (location.pathname.startsWith('/admin')) return;
    const onContact = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (link instanceof HTMLAnchorElement && ['wa.me', 'api.whatsapp.com', 'web.whatsapp.com'].includes(link.hostname)) {
        trackFBContact({ content_name: 'WhatsApp' });
      }
    };
    document.addEventListener('click', onContact, true);
    return () => document.removeEventListener('click', onContact, true);
  }, []);

  if (!visible) return null;

  return (
    <aside aria-label="Preferencias de cookies" className="ia-privacy">
      <p>
        Usamos cookies de análisis y publicidad para medir visitas y mejorar la tienda.{' '}
        <a href="/politica-cookies">Más información</a>
      </p>
      <div>
        {(['denied', 'granted'] as const).map((value) => (
          <button
            key={value}
            onClick={() => {
              setAnalyticsConsent(value);
              setVisible(false);
            }}
          >
            {value === 'granted' ? 'Aceptar' : 'Rechazar'}
          </button>
        ))}
      </div>
    </aside>
  );
}
