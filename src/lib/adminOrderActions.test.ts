import { afterEach, it, expect, vi } from 'vitest';
import { changeOrderStatus, figurePath, photoFilename } from './adminOrderActions';
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])('no notifica si falla el cambio de estado, lista %s', async (list) => {
  const mock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', mock);
  await expect(changeOrderStatus('mock', 'a', 'shipped', list)).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});
it('no afirma que se envió un correo sin confirmación', async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: true }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal('fetch', mock);
  expect(await changeOrderStatus('mock', 'a', 'processing', true)).toContain(
    'No se pudo confirmar'
  );
  expect(mock.mock.calls.map((c) => c[1].headers.Authorization)).toEqual([
    'Bearer mock',
    'Bearer mock',
  ]);
});
it('conserva el formato de foto y distingue figuras con el mismo nombre', () => {
  const path = 'personalizaciones/abc/figuras-personalizadas-3d/1234-abcd.jpeg';
  expect(figurePath(path)).toBe(true);
  expect(figurePath('configurator-uploads/abc/ff2.png')).toBe(true);
  expect(figurePath('configurator-uploads/abc/invalid/file.png')).toBe(false);
  expect(photoFilename(2, 'Lucía', path)).toBe('2_Lucia.jpeg');
});
