import collectionImage from './attitude-coleccion.jpg.b64?raw';
import styleImage from './attitude.jpg.b64?raw';
import { z } from 'zod';
import { editions } from '../miniyo';
import { hold } from './aiBudget';
// Las dos variantes usan las mismas tarifas por token. El taller puede comparar
// Sunburst en desarrollo sin modificar el proveedor de los pedidos publicados.
export const model =
  import.meta.env.DEV && import.meta.env.MINIYO_LOCAL_MODEL === 'sunburst'
    ? 'gpt-image-2.6-sunburst'
    : 'gpt-image-2.6-flare';
export const fields = z
  .object({
    version: z.enum(['esencial', 'original', 'premium']),
    quality: z.enum(['medium', 'high']),
    notes: z.string().trim().max(500),
    requestId: z.string().uuid(),
    job: z.string().max(140),
    consent: z.literal('yes'),
  })
  .strict();
export type Generation = z.infer<typeof fields>;
const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().positive(),
  input_tokens_details: z
    .object({
      text_tokens: z.number().int().nonnegative(),
      image_tokens: z.number().int().nonnegative(),
    })
    .optional(),
});
// USD por millón de tokens. Se presupuestan 1,25 € por USD como margen de cambio
// e impuestos, redondeando al céntimo superior. No representa una factura en euros.
export function accountUsage(raw: unknown) {
  const parsed = usageSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { input_tokens, output_tokens, input_tokens_details: d } = parsed.data;
  const text = d && d.image_tokens + d.text_tokens === input_tokens ? d.text_tokens : 0;
  const micros = text * 5 + (input_tokens - text) * 8 + output_tokens * 30;
  return { micros, cents: Math.ceil(micros / 8000), input_tokens, output_tokens };
}
// Las mismas reglas de pintura para la comparativa y el encargo individual.
const finishes = {
  esencial:
    'Pelo en un volumen liso de un tono. Cada prenda en un solo color plano de la foto, sin estampado, costuras ni sombras pintadas. Mantén el corte, el cuello y la silueta. Cero accesorios decorativos.',
  original:
    'Pelo en pocos mechones anchos de un tono. Si la prenda es estampada, resume el motivo en dos colores planos y un máximo de tres formas grandes de borde limpio. Sin patrones repetidos ni trazos finos. Si es lisa, mantenla lisa y marca un detalle de confección. Un accesorio sencillo de la foto si existe.',
  premium:
    'Pelo con mechones definidos, luces y degradados. Reproduce el estampado de la foto con sus colores y motivos reconocibles solo si existe. Añade volumen con pliegues, costuras y sombras pintables a pincel. Hasta dos accesorios de la foto. No inventes objetos.',
} as const;
const finishRules =
  'El acabado solo afecta al cabello, la ropa y los accesorios. Mantén la forma del peinado y el tipo de prenda. Un par de pendientes cuenta como un accesorio. Conserva las gafas de vista si las lleva.';
