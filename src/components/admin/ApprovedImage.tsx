import AccessibleModal from '../common/AccessibleModal';
import { useEffect, useRef, useState } from 'react';
export default function ApprovedImage({
  id,
  line,
  approval,
  exists,
  closed,
  token,
}: {
  id: string;
  line: number;
  approval: string;
  exists: boolean;
  closed: boolean;
  token: () => Promise<string>;
}) {
  const [saved, setSaved] = useState(exists);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState('');
  const [preview, setPreview] = useState('');
  const [revision, bump] = useState(0);
  const [pending, replace] = useState<File>();
  const getToken = useRef(token);
  getToken.current = token;
  useEffect(() => {
    if (!saved) return;
    let current = true,
      objectURL = '';
    void (async () => {
      const res = await fetch(
        '/api/admin/approved-image?' +
          new URLSearchParams({ id, line: String(line), approval, preview: '1' }),
        { headers: { Authorization: 'Bearer ' + (await getToken.current()) } }
      );
      const blob = await res.blob();
      if (!res.ok || blob.type !== 'image/png') throw Error();
      if (current) {
        objectURL = URL.createObjectURL(blob);
        setPreview(objectURL);
      }
    })().catch(() => {
      if (current) tell('No se pudo cargar la miniatura.');
    });
    return () => {
      current = false;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [id, line, approval, saved, revision]);
  async function act(file?: File, confirmed = false) {
    if (file && file.size > 4194304) return tell('El archivo supera los 4 MB.');
    if (file && saved && !confirmed) return replace(file);
    setBusy(true);
    tell('');
    try {
      const response = await fetch(
        '/api/admin/approved-image?' + new URLSearchParams({ id, line: String(line), approval }),
        {
          method: file ? 'POST' : 'GET',
          headers: { Authorization: 'Bearer ' + (await token()) },
          body: file,
        }
      );
      if (!response.ok) throw Error();
      if (file) {
        if (!(await response.json()).saved) throw Error();
        setSaved(true);
        setPreview('');
        bump((r) => r + 1);
        tell('Imagen definitiva guardada.');
      } else {
        const blob = await response.blob();
        if (blob.type !== 'image/png') throw Error();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = id + '-' + (line + 1) + '-aprobado.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch {
      tell('No se pudo completar. Revisa el archivo y actualiza la ficha.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pc">
      {pending && (
        <AccessibleModal
          isOpen
          title="Sustituir imagen"
          onClose={() => replace(undefined)}
          onConfirm={() => void act(pending, true)}
          confirmText="Sustituir"
          cancelText="Cancelar"
        >
          Se reemplazará la imagen aprobada del artículo {line + 1}.
        </AccessibleModal>
      )}
      {preview && (
        <img
          src={preview}
          alt={'Diseño aprobado del artículo ' + (line + 1)}
          className="my-3 rounded-xl border bg-white object-contain"
          width={140}
          height={160}
        />
      )}
      {!closed && (
        <label>
          Imagen definitiva · PNG, JPG o WebP hasta 4 MB
          <input
            className="block my-2 max-w-full"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void act(file);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {saved && (
        <button
          type="button"
          className="font-bold underline"
          disabled={busy}
          onClick={() => void act()}
        >
          Descargar imagen aprobada
        </button>
      )}
      <small role="status">{busy ? 'Procesando…' : message}</small>
    </div>
  );
}
