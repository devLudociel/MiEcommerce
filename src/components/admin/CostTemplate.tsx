import { useState } from 'react';
import { calculate, validRecipe, type Recipe } from '../../lib/production/costTemplates';
import { fields, type Row } from '../../lib/production/finance';
import { parse } from '../../lib/production/profit';

export default function CostTemplate({
  row,
  save,
  blocked,
}: {
  row: Row;
  save: (t: Recipe | null) => Promise<void>;
  blocked: boolean;
}) {
  const { shipping, ...base } = row.costs;
  const [t, set] = useState<Recipe>(row.template.recipe ?? { ...base, grams: '', kg: '' });
  const [busy, wait] = useState(false),
    [error, fail] = useState('');
  const p = row.profile;
  if (!p)
    return (
      <p>
        Este pedido requiere costes manuales. Las plantillas se usan para un solo producto y, en
        MINIYO, la misma edición y estilo sin extras.
      </p>
    );
  const ok = validRecipe(t, p);
  async function submit(value: Recipe | null) {
    wait(true);
    fail('');
    try {
      await save(value);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const names = { ...fields, grams: 'Gramos por figura', kg: 'Precio por kg (€)' };
  const list: (keyof Recipe)[] = p.resin ? ['grams', 'kg'] : ['material'];
  list.push('hours', 'rate', 'supplies', 'packaging', 'fee', 'other');
  return (
    <details className="fn-template">
      <summary>
        {row.template.recipe ? 'Editar plantilla' : 'Crear plantilla'} · {p.label}
      </summary>
      <p>
        Los importes y horas cubren las {p.count} unidades en conjunto. El envío se calcula una sola
        vez según el transporte. Usa 0 en los gastos ya agrupados en otros.
      </p>
      <fieldset disabled={blocked || busy}>
        <div className="fn-grid">
          {list.map((k) => (
            <label key={k}>
              {names[k]}
              <input
                inputMode="decimal"
                value={t[k]}
                onChange={(e) => set({ ...t, [k]: e.target.value.trim() })}
              />
            </label>
          ))}
        </div>
        {p.resin && ok && (
          <p>
            {parse(t.grams) * p.count} g en total ·{' '}
            {calculate(t, p, shipping).material.replace('.', ',')} € de resina
          </p>
        )}
        <p>
          Al guardar se recalculan los pedidos coincidentes de la web y WhatsApp sin costes
          guardados. Se conservan los ajustes guardados por pedido.
        </p>
        <button disabled={!ok} onClick={() => submit(t)}>
          Guardar plantilla
        </button>
        {row.template.recipe && (
          <button className="fn-off" onClick={() => submit(null)}>
            Desactivar plantilla
          </button>
        )}
      </fieldset>
      {blocked && <p>Guarda primero los cambios del pedido.</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