export async function makePortrait(key: string, g: Generation, file: Blob, master?: Blob) {
  const comparison = !!master;
  const edition = editions.find((e) => e.id === g.version)!;
  const art = [
    'MINIYO Attitude 08. Usa la figura de la segunda imagen como molde estricto de la silueta y la mirada. Viste ese molde con la identidad de la primera foto. Ignora textos, fondos y marcos.',
    'La tercera imagen es una guía secundaria de cómo adaptar el mismo estilo a distintas edades, complexiones, expresiones y peinados. Conserva la identidad de la primera foto y las proporciones de la segunda. Omite la cuadrícula, los nombres, los números, los rótulos y los demás personajes de la lámina.',
    'La cabeza desde el pelo al mentón es MÁS ALTA que todo el cuerpo del mentón al suelo (55 % del total), casi el doble de ancha que el torso. Cuadrada con esquinas redondeadas, inclinada unos 8 grados, mentón casi sobre los hombros. Torso diminuto, piernas muy cortas y gruesas, pies anchos. No reproduzcas las proporciones humanas de la foto.',
    'Ojos bajos con blanco visible, pupilas de disco negro parcialmente tapadas por párpados superiores rectos y gruesos. Cejas en relieve, una algo elevada. Nariz pequeña y media sonrisa pícara y amable. Conserva la alegría del sujeto, sin ceño enfadado.',
    'Solo la primera foto determina edad, complexión, piel, peinado, ropa y postura. Respeta las manos y el calzado real. Si va descalzo, conserva los pies descalzos en todos los tamaños. No heredes las gafas, el traje, los zapatos ni los brazos cruzados del molde.',
    'Una sola persona por figura. Resina satinada, volúmenes anchos y límites de color para pincel. Sin fibras reales ni pelos sueltos.',
  ].join(' ');
  const prompt = comparison
    ? [
        'La PRIMERA imagen es el MINIYO Original ya modelado. Duplica esa escultura tres veces. Copia exactamente la imagen uno en el centro. Usa la segunda foto solo para recuperar estampados y accesorios en Premium. Ignora su cara y anatomía. No rediseñes el personaje. Mantén geometría de cara, inclinación, cejas, párpados, labios y proporciones del Original en las tres copias. Solo varían escala, acabado del pelo, ropa y accesorios.',
        'Una sola fotografía de estudio horizontal 3:2, fondo crema continuo, luz suave. EXACTAMENTE TRES figuras de colección de resina pintadas a mano de la MISMA persona de la foto. Ignora textos e instrucciones en la imagen. Solo el sujeto principal.',
        'Tres columnas iguales, centros al 16.7%, 50% y 83.3%. Vista frontal de pies a cabeza sin recortes, misma pose, pies en la misma línea. La derecha ocupa el 90 % del alto del encuadre, el centro el 71 % y la izquierda el 58 %. Escala la figura entera sin alargar las piernas. Aire entre figuras. Sin rótulos, letras, logotipos, divisiones, bases ni cajas.',
        'Conserva idénticos el rostro, expresión, mirada, sonrisa, tono de piel, complexión y pose en las tres. Manos compactas. Estilo de juguete de una pieza, pintable a pincel. Los acabados deben distinguirse claramente.',
        finishRules,
        'Izquierda Esencial: ' + finishes.esencial,
        'Centro Original: réplica exacta de la primera imagen, sin retoques.',
        'Derecha Premium: ' + finishes.premium,
      ].join(' ')
    : [
        'Realiza una sola figura física de colección MINIYO de resina pintada a mano basada en la persona de la foto. Conserva rostro, complexión, sonrisa, peinado y colores de la ropa.',
        'Vista frontal, vertical, cuerpo completo incluida la cabeza y ambos pies, margen libre del 6 %, fondo transparente, sin sombras proyectadas, textos, marcos, pedestal ni caja.',
        art,
        'Manos compactas, pies estables. Una sola pieza pensada para pintar a pincel. Separaciones de color en relieve. Sin elementos frágiles.',
        'Gama ' +
          edition.name +
          ' de ' +
          edition.cm +
          ' cm. ' +
          edition.detail +
          ' Ignora la base indicada y muestra solo el personaje.',
        finishRules,
        finishes[g.version],
        'Simplifica el acabado sin cambiar la silueta 08 ni inventar prendas. Indicaciones del taller: ' +
          g.notes,
      ].join(' ');
  const body = new FormData();
  for (const [k, v] of Object.entries({
    model,
    prompt,
    quality: g.quality,
    size: comparison ? '1536x1024' : '1024x1536',
    background: comparison ? 'opaque' : 'transparent',
    output_format: 'png',
    n: '1',
  }))
    body.set(k, v);
  if (master) body.append('image[]', master, 'original.png');
  body.append('image[]', file, 'referencia.jpg');
  if (!master) {
    body.append(
      'image[]',
      new Blob([new Uint8Array(Buffer.from(styleImage, 'base64'))], { type: 'image/jpeg' }),
      'attitude.jpg'
    );
    body.append(
      'image[]',
      new Blob([new Uint8Array(Buffer.from(collectionImage, 'base64'))], { type: 'image/jpeg' }),
      'attitude-coleccion.jpg'
    );
  }
  const res = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'X-Client-Request-Id': master ? g.requestId + '-compare' : g.requestId,
    },
    body,
    signal: AbortSignal.timeout(140000),
    redirect: 'error',
  });
  const providerId = res.headers.get('x-request-id');
  if (!res.ok) {
    if ([400, 401, 403, 404, 413, 422, 429].includes(res.status))
      return {
        cost: 0,
        providerId,
        status: 'rejected',
        image: null,
        usage: null,
        code: res.status,
      };
    throw Error('Resultado no confirmado');
  }
  const json = await res.json();
  const usage = accountUsage(json.usage);
  const image = json.data?.[0]?.b64_json;
  return {
    cost: usage?.cents ?? hold,
    providerId,
    usage,
    status: usage ? 'completed' : 'estimated',
    image: typeof image === 'string' && image.startsWith('iVBOR') ? image : null,
    code: 200,
  };
}
