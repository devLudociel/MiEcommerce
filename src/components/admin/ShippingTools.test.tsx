import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import ShippingTools from './ShippingTools';

const order = {
  id: 'example',
  customerPhone: '600000000',
  shippingInfo: {
    firstName: 'Ana',
    lastName: 'Pérez Díaz',
    address: 'Calle Uno 1',
    zipCode: '38001',
    city: 'Santa Cruz de Tenerife',
    state: 'Santa Cruz de Tenerife',
    country: 'España',
    email: 'ana@example.org',
    phone: '',
    notes: 'Privado',
  },
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('abre Mi Oficina sin datos y copia solo los datos de envío', async () => {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  render(<ShippingTools order={order} />);
  const a = screen.getByRole('link', { name: 'Abrir Correos' });
  expect(a.getAttribute('href')).toBe('https://mioficina.correos.es/es/es/home');
  expect(a.getAttribute('target')).toBe('_blank');
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Copiar datos de envío'));
  await screen.findByText('Copiado · Datos de envío');
  expect(write.mock.calls[0][0]).not.toContain('Privado');
  expect(write.mock.calls[0][0]).toContain('Teléfono: 600000000');
  fireEvent.click(screen.getByText('Copiar por campos'));
  fireEvent.click(screen.getByRole('button', { name: 'Copiar Código postal' }));
  await screen.findByText('Copiado · Código postal');
  expect(write).toHaveBeenLastCalledWith('38001');
});
it('ofrece selección manual si se bloquea el portapapeles', async () => {
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
  render(<ShippingTools order={order} />);
  fireEvent.click(screen.getByText('Copiar por campos'));
  fireEvent.click(screen.getByRole('button', { name: 'Copiar Apellidos' }));
  const field = (await screen.findByLabelText(
    'Texto para copiar manualmente'
  )) as HTMLTextAreaElement;
  expect(field.value).toBe('Pérez Díaz');
  expect(field.selectionEnd).toBe(field.value.length);
});
