import { useState } from 'react';
import { ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from '../../lib/firebase';
import { photoPath } from '../../lib/orders/whatsapp';
const saved = new WeakMap<File, string>();
export async function uploadPhoto(file: File) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw Error('Vuelve a iniciar sesión.');
  if (
    !['image/jpeg', 'image/webp', 'image/png'].includes(file.type) ||
    file.size > 5 * 1024 * 1024 ||
    !file.size
  )
    throw Error('Usa un JPG, PNG o WebP de hasta 5 MB.');
  const cached = saved.get(file);
  if (cached) return cached;
  const key = crypto.randomUUID() + '.' + file.type.split('/')[1];
  await uploadBytes(ref(storage, photoPath(uid, key)), file);
  saved.set(file, key);
  return key;
}
export async function postOrder(payload: object) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('Vuelve a iniciar sesión.');
  const r = await fetch('/api/admin/whatsapp-order', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await r.json();
  if (!r.ok || !data.id)
    throw Error(data.error || 'No se pudo guardar. Comprueba la ficha del pedido.');
  return data.id as string;
}
export function OrderPhoto({
  id,
  index,
  reload,
}: {
  id: string;
  index: number;
  reload: () => void;
}) {
  const [note, set] = useState(''),
    [busy, wait] = useState(false);
  return (
    <label className="block my-3 font-bold">
      Añadir foto pendiente
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          e.target.value = '';
          wait(true);
          set('Guardando…');
          try {
            await postOrder({ id, index, file: await uploadPhoto(f) });
            set('');
            reload();
          } catch {
            set('No se pudo guardar la foto. Comprueba el archivo y recarga el pedido.');
          } finally {
            wait(false);
          }
        }}
      />
      <span role="status">{note}</span>
    </label>
  );
}
