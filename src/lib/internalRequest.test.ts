// @vitest-environment node
import { it, expect } from 'vitest';
import { validateCSRF } from './csrf';
import { internalHeaders } from './internalRequest';

it('los avisos que pide el propio servidor superan el control de origen', () => {
  const url = 'https://imprimearte.es/api/send-email';
  const send = (headers: Record<string, string>) =>
    validateCSRF(
      new Request(url, {
        method: 'POST',
        headers: { host: 'imprimearte.es', 'Content-Type': 'application/json', ...headers },
      })
    ).valid;
  // Así se enviaba antes: el servidor no añade Origin y la petición se rechazaba.
  expect(send({ 'X-Internal-Secret': 'x' })).toBe(false);
  expect(send(internalHeaders('https://imprimearte.es/api/stripe-webhook', 'x'))).toBe(true);
  expect(internalHeaders(url, 'x')['X-Internal-Secret']).toBe('x');
  expect(internalHeaders(url, '')).not.toHaveProperty('X-Internal-Secret');
});
