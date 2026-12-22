import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, Upload } from 'lucide-react';
import { MiniSelector } from './Miniyo';
import { editionFor, miniPhotos } from '../../lib/miniyo';
import './mini-compare.css';

type Props = {
  value: string;
  choose: (id: string) => void;
  file?: File;
  attach: (f: File) => void;
  visible: boolean;
};
export default function MiniCompare({ value, choose, file, attach, visible }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'checking' | 'example' | 'login' | 'verify' | 'live'>(
    'checking'
  );
  const [candidate, pick] = useState<File>();
  const [url, setUrl] = useState('');
  const [result, setResult] = useState<{ src: string; master?: string; original: File }>();
  const [consent, agree] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const [ready, mount] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (ready && open) modal.current?.showModal();
  }, [ready, open]);
  const lock = useRef(false);
  useEffect(() => {
    mount(true);
    if (location.hash === '#comparar' && visible) setOpen(true);
    let active = true;
    (async () => {
      const r = await fetch('/api/miniyo', { cache: 'no-store' });
      if (!r.ok || !(await r.json()).enabled) return 'example' as const;
      const { auth } = await import('../../lib/firebase');
      await auth.authStateReady();
      return !auth.currentUser
        ? ('login' as const)
        : auth.currentUser.emailVerified
          ? ('live' as const)
          : ('verify' as const);
    })()
      .then((m) => {
        if (active) setMode(m);
      })
      .catch(() => {
        if (active) setMode('example');
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!candidate) {
      setUrl('');
      return;
    }
    const src = URL.createObjectURL(candidate);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [candidate]);
  useEffect(
    () => () => {
      if (result?.src) URL.revokeObjectURL(result.src);
      if (result?.master) URL.revokeObjectURL(result.master);
    },
    [result]
  );
  useEffect(() => {
    if (result && file !== result.original) {
      setResult(undefined);
      pick(undefined);
      agree(false);
    }
  }, [file, result]);
  async function generate() {
    if (!candidate || !consent || mode !== 'live' || lock.current) return;
    lock.current = true;
    wait(true);
    warn('');
    try {
      const { auth } = await import('../../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw Error('Inicia sesión de nuevo.');
      const body = new FormData();
      body.set('photo', candidate);
      body.set('consent', 'yes');
      body.set('requestId', crypto.randomUUID());
      const r = await fetch('/api/miniyo', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body,
      });
      if (!r.ok)
        throw Error(
          (await r.json().catch(() => null))?.error || 'No se pudo crear la comparativa.'
        );
      const multi = r.headers.get('content-type')?.startsWith('multipart/form-data');
      const files = multi ? await r.formData() : null;
      const master = files?.get('original');
      const sheet = files ? files.get('comparison') : await r.blob();
      const urlFor = (f: FormDataEntryValue | Blob | null | undefined) =>
        f instanceof Blob && ['image/png', 'image/webp', 'image/jpeg'].includes(f.type)
          ? URL.createObjectURL(f)
          : '';
      const src = urlFor(sheet);
      const portrait = urlFor(master);
      if (!src && !portrait) throw Error('No se recibió la imagen.');
      attach(candidate);
      setResult({ src, master: portrait, original: candidate });
      modal.current?.scrollTo(0, 0);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'No se pudo generar la comparativa.');
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  if (!ready) return null;
  const sample = mode === 'example';
  return (
    <>
      {visible && (
        <button type="button" className="mc-open" onClick={() => setOpen(true)}>
          <Sparkles size={18} />
          {result
            ? result.src
              ? 'Ver mis tres versiones'
              : 'Ver mi Original'
            : sample || mode === 'checking'
              ? 'Comparar las tres versiones'
              : 'Ver las tres versiones con mi foto'}
        </button>
      )}
      {createPortal(
        <dialog
          className="mc-dialog"
          aria-labelledby="mc-title"
          ref={modal}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => {
            setOpen(false);
            if (location.hash === '#comparar')
              history.replaceState(history.state, '', location.pathname + location.search);
          }}
        >
          {open && (
            <>
              <header>
                <div>
                  <small>
                    MINIYO · {result ? 'TU VISTA PREVIA' : sample ? 'EJEMPLO' : 'ESTUDIO'}
                  </small>
                  <h2 id="mc-title">
                    {result
                      ? result.src
                        ? 'MINIYO Attitude · Tus tres tamaños'
                        : 'Tu MINIYO Original'
                      : sample || mode === 'checking'
                        ? 'Una persona, tres acabados'
                        : '¿Cómo será tu MINIYO?'}
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Cerrar comparativa"
                  onClick={() => modal.current?.close()}
                >
                  <X size={21} />
                </button>
              </header>
              {!result && mode === 'live' ? (
                <>
                  <p>
                    Sube una foto de una sola persona, con la cara y la ropa bien visibles.
                    Obtendrás las tres versiones juntas. Una comparativa al mes por cuenta.
                  </p>
                  <label className="mc-file">
                    {url ? <img src={url} alt="Referencia seleccionada" /> : <Upload />}
                    {candidate ? 'Cambiar foto' : 'Elegir mi foto'}
                    <small>JPG, PNG o WebP · Hasta 3,5 MB y 24 MP</small>
                    <input
                      type="file"
                      disabled={busy}
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        e.target.value = '';
                        agree(false);
                        warn('');
                        if (
                          !f.size ||
                          f.size > 3500000 ||
                          !['image/png', 'image/jpeg', 'image/webp'].includes(f.type)
                        ) {
                          pick(undefined);
                          warn('Revisa el tamaño y formato de la foto.');
                          return;
                        }
                        pick(f);
                      }}
                    />
                  </label>
                  <label className="mc-consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={busy}
                      onChange={(e) => agree(e.target.checked)}
                    />
                    Tengo permiso para usar la foto y enviarla a OpenAI para crear la comparativa.
                    La foto original se añadirá como referencia de mi pedido.
                  </label>
                  <p role="status">
                    {busy
                      ? 'Primero creamos tu Original y después la comparativa. Puede tardar unos minutos.'
                      : error}
                  </p>
                  <button
                    className="mc-action"
                    disabled={busy || !candidate || !consent}
                    onClick={generate}
                  >
                    {busy ? 'Generando…' : 'Crear mis tres versiones'}
                  </button>
                </>
              ) : mode === 'checking' ? (
                <p>Preparando el estudio…</p>
              ) : (
                <>
                  {mode === 'login' && (
                    <a
                      className="mc-action"
                      href={
                        '/login?redirect=' +
                        encodeURIComponent(
                          location.pathname +
                            '?version=' +
                            value +
                            '&cantidad=' +
                            (Number(new URLSearchParams(location.search).get('cantidad')) || 1) +
                            '#comparar'
                        )
                      }
                    >
                      Iniciar sesión para usar mi foto
                    </a>
                  )}
                  {mode === 'verify' && <p>Verifica tu correo y vuelve para usar tu foto.</p>}
                  <img
                    className="mc-art"
                    src={result?.src || result?.master || miniPhotos[0]}
                    alt={
                      result && !result.src
                        ? 'Figura Original'
                        : 'De izquierda a derecha, Esencial, Original y Premium'
                    }
                  />
                  <p>
                    {result
                      ? 'Vista orientativa con IA. Descárgala antes de salir.'
                      : 'Ejemplo de referencia. No se ha procesado ninguna foto tuya.'}{' '}
                    {result && !result.src
                      ? 'Solo se completó el Original. No se repetirá la generación automáticamente.'
                      : 'Compara el acabado. Las alturas reales se indican debajo.'}
                  </p>
                  <MiniSelector value={value} choose={choose} />
                  <button className="mc-action" onClick={() => modal.current?.close()}>
                    Elegir {editionFor(value).name}
                  </button>
                  {result?.master && (
                    <a className="mc-save" href={result.master} download="MINIYO-Original">
                      Descargar Original para el taller y Tripo
                    </a>
                  )}
                  {result?.src && (
                    <a className="mc-save" href={result.src} download="MINIYO-Attitude">
                      Descargar comparativa
                    </a>
                  )}
                </>
              )}
            </>
          )}
        </dialog>,
        document.body
      )}
    </>
  );
}
