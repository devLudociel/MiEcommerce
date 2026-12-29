import {usePublicCatalog} from '../hooks/usePublicCatalog';
import { useState, useEffect, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  DEFAULT_CONTACT_INFO,
  getContactInfoWithDefaults,
  getWhatsAppUrl,
} from '../../lib/contactInfo';

export default function Footer() {
  const {sections:workshopCategories}=usePublicCatalog();
  const [contact, setContact] = useState(DEFAULT_CONTACT_INFO);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    getContactInfoWithDefaults()
      .then(setContact)
      .catch(() => {});
  }, []);
  async function subscribe(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const email = String(new FormData(form).get('email')).trim();
    setSaving(true);
    try {
      const response = await fetch('/api/subscribe-newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source: 'footer' }),
      });
      if (!response.ok) throw Error();
      form.reset();
      setMessage('Gracias por suscribirte.');
    } catch {
      setMessage('No se pudo completar la suscripción. Inténtalo más tarde.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <footer className="ia-foot">
      <div className="ia-wrap">
        <div className="ia-foot-main">
          <div>
            <a href="/" className="ia-logo">
              <img src="/logoFac.png" alt="" width="40" height="40" />
              ImprimeArte
            </a>
            <p>Los Llanos de Aridane, La Palma</p>
            <a
              href={getWhatsAppUrl(contact.whatsapp, 'Hola, tengo una consulta sobre un producto.')}
            >
              WhatsApp · {contact.phoneDisplay}
            </a>
            <a href={'mailto:' + contact.email}>{contact.email}</a>
            {contact.socialLinks
              .filter((s) => s.active && s.url && /^https:\/\//.test(s.url))
              .map((s) => (
                <a key={s.id} href={s.url} target="_blank" rel="noreferrer">
                  {s.platform}
                </a>
              ))}
          </div>
          <div>
            <h3>Tienda</h3>
            <a href="/productos">Catálogo</a>
            {workshopCategories.map(c=><a key={c.slug} href={"/categoria/"+c.slug}>{c.name}</a>)}
            <a href="/presupuesto-uniformes">Pedir presupuesto</a>
          </div>
          <div>
            <h3>Ayuda</h3>
            <a href="/account/orders">Mis pedidos</a>
            <a href="/faq">Preguntas frecuentes</a>
            <a href="/contacto">Contacto</a>
            <a href="/sobre-nosotros">El taller</a>
            <a href="/galeria">Trabajos reales</a>
            <a href="/blog">Blog</a>
          </div>
          <div>
            <h3>Ideas para regalar</h3>
            <p>Recibe novedades y ofertas del taller por correo.</p>
            <form onSubmit={subscribe}>
              <input
                type="email"
                placeholder="Tu correo electrónico"
                name="email"
                aria-label="Tu correo electrónico"
                autoComplete="email"
                required
              />
              <button aria-label="Suscribirme" disabled={saving}>
                <ArrowRight size={20} />
              </button>
            </form>
            <small role="status">{message}</small>
          </div>
        </div>
        <div className="ia-bottom">
          <span>© {new Date().getFullYear()} ImprimeArte</span>
          <a href="/politica-privacidad">Privacidad</a>
          <a href="/terminos-condiciones">Condiciones</a>
          <a href="/politica-cookies">Cookies</a>
          <a href="/devoluciones">Devoluciones</a>
        </div>
      </div>
    </footer>
  );
}
