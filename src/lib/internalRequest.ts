/** Cabeceras para las llamadas del servidor a su propia API, que también exige un origen. */
export const internalHeaders = (requestUrl: string, secret: string): Record<string, string> => {
  const url = new URL(requestUrl);
  if (secret && import.meta.env.PROD && url.origin !== 'https://imprimearte.es')
    throw new Error('Origen interno no permitido');
  return {
    'Content-Type': 'application/json',
    Origin: url.origin,
    ...(secret && { 'X-Internal-Secret': secret }),
  };
};
