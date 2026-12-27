import { useEffect, useState } from 'react';
import { Layers, ArrowRight } from 'lucide-react';
import { steps } from '../../lib/production/stages';
import { isTrial } from '../../lib/production/trial';
import type { BatchRow } from '../../lib/production/batch';
import './batch.css';

const id = (r: BatchRow) => r.orderId + ':' + r.itemIndex;
export function useBatch(rows: BatchRow[], disabled: boolean, reload: () => Promise<void>) {
  const [selected, set] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [note, tell] = useState('');
  const signature = JSON.stringify(rows.map((r) => [id(r), r.previous, r.next, r.reason]));
  useEffect(() => {
    set([]);
  }, [signature]);
  const chosen = rows.filter((r) => selected.includes(id(r)));
  const first = chosen[0];
  const compatible = (r: BatchRow) =>
    !r.reason &&
    (!first ||
      (r.previous === first.previous &&
        r.next === first.next &&
        isTrial(r.orderId) === isTrial(first.orderId)));
  const eligible = rows.filter(compatible);
  const uniform = eligible.every(
    (r) =>
      r.next === eligible[0]?.next &&
      r.previous === eligible[0]?.previous &&
      isTrial(r.orderId) === isTrial(eligible[0]?.orderId)
  );
  const locked = busy || disabled;
  function toggle(ids: string[]) {
    tell('');
    set(ids);
  }
  async function advance() {
    if (locked || !first?.next || !chosen.every(compatible)) return;
    const label = steps[first.next];
    const count = new Set(chosen.map((r) => r.orderId)).size;
    if (
      !confirm(
        '¿Avanzar ' +
          chosen.length +
          ' trabajos a «' +
          label +
          '»?\n' +
          count +
          ' pedido(s)\n\n' +
          chosen.map((r) => '#' + r.orderId.slice(0, 8) + ' · ' + r.label).join('\n')
      )
    )
      return;
    wait(true);
    tell('');
    try {
      const { auth } = await import('../../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw Error();
      const res = await fetch('/api/admin/production-batch', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previous: first.previous,
          next: first.next,
          lines: chosen.map(({ orderId, itemIndex }) => ({ orderId, itemIndex })),
        }),
      });
      if (res.status === 409) {
        tell('El lote ha cambiado. No se ha avanzado ninguna pieza. Revisa la selección.');
      } else if (!res.ok || !(await res.json()).success) throw Error();
      else tell(chosen.length + ' trabajos actualizados · ' + label);
      set([]);
      await reload();
    } catch {
      tell('No se pudo confirmar el cambio. Actualiza la página antes de repetir.');
    } finally {
      wait(false);
    }
  }
  const toolbar = (
    <div className="ia-batch">
      <div>
        <Layers size={18} />
        <b>Producción en lote</b>
        <span>
          {chosen.length
            ? chosen.length + ' seleccionados · ' + steps[first!.previous]
            : 'Selecciona trabajos de la misma etapa'}
        </span>
      </div>
      <div>
        {uniform && eligible.length > 0 && (
          <button
            type="button"
            disabled={locked}
            onClick={() => toggle(eligible.slice(0, 50).map(id))}
          >
            {first ? 'Seleccionar compatibles' : 'Seleccionar todos'} (
            {Math.min(50, eligible.length)})
          </button>
        )}
        {first && (
          <button type="button" disabled={locked} onClick={() => toggle([])}>
            Limpiar
          </button>
        )}
        {first?.next && (
          <button type="button" className="ia-advance" disabled={locked} onClick={advance}>
            {busy ? 'Guardando…' : 'Avanzar a ' + steps[first.next]} <ArrowRight size={16} />
          </button>
        )}
      </div>
      {note && <p role="status">{note}</p>}
    </div>
  );
  function check(r: BatchRow) {
    const checked = selected.includes(id(r));
    const reason =
      r.reason ||
      (!compatible(r) ? 'Otra etapa o ruta' : !checked && chosen.length >= 50 ? 'Máximo 50' : '');
    return (
      <label className="ia-pick" title={reason || r.label}>
        <input
          type="checkbox"
          aria-label={'Seleccionar ' + r.label + ' · ' + r.orderId.slice(0, 8)}
          disabled={locked || !!reason}
          checked={checked}
          onChange={() =>
            toggle(checked ? selected.filter((k) => k !== id(r)) : [...selected, id(r)])
          }
        />
        {reason && <small>{reason}</small>}
      </label>
    );
  }
  return { toolbar, check, busy };
}
