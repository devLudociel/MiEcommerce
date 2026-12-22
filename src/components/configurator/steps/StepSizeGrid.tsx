import { Minus, Plus } from 'lucide-react';
import type { ProductConfiguratorAttribute } from '../../../types/configurator';
import type { getSizePricing } from '../sizePricing';

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

interface StepSizeGridProps {
  sizeAttribute: ProductConfiguratorAttribute;
  sizeQuantities: Record<string, number>;
  prices: ReturnType<typeof getSizePricing>;
  minQuantity: number;
  requestedQuantity: number;
  onSizeQuantityChange: (sizeId: string, qty: number) => void;
}

export default function StepSizeGrid({
  sizeAttribute,
  sizeQuantities,
  prices,
  minQuantity,
  requestedQuantity,
  onSizeQuantityChange,
}: StepSizeGridProps) {
  const count = Object.values(sizeQuantities).reduce((sum, qty) => sum + qty, 0);
  const remaining = requestedQuantity - count;
  const setQty = (sizeId: string, value: number) => {
    const quantity = Number.isFinite(value) ? Math.min(999, Math.max(0, Math.floor(value))) : 0;
    onSizeQuantityChange(sizeId, quantity);
  };

  return (
    <div className="ia-sizes">
      <h2 className="text-xl font-bold">Cantidad por talla</h2>
      <p className="mt-1 mb-4 text-sm text-gray-600">
        Puedes combinar varias tallas. El precio de cada una se actualiza al cambiar la cantidad.
      </p>
      {requestedQuantity > 1 && remaining > 0 && (
        <label className="block p-3 mb-4 rounded-xl bg-[#faf8f3]">
          <span className="text-sm font-semibold">
            Reparte las {requestedQuantity} unidades que elegiste
          </span>
          <select
            className="w-full mt-2 py-2 px-2 bg-white border border-gray-300 rounded-lg min-h-11"
            value=""
            onChange={(event) => {
              const id = event.currentTarget.value;
              if (id) setQty(id, (sizeQuantities[id] ?? 0) + remaining);
            }}
          >
            <option value="">
              Asignar {remaining === 1 ? 'la última unidad' : `las ${remaining} restantes`} a…
            </option>
            {sizeAttribute.options.map((size) => (
              <option key={size.id} value={size.id}>
                Talla {size.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="divide-y border-y border-gray-200">
        {sizeAttribute.options.map(({ id, label }) => {
          const qty = sizeQuantities[id] ?? 0;
          const unit = prices.unitPrices[id];
          return (
            <div
              key={id}
              className={`flex flex-wrap justify-between items-center py-2 gap-2 ${qty ? 'text-[#bd1454]' : ''}`}
            >
              <div>
                <span className="text-base font-bold">{label}</span>
                {unit != null && unit > 0 && (
                  <span className="block text-xs text-gray-600">{euros.format(unit)} / ud.</span>
                )}
              </div>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQty(id, qty - 1)}
                  disabled={!qty}
                  className="w-11 h-11 flex items-center justify-center border border-gray-200 rounded-full disabled:opacity-40"
                  aria-label={`Reducir cantidad de talla ${label}`}
                >
                  <Minus size={16} />
                </button>
                <input
                  type="number"
                  min={0}
                  max={999}
                  inputMode="numeric"
                  value={qty || ''}
                  placeholder="0"
                  onChange={(event) => setQty(id, event.currentTarget.valueAsNumber)}
                  className="w-14 h-11 text-center text-base font-semibold rounded-lg border-gray-300"
                  aria-label={`Cantidad talla ${label}`}
                />
                <button
                  type="button"
                  onClick={() => setQty(id, qty + 1)}
                  disabled={qty >= 999}
                  className="w-11 h-11 flex items-center justify-center border border-gray-200 rounded-full disabled:opacity-40"
                  aria-label={`Aumentar cantidad de talla ${label}`}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 mt-4" aria-live="polite">
        <span className="font-semibold">
          {count} {count === 1 ? 'unidad' : 'unidades'}
        </span>
        {prices.valid ? (
          <span className="font-bold">Subtotal {euros.format(prices.subtotal)}</span>
        ) : count < minQuantity ? (
          <span className="text-sm text-gray-600">
            Mínimo {minQuantity} {minQuantity === 1 ? 'unidad' : 'unidades'}
          </span>
        ) : (
          <span className="text-sm text-red-700">
            Revisa las tallas y las opciones de estampado.
          </span>
        )}
      </div>
    </div>
  );
}
