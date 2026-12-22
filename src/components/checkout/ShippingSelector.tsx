import { acceptsShippingCoupon } from '../../lib/deliveryRates';
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, MapPin, Store, Truck } from 'lucide-react';
import {
  calculateShipping,
  isCanaryIslandsPostalCode,
  type ShippingQuote,
} from '../../lib/shipping';

interface QuoteRequest {
  postalCode: string;
  province: string;
  subtotal: number;
}

interface QuoteResult {
  request: QuoteRequest;
  options: ShippingQuote[];
  error?: string;
}

// Firestore guarda nombres de método configurables, sin una bandera de recogida.
function isPickup(quote: ShippingQuote) {
  return /recogida|recoger|retiro|retirar|pick[ -]?up/i.test(quote.methodName);
}

export const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

export function useDelivery(postalCode: string, province: string, subtotal: number) {
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [choice, setChoice] = useState<{ postalCode: string; methodId: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useMemo(
    () => ({ postalCode, province, subtotal }),
    [postalCode, province, subtotal]
  );
  const complete = /^\d{5}$/.test(postalCode);
  const valid = complete && isCanaryIslandsPostalCode(postalCode);

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    const load = async () => {
      try {
        const options = await calculateShipping({ postalCode, province }, subtotal);
        if (!cancelled) {
          setResult({
            request,
            options,
            error: options.length
              ? undefined
              : 'No encontramos opciones para esta zona. Comprueba el código postal o contáctanos.',
          });
        }
      } catch {
        if (!cancelled) {
          setResult({
            request,
            options: [],
            error: 'No hemos podido calcular la entrega. Inténtalo otra vez.',
          });
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [request, valid, retry, postalCode, province, subtotal]);

  // Nunca reutilizar la tarifa anterior entre un cambio de dirección o cantidad y la respuesta.
  const current = result?.request === request ? result : null;
  const quotes = current?.options ?? [];
  const selected =
    choice?.postalCode === postalCode
      ? quotes.find((q) => q.methodId === choice.methodId)
      : undefined;
  // La recogida requiere una decisión explícita, aunque sea la opción más barata.
  const selectedQuote =
    selected ?? (quotes.length === 1 && quotes[0] && !isPickup(quotes[0]) ? quotes[0] : null);
  return {
    quotes,
    selectedQuote,
    loading: valid && !current,
    error:
      complete && !valid
        ? 'Por ahora solo realizamos envíos a las Islas Canarias.'
        : current?.error,
    canRetry: valid,
    reload: () => {
      setResult(null);
      setRetry((value) => value + 1);
    },
    select: (methodId: string) => setChoice({ postalCode, methodId }),
  };
}

interface ShippingSelectorProps {
  delivery: ReturnType<typeof useDelivery>;
  freeShipping?: boolean;
}

export default function ShippingSelector({ delivery, freeShipping }: ShippingSelectorProps) {
  const { quotes, selectedQuote, loading, error, canRetry, reload, select } = delivery;

  if (error) {
    return (
      <div className="flex items-start gap-3 text-sm text-red-800" role="alert">
        <AlertCircle size={20} className="shrink-0" aria-hidden="true" />
        <div>
          <p>{error}</p>
          {canRetry && (
            <button type="button" className="min-h-11 font-bold underline" onClick={reload}>
              Reintentar
            </button>
          )}
        </div>
      </div>
    );
  }

  if (loading || !quotes.length) {
    return (
      <div className="flex items-center gap-3 text-sm text-gray-600" role="status">
        {loading ? (
          <Loader2 size={20} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        ) : (
          <MapPin size={20} className="shrink-0" aria-hidden="true" />
        )}
        <span>
          {loading
            ? 'Calculando opciones de entrega…'
            : 'Introduce tu código postal para conocer las opciones y el coste de entrega.'}
        </span>
      </div>
    );
  }

  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Opciones de entrega</legend>
      {quotes.map((quote) => {
        const Icon = isPickup(quote) ? Store : Truck;
        const price = freeShipping && acceptsShippingCoupon(quote.methodName) ? 0 : quote.price;
        return (
          <label key={quote.methodId} className="checkout-option">
            <input
              type="radio"
              name="shipping_method"
              value={quote.methodId}
              checked={selectedQuote?.methodId === quote.methodId}
              onChange={() => select(quote.methodId)}
            />
            <Icon size={20} className="hidden sm:block shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 font-semibold">
                <span>{quote.methodName}</span>
                <span>{price === 0 ? 'Sin coste' : euro.format(price)}</span>
              </span>
              {quote.description && (
                <span className="block text-sm text-gray-600 mt-1">{quote.description}</span>
              )}
              {quote.estimatedDays && !quote.description?.includes(quote.estimatedDays) && (
                <span className="block text-sm text-gray-600 mt-1">
                  {quote.estimatedDays}{' '}
                  {quote.estimatedDays === '1' ? 'día laborable' : 'días laborables'}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
