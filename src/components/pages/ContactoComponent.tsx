import { useState, useEffect } from 'react';
import { Mail, ArrowUpRight } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import {
  DEFAULT_CONTACT_INFO,
  getContactInfoWithDefaults,
  getWhatsAppUrl,
} from '../../lib/contactInfo';
import {usePublicCatalog} from '../hooks/usePublicCatalog';

export default function ContactoComponent() {
  const {sections:workshopCategories}=usePublicCatalog();
  const [contact, setContact] = useState(DEFAULT_CONTACT_INFO);
  const [topic, setTopic] = useState('Presupuesto');
  const [note, setNote] = useState('');
  useEffect(() => {
    getContactInfoWithDefaults()
      .then(setContact)
      .catch(() => {});
  }, []);
  const message =
    '¡Hola, ImprimeArte! ' +
    (topic === 'Mi pedido'
      ? 'Quería consultar el estado de mi pedido.'
      : topic === 'Presupuesto'
        ? 'Me gustaría pedir un presupuesto.'
        : 'Me interesa la sección de ' + topic + '.') +
    ' ' +
    note.trim();
  return (
    <div className="help-contact">
      <div>
        <h1>
          Habla con el taller<span>.</span>
        </h1>
        <p>
          Estamos en {contact.city}, {contact.province}. Hacemos envíos a toda Canarias.
        </p>
        <a href={'tel:' + contact.phone}>{contact.phoneDisplay}</a>
        <a href={'mailto:' + contact.email}>{contact.email}</a>
        <img
          src="/tienda/encargo-moto-600.webp"
          alt="Encargo de una figura con moto, foto retocada con IA"
          width="600"
          height="600"
        />
      </div>
      <section>
        <h2>¿Qué tienes en mente?</h2>
        <label>
          Motivo de la consulta
          <select value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option>Presupuesto</option>
            <option>Mi pedido</option>
            {workshopCategories.map((c) => (
              <option key={c.slug}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          {topic === 'Mi pedido' ? 'Referencia del pedido y consulta' : 'Cuéntanos tu idea'}
          <textarea
            value={note}
            maxLength={700}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              topic === 'Mi pedido'
                ? 'Indica la referencia de tu confirmación.'
                : 'Por ejemplo, 12 camisetas con nuestro logo para una celebración en Tenerife el 20 de mayo.'
            }
            rows={5}
          />
        </label>
        <p>Elige dónde abrir el mensaje. Podrás revisarlo y añadir fotos antes de enviarlo.</p>
        <a
          className="ia-cta"
          href={getWhatsAppUrl(contact.whatsapp, message)}
          target="_blank"
          rel="noreferrer"
        >
          <FaWhatsapp size={20} />
          Abrir WhatsApp
        </a>
        <a
          className="help-mail"
          href={
            'mailto:' +
            contact.email +
            '?subject=' +
            encodeURIComponent(topic) +
            '&body=' +
            encodeURIComponent(message)
          }
        >
          <Mail size={18} />
          Abrir mi correo
        </a>
        <a
          className="help-track"
          href={topic === 'Mi pedido' ? '/account/orders' : '/presupuesto-uniformes'}
        >
          {topic === 'Mi pedido' ? 'Ver mis pedidos' : 'Presupuesto para empresas y grupos'}{' '}
          <ArrowUpRight size={17} />
        </a>
      </section>
    </div>
  );
}
