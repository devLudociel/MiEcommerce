import { useState } from 'react';
import { material, piece, type Sheet } from '../../lib/production/pieces';
import { fields, keys, valid, breakdown, type Costs } from '../../lib/production/finance';
import { parse } from '../../lib/production/profit';
const euros = (n: number) =>
  (n / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
export function Pieces({ sheet, update }: { sheet: Sheet; update: (s: Sheet) => void }) {
  const total = material(sheet);
  return (
    <div className="pc">
      <h2>Materiales por pieza</h2>
      <p>
        Indica los gramos y el coste adicional de una unidad. Para una prenda o una taza usa 0 g y
        escribe el coste de compra en «Otros €/ud.».
      </p>
      <label>
        Resina (€/kg)
        <input
          inputMode="decimal"
          value={sheet.kg}
          onChange={(e) => update({ ...sheet, kg: e.target.value })}
        />
      </label>
      {sheet.lines.map((l, i) => (
        <div className="pc-line" key={i}>
          {(['name', 'qty', 'grams', 'extra'] as const).map((k) => (
            <label key={k}>
              {{ name: 'Pieza', qty: 'Cantidad', grams: 'g/ud.', extra: 'Otros €/ud.' }[k]}
              <input
                maxLength={k === 'name' ? 120 : 12}
                inputMode={k === 'name' ? 'text' : k === 'qty' ? 'numeric' : 'decimal'}
                value={l[k]}
                onChange={(e) =>
                  update({
                    ...sheet,
                    lines: sheet.lines.map((v, j) => (j === i ? { ...l, [k]: e.target.value } : v)),
                  })
                }
              />
            </label>
          ))}
          {sheet.lines.length > 1 && (
            <button
              type="button"
              aria-label={'Quitar ' + l.name}
              onClick={() => update({ ...sheet, lines: sheet.lines.filter((_, j) => i !== j) })}
            >
              Quitar
            </button>
          )}
        </div>
      ))}
      {sheet.lines.length < 100 &&
        ['Mascota', 'Figura', 'Otra pieza'].map((n) => (
          <button
            type="button"
            key={n}
            onClick={() => update({ ...sheet, lines: [...sheet.lines, piece(n)] })}
          >
            + {n}
          </button>
        ))}
      <p aria-live="polite">
        <strong>
          {total
            ? sheet.lines
                .reduce((a, l) => a + Number(l.qty) * parse(l.grams), 0)
                .toLocaleString('es-ES') +
              ' g · Materiales ' +
              euros(Math.round(Number(total) * 100))
            : 'Completa cada pieza con nombre, cantidad entera positiva y costes válidos.'}
        </strong>
      </p>
    </div>
  );
}
export function General() {
  const [s, update] = useState<Sheet>({ kg: '35', lines: [piece('MINIYO Original', '80')] });
  const [price, setPrice] = useState('');
  const [costs, set] = useState<Costs>({
    material: '',
    hours: '',
    rate: '10',
    shipping: '8,80',
    fee: '0',
    supplies: '0',
    packaging: '0',
    other: '',
  });
  const b = breakdown({ ...costs, material: material(s) });
  const amount = valid(price) ? Math.round(parse(price) * 100) : NaN;
  return (
    <div className="fn-wrap">
      <a href="/admin/rentabilidad">← Rentabilidad</a>
      <h1>Calculadora general</h1>
      <p>
        Simulación libre sin guardar ni modificar pedidos. Empieza con una figura Original y ajusta
        las piezas a tu encargo.
      </p>
      <div className="fn-edit">
        <section>
          <Pieces sheet={s} update={update} />
          <h2>Pedido completo</h2>
          <p>
            Incluye el envío una vez. Ajusta los 8,80 € de Correos si cambia el transporte. Usa 0 en
            los gastos que no correspondan.
          </p>
          <div className="fn-grid">
            {keys
              .filter((k) => k !== 'material')
              .map((k) => (
                <label key={k}>
                  {fields[k]}
                  <input
                    inputMode="decimal"
                    value={costs[k]}
                    onChange={(e) => set({ ...costs, [k]: e.target.value })}
                  />
                </label>
              ))}
          </div>
        </section>
        <section aria-live="polite">
          <label>
            Venta total con envío (€)
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <h2>{b ? 'Coste total ' + euros(b.total) : 'Costes pendientes'}</h2>
          {b && amount > 0 ? (
            <>
              <h2>Beneficio {euros(amount - b.total)}</h2>
              <strong>
                Margen{' '}
                {(((amount - b.total) * 100) / amount).toLocaleString('es-ES', {
                  maximumFractionDigits: 2,
                })}{' '}
                %
              </strong>
            </>
          ) : (
            <p>Completa los costes y el precio para calcular el margen.</p>
          )}
        </section>
      </div>
    </div>
  );
}
