import {deliverySummary} from '../../lib/deliveryRates';
import { useState } from 'react';
import { Plus } from 'lucide-react';
const groups = [
  {
    title: 'Personalización',
    items: [
      [
        '¿Qué foto necesito para una figura?',
        'Elige una foto de frente, sin filtros y con buena luz. Otra de cuerpo entero nos ayuda a reproducir la ropa. Puedes personalizar cada figura del pack por separado.',
        '/categoria/figuras',
        'Ver figuras',
      ],
      [
        '¿Puedo enviar el diseño más tarde?',
        'En las figuras y las camisetas puedes elegir enviarlo después. Cuando lo tengas, contacta con el taller e indica la referencia del pedido.',
        '/contacto',
        'Contactar con el taller',
      ],
      [
        '¿Puedo mezclar tallas de camiseta?',
        'Sí. Elige el color y reparte las unidades entre las tallas. Para el descuento por cantidad se suman las prendas del mismo diseño. Antes de añadirlas verás el importe de cada talla.',
        '/categoria/textiles',
        'Ver textiles',
      ],
      [
        '¿Las gorras son bordadas?',
        'Usamos vinilo flock para dar relieve y tacto aterciopelado al diseño. Funcionan especialmente bien las iniciales y los logos de líneas anchas.',
        '/categoria/gorras',
        'Ver gorras',
      ],

    ],
  },
  {
    title: 'Precios y pedidos',
    items: [
      [
        '¿Cuánto cuesta una figura pintada a mano?',
        'MINIYO Esencial cuesta 44,90 €, Original 54,90 € y Premium 89,90 €. En el configurador puedes elegir el color de la caja y añadir un nombre y un mensaje corto.',
        '/categoria/figuras',
        'Elegir figura',
      ],

      [
        '¿Necesito una cuenta para comprar?',
        'Puedes comprar como invitado. Si tienes cuenta, consulta los pedidos asociados en tu historial. Si compras como invitado, abre el enlace privado de seguimiento que recibirás por correo. Si no lo encuentras, escríbenos con tu referencia.',
        '/contacto',
        'Hablar con el taller',
      ],
      [
        '¿Cómo puedo pagar?',
        'Al finalizar la compra puedes elegir tarjeta o Bizum. Con Bizum, empezamos a prepararlo cuando comprobamos el ingreso. Verás el total cuando completes el destino y elijas la entrega.',
        '/cart',
        'Revisar carrito',
      ],
    ],
  },
  {
    title: 'Entrega y seguimiento',
    items: [
      [
        '¿Cuánto tarda en estar listo?',
        'Fabricamos las camisetas en 3 días. Las figuras de resina necesitan un mínimo de 5 días. Suma el transporte a ese plazo. Para una fecha concreta, consúltanos antes de comprar.',
        '/contacto',
        'Consultar una fecha',
      ],
      [
        '¿Enviáis a todas las islas?',
        'Sí, enviamos a toda Canarias. '+deliverySummary+'. La urgencia solo afecta al transporte. El tiempo de fabricación se mantiene.',
        '/cart',
        'Ir al carrito',
      ],
      [
        '¿Dónde veo el seguimiento?',
        'En Mis pedidos, abre el detalle para ver el estado y los datos del transportista cuando estén disponibles. Si compraste como invitado, contacta con el taller con tu referencia.',
        '/account/orders',
        'Mis pedidos',
      ],
      [
        '¿Y si hay un problema con mi pedido?',
        'Guarda la referencia y, si hay daños, haz una foto del producto y del embalaje. Escríbenos para que podamos revisarlo.',
        '/devoluciones',
        'Consultar devoluciones',
      ],
    ],
  },
];
const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
export default function FAQComponent() {
  const [q, setQ] = useState('');
  const visible = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((row) =>
        clean(g.title + ' ' + row.join(' ')).includes(clean(q.trim()))
      ),
    }))
    .filter((g) => g.items.length);
  return (
    <>
      <div className="help-title">
        <h1>
          Preguntas frecuentes<span>.</span>
        </h1>
        <input
          type="search"
          aria-label="Buscar en preguntas frecuentes"
          placeholder="Busca por talla, envío, foto…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {visible.map((g) => (
        <section className="help-group" key={g.title}>
          <h2>{g.title}</h2>
          <div>
            {g.items.map(([question, answer, url, label]) => (
              <details key={question}>
                <summary>
                  {question}
                  <Plus size={20} />
                </summary>
                <p>{answer}</p>
                <a href={url}>{label} →</a>
              </details>
            ))}
          </div>
        </section>
      ))}
      {!visible.length && (
        <p role="status">
          No encontramos esa pregunta. <button onClick={() => setQ('')}>Ver todas</button>
        </p>
      )}
      <a className="ia-cta" href="/contacto">
        Preguntar al taller →
      </a>
    </>
  );
}
