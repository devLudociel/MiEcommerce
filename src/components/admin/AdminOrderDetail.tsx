import OrderHistory from './OrderHistory';
import type {Entry} from '../../lib/production/history';
import { useBatch } from './useBatch';
import { transition } from '../../lib/production/batch';
import { OrderPhoto } from './OrderPhoto';
import GuestActions from './GuestActions';
import { isTrial } from '../../lib/production/trial';
import ApprovedImage from './ApprovedImage';
import ShippingTools from './ShippingTools';
import { PieceControls, Messages } from './PieceControls';
import { steps, currentStage, type Stage } from '../../lib/production/stages';
import OrderJourney from './OrderJourney';
import { missingFile, workflow } from '../../lib/production/flow';
import { figurePath, photoFilename, changeOrderStatus } from '../../lib/adminOrderActions';
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from '../../lib/firebase';
import { useEffect, useState } from 'react';
import Icon from '../ui/Icon';
import type { OrderData } from '../../lib/firebase';
import AccessibleModal from '../common/AccessibleModal';
import { useAuth } from '../hooks/useAuth';
import { notify } from '../../lib/notifications';
import { logger } from '../../lib/logger';
import OrderItemPreview from './OrderItemPreview';
import JSZip from 'jszip';
import { safeImageSrc } from '../../lib/placeholders';

// Interfaces for order items and customization
interface ImageTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

interface CustomizationField {
  priceModifier?: number;
  fieldId?: string;
  fieldLabel: string;
  value?: string | number;
  displayValue?: string;
  imageUrl?: string;
  imagePath?: string;
  imageTransform?: ImageTransform;
}

interface ItemCustomization {
  categoryName?: string;
  values?: CustomizationField[];
  /** Pedidos del configurador V2 guardan claves planas: option_*, designMode, placement… */
  [key: string]: unknown;
}

interface OrderItem {
  productSlug?: string;
  productionStage?: string;
  approvedAt?: string | null;
  approvedImage?: string | null;
  [key: string]: unknown;
  uploadedFiles?: string[];
  name: string;
  image?: string;
  variantName?: string;
  quantity: number;
  price: number;
  productionStatus?: 'pending' | 'in_production' | 'ready' | 'shipped';
  productionNotes?: string;
  customization?: ItemCustomization;
}

/**
 * Detalle de personalización para pedidos del configurador V2 (formato flat).
 * Los pedidos legacy usan `customization.values` y se renderizan aparte.
 */
function ConfiguratorDetails({ customization }: { customization: ItemCustomization }) {
  const lines: { label: string; value: string }[] = [];
  for (const [key, val] of Object.entries(customization)) {
    if (key.startsWith('option_') && key.endsWith('_label') && typeof val === 'string' && val) {
      lines.push({ label: key.slice(7, -6).replace(/_/g, ' '), value: val });
    }
  }
  if (typeof customization.placementLabel === 'string' && customization.placementLabel) {
    const size =
      typeof customization.placementSize === 'string' && customization.placementSize
        ? ` · ${customization.placementSize}`
        : '';
    lines.push({ label: 'Posición', value: customization.placementLabel + size });
  }
  if (typeof customization.designNotes === 'string' && customization.designNotes) {
    lines.push({ label: 'Notas de diseño', value: customization.designNotes });
  }

  const [photo, setPhoto] = useState('');
  const path = customization.uploadedImagePath;
  useEffect(() => {
    let current = true;
    setPhoto('');
    if (figurePath(path)) {
      getDownloadURL(ref(storage, path))
        .then((url) => {
          if (current) setPhoto(url);
        })
        .catch(() => {
          if (current) setPhoto('error');
        });
    }
    return () => {
      current = false;
    };
  }, [path]);
  const designMode = customization.designMode;
  const uploadedImage =
    typeof customization.uploadedImage === 'string' &&
    /^https?:\/\//.test(customization.uploadedImage)
      ? customization.uploadedImage
      : photo === 'error'
        ? null
        : photo;

  if (lines.length === 0 && !designMode) return null;

  return (
    <div className="space-y-1.5 mt-2">
      {designMode === 'send-later' && (
        <div className="p-2 bg-amber-100 border border-amber-300 rounded-lg text-sm font-bold text-amber-800">
          ⚠️ Diseño pendiente — el cliente lo envía tras el pedido. Contactar para recibir el
          archivo.
        </div>
      )}
      {designMode === 'need-design' && (
        <div className="p-2 bg-indigo-100 border border-indigo-300 rounded-lg text-sm font-bold text-indigo-800">
          🎨 Servicio de diseño contratado
        </div>
      )}
      {photo === 'error' && <p>No se pudo abrir la foto del pedido.</p>}
      {designMode === 'ready' && uploadedImage && (
        <p className="text-sm">
          <span className="font-semibold text-gray-700">Diseño del cliente:</span>{' '}
          <a
            href={uploadedImage}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-600 underline font-bold"
          >
            Ver / descargar archivo
          </a>
        </p>
      )}
      {lines.map((l) => (
        <p key={l.label} className="text-sm">
          <span className="font-semibold text-gray-700 capitalize">{l.label}:</span>{' '}
          <span className="text-gray-600">{l.value}</span>
        </p>
      ))}
    </div>
  );
}

const statusLabels: Record<string, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
  processing: 'En producción',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

const eur = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });

function extractStoragePath(url: string): string | null {
  if (!url) return null;
  if (url.startsWith('gs://')) {
    return url.replace(/^gs:\/\/[^/]+\//, '');
  }
  const parts = url.split('/o/');
  if (parts.length < 2) return null;
  return decodeURIComponent(parts[1]!.split('?')[0]!);
}

export default function AdminOrderDetail() {
  const [order, setOrder] = useState<
    | (Omit<OrderData, 'items'> & {
        items: OrderItem[];
        source?: string;activity?:Entry[];readyNotice?:string;paymentConfirmedAt?:unknown;stockCapturedAt?:unknown;
        customerPhone?: string;
        paymentInfo: OrderData['paymentInfo'] & { cardLast4?: string };
      })
    | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [orderId, setOrderId] = useState<string | null>(null);
  const { user, loading: authLoading } = useAuth();
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  // Modal state
  const [modal, setModal] = useState<{
    isOpen: boolean;
    type: 'info' | 'warning' | 'error' | 'success';
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: 'info',
    title: '',
    message: '',
  });

  // Production notes state - track editing per item
  const [editingNotes, setEditingNotes] = useState<Record<number, boolean>>({});
  const [notesContent, setNotesContent] = useState<Record<number, string>>({});

  // Tracking dialog: shown when item status is set to "shipped"
  const [trackingDialog, setTrackingDialog] = useState<{
    open: boolean;
    itemIndex: number | null;
    trackingNumber: string;
    carrier: string;
    trackingUrl: string;
  }>({ open: false, itemIndex: null, trackingNumber: '', carrier: 'Correos', trackingUrl: '' });

  const showModal = (
    type: 'info' | 'warning' | 'error' | 'success',
    title: string,
    message: string
  ) => {
    setModal({ isOpen: true, type, title, message });
  };

  const closeModal = () => {
    setModal({ ...modal, isOpen: false });
  };

  const resolveFieldPath = (field: CustomizationField): string | null => {
    if (field.imagePath) return field.imagePath;
    if (field.imageUrl && !field.imageUrl.startsWith('data:')) {
      return extractStoragePath(field.imageUrl);
    }
    return null;
  };

  const resolveFieldUrl = (field: CustomizationField): string | null => {
    if (field.imageUrl && field.imageUrl.startsWith('data:')) {
      return field.imageUrl;
    }
    const path = resolveFieldPath(field);
    if (path) {
      return signedUrls[path] || null;
    }
    return field.imageUrl || null;
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id') || window.location.pathname.split('/').pop();
    if (!id) {
      window.location.href = '/admin/orders';
      return;
    }
    setOrderId(id);
  }, []);

  useEffect(() => {
    if (authLoading || !orderId) {
      return;
    }

    if (!user) {
      showModal('error', 'Acceso no autorizado', 'Debes iniciar sesión como administrador.');
      setTimeout(() => {
        window.location.href = '/login';
      }, 1500);
      return;
    }

    void loadOrder(orderId);
  }, [authLoading, user, orderId]);

  useEffect(() => {
    if (!order || !user) return;

    const paths = new Set<string>();
    for (const item of order.items || []) {
      for (const field of item.customization?.values || []) {
        const path = resolveFieldPath(field as CustomizationField);
        if (path) paths.add(path);
      }
    }

    const pending = Array.from(paths).filter((path) => !signedUrls[path]);
    if (!pending.length) return;

    let active = true;

    const fetchSignedUrls = async () => {
      try {
        const token = await user.getIdToken();
        const collected: Record<string, string> = {};

        for (const path of pending) {
          const response = await fetch('/api/storage/get-signed-url', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ path }),
          });

          if (!response.ok) {
            logger.warn('[AdminOrderDetail] Failed to fetch signed URL', { path });
            continue;
          }

          const data = await response.json();
          if (data?.url) {
            collected[path] = data.url;
          }
        }

        if (active && Object.keys(collected).length) {
          setSignedUrls((prev) => ({ ...prev, ...collected }));
        }
      } catch (error) {
        logger.warn('[AdminOrderDetail] Error fetching signed URLs', { error: String(error) });
      }
    };

    void fetchSignedUrls();

    return () => {
      active = false;
    };
  }, [order, user, signedUrls]);

  async function loadOrder(id: string) {
    if (!user) {
      return;
    }
    try {
      setLoading(true);
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/get-order?id=${encodeURIComponent(id)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        showModal('error', 'Sin autorización', 'No tienes permisos para ver este pedido.');
        setTimeout(() => {
          window.location.href = '/admin/orders';
        }, 2000);
        return;
      }
      if (!res.ok) {
        showModal(
          'error',
          'Pedido no encontrado',
          'El pedido solicitado no existe o no tienes permisos para verlo.'
        );
        setTimeout(() => {
          window.location.href = '/admin/orders';
        }, 2000);
        return;
      }
      const data = await res.json();
      setOrder({
        ...data.order,
        id,
        paymentInfo: {
          ...data.order.paymentInfo,
          method: data.order.paymentInfo?.method || data.order.paymentMethod,
        },
        shippingInfo: data.order.shippingInfo && {
          ...data.order.shippingInfo,
          firstName: data.order.shippingInfo.firstName || data.order.shippingInfo.fullName,
        },
        items: (data.order.items ?? []).map(
          (item: OrderItem & { productName?: string; unitPrice?: number }) => ({
            ...item,
            name: item.name || item.productName || 'Producto personalizado',
            price: item.price ?? item.unitPrice ?? 0,
          })
        ),
      });
    } catch (e) {
      console.error('Error cargando pedido:', e);
      showModal(
        'error',
        'Error al cargar',
        'No se pudo cargar el pedido. Por favor, intenta de nuevo.'
      );
    } finally {
      setLoading(false);
    }
  }

  const [savingStatus, setSavingStatus] = useState(false);
  const [question, ask] = useState<{
    title: string;
    body: string;
    label: string;
    run: () => void;
  } | null>(null);
  async function handleStatusChange(newStatus: string, confirmed = false) {
    if (!orderId || savingStatus) return;
    if (!user) {
      showModal('error', 'Sesión expirada', 'Vuelve a iniciar sesión.');
      return;
    }
    if (!confirmed)
      return ask({
        title: 'Cambiar estado del pedido',
        label: 'Confirmar cambio',
        body:
          'Nuevo estado · ' +
          statusLabels[newStatus] +
          (isTrial(orderId)
            ? '. Simulación sin avisos.'
            : '. Se intentará avisar al cliente por correo.'),
        run: () => void handleStatusChange(newStatus, true),
      });
    setSavingStatus(true);
    try {
      const message = await changeOrderStatus(await user.getIdToken(), orderId, newStatus, false);
      await loadOrder(orderId);
      showModal('info', 'Estado actualizado', message);
    } catch {
      showModal(
        'error',
        'No se pudo confirmar el cambio',
        'Recarga el pedido antes de reintentar.'
      );
    } finally {
      setSavingStatus(false);
    }
  }

  const canConfirmPayment =
    !!order &&
    !isTrial(order.id) &&
    ['bizum', 'transfer', 'cash'].includes(order.paymentInfo?.method || '') &&
    (order.paymentStatus || 'pending') === 'pending' &&
    ['pending', 'processing', 'confirmed'].includes(order.status);
  async function handleConfirmPayment(confirmed = false) {
    if (!order || !orderId || !user || savingStatus) return;
    if (!confirmed)
      return ask({
        title: 'Registrar pago recibido',
        body:
          order.source === 'whatsapp'
            ? 'Confirma que ya has recibido ' + eur(order.total) + '. No se enviará ningún mensaje.'
            : `Comprueba en tu cuenta que han llegado ${Number(order.total).toFixed(2).replace('.', ',')} € con el concepto ${orderId.slice(0, 8)}. El cliente recibirá el correo de confirmación.`,
        label: 'Sí, lo he recibido',
        run: () => void handleConfirmPayment(true),
      });
    setSavingStatus(true);
    try {
      const response = await fetch('/api/admin/confirm-payment', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + (await user.getIdToken()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ orderId }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw Error(data.error);
      await loadOrder(orderId);
      showModal(
        data.completed ? 'info' : 'warning',
        'Pago registrado',
        data.completed
          ? 'El pedido ya se puede fabricar.'
          : 'El pago está guardado, pero no se completaron los avisos. Escribe tú al cliente.'
      );
    } catch (error) {
      notify.error(
        (error instanceof Error && error.message) || 'No se pudo registrar el pago. Recarga.'
      );
    } finally {
      setSavingStatus(false);
    }
  }

  const handleInvoiceDownload = async () => {
    if (!order) {
      return;
    }

    try {
      const headers: Record<string, string> = {};

      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`/api/generate-invoice?orderId=${order.id}`, {
        headers,
      });

      if (!response.ok) {
        throw new Error('No se pudo generar la factura');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Factura-${order.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify.success('Factura descargada correctamente');
    } catch (error) {
      logger.error('[AdminOrderDetail] Error downloading invoice', error);
      notify.error('No se pudo generar la factura. Intenta nuevamente.');
    }
  };

  /**
   * Descarga una imagen personalizada del cliente
   * Soporta URLs (Firebase Storage) y base64
   */
  const handleImageDownload = async (field: CustomizationField, itemName: string) => {
    try {
      const resolvedUrl = resolveFieldUrl(field);
      if (!resolvedUrl) {
        notify.error('No se pudo generar la descarga de la imagen.');
        return;
      }

      let blob: Blob;

      // Detectar si es base64 o URL
      if (resolvedUrl.startsWith('data:')) {
        // Es base64 - convertir directamente a blob
        const response = await fetch(resolvedUrl);
        blob = await response.blob();
      } else {
        // Es URL (Firebase Storage) - descargar con CORS
        const response = await fetch(resolvedUrl);
        if (!response.ok) {
          throw new Error('No se pudo descargar la imagen');
        }
        blob = await response.blob();
      }

      // Crear nombre de archivo descriptivo
      const timestamp = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
      const sanitizedItemName = itemName.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      const fieldLabel = field.fieldLabel || field.fieldId || 'imagen';
      const sanitizedFieldLabel = fieldLabel.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      const orderIdShort = order?.id?.slice(0, 8) || 'pedido';
      const fileName = `${orderIdShort}_${sanitizedItemName}_${sanitizedFieldLabel}_${timestamp}.jpg`;

      // Descargar
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      notify.success(`Imagen descargada: ${fileName}`);
      logger.info('[AdminOrderDetail] Image downloaded successfully', { fileName });
    } catch (error) {
      logger.error('[AdminOrderDetail] Error downloading image', error);
      notify.error('No se pudo descargar la imagen. Intenta nuevamente.');
    }
  };

  /**
   * Guarda las notas de producción de un item específico
   */
  const handleSaveProductionNotes = async (itemIndex: number) => {
    if (!orderId || !user) return;

    try {
      const notes = notesContent[itemIndex] || '';
      const token = await user.getIdToken();

      const response = await fetch('/api/admin/update-item-notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          orderId,
          itemIndex,
          notes,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to update notes');
      }

      // Actualizar el estado local
      if (order) {
        const updatedItems = [...order.items];
        updatedItems[itemIndex] = {
          ...updatedItems[itemIndex]!,
          productionNotes: notes,
        };
        setOrder({ ...order, items: updatedItems });
      }

      // Salir del modo edición
      setEditingNotes({ ...editingNotes, [itemIndex]: false });
      notify.success('Notas de producción guardadas');
      logger.info('[AdminOrderDetail] Production notes saved', { itemIndex });
    } catch (error) {
      logger.error('[AdminOrderDetail] Error saving production notes', error);
      notify.error('No se pudieron guardar las notas. Intenta nuevamente.');
    }
  };

  /**
   * Inicia la edición de notas para un item
   */
  const handleStartEditNotes = (itemIndex: number, currentNotes?: string) => {
    setEditingNotes({ ...editingNotes, [itemIndex]: true });
    setNotesContent({ ...notesContent, [itemIndex]: currentNotes || '' });
  };

  /**
   * Cancela la edición de notas para un item
   */
  const handleCancelEditNotes = (itemIndex: number) => {
    setEditingNotes({ ...editingNotes, [itemIndex]: false });
  };

  /**
   * Actualiza el estado de producción de un item específico en Firestore
   */
  const changeStage = async (itemIndex: number, stage: Stage, confirmed = false) => {
    const item = order?.items[itemIndex];
    if (!user || !orderId || !item || savingStatus || !order) return;
    if (
      !confirmed &&
      (stage === 'approved' ||
        (item.approvedAt && ['pending', 'design', 'waiting'].includes(stage)))
    )
      return ask({
        title: item.name + ' · ' + (itemIndex + 1) + ' de ' + order.items.length,
        body:
          stage === 'approved'
            ? isTrial(orderId)
              ? 'Simula la aprobación por WhatsApp solo para esta figura.'
              : '¿El cliente ha aprobado por WhatsApp el diseño de este artículo?'
            : 'Volver a diseño quitará la aprobación y la referencia a la imagen definitiva.',
        label: stage === 'approved' ? 'Confirmar aprobación' : 'Volver a diseño',
        run: () => void changeStage(itemIndex, stage, true),
      });
    setSavingStatus(true);
    try {
      const res = await fetch('/api/admin/update-item-status', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + (await user.getIdToken()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ orderId, itemIndex, stage, previous: currentStage(item) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success)
        return notify.error(data.error || 'No se pudo guardar la etapa.');
      await loadOrder(orderId);
      notify.success('Etapa guardada');
    } catch {
      notify.error('No se pudo confirmar la etapa. Actualiza la ficha.');
    } finally {
      setSavingStatus(false);
    }
  };
  const handleConfirmShipped = async () => {
    if (!orderId || !user || savingStatus) return;
    const { trackingNumber, carrier, trackingUrl } = trackingDialog;
    setSavingStatus(true);
    try {
      const response = await fetch('/api/update-order-tracking', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (await user.getIdToken()),
        },
        body: JSON.stringify({
          orderId,
          dispatch: true,
          carrier,
          trackingNumber: trackingNumber.trim() || undefined,
          trackingUrl: trackingUrl.trim() || undefined,
        }),
      });
      const receipt = await response.json();
      if (!response.ok || !receipt.success) throw Error();
      setTrackingDialog((d) => ({ ...d, open: false }));
      await loadOrder(orderId);
      showModal(
        'info',
        'Pedido enviado',
        isTrial(orderId)
          ? 'Salida simulada. No se envió ningún aviso.'
          : !trackingNumber.trim()
            ? 'Salida registrada sin seguimiento ni aviso automático.'
            : receipt.notified
              ? 'El servicio de correo aceptó el seguimiento.'
              : 'Seguimiento guardado. Comprueba el aviso al cliente antes de reenviarlo.'
      );
    } catch {
      notify.error(
        'No se pudo confirmar la salida. Comprueba el seguimiento y recarga el pedido antes de reintentar.'
      );
    } finally {
      setSavingStatus(false);
    }
  };

  /**
   * Descarga todas las imágenes personalizadas del pedido en un archivo ZIP
   * Útil para pedidos con múltiples productos personalizados
   */
  const handleBulkImageDownload = async () => {
    if (!order) return;
    if (!user) {
      notify.error('Debes iniciar sesión para descargar imágenes.');
      return;
    }

    try {
      // Buscar todas las imágenes en todos los items del pedido
      const imageData: Array<{ url: string; name: string }> = [];
      let itemIndex = 0;
      const token = await user.getIdToken();

      for (const item of order.items || []) {
        itemIndex++;
        const path = item.customization?.uploadedImagePath;
        if (figurePath(path)) {
          const url = await getDownloadURL(ref(storage, path));
          imageData.push({
            url,
            name: photoFilename(itemIndex, item.customization?.option_nombre_caja, path),
          });
        }
        if (Array.isArray(item.customization?.values)) {
          let fieldIndex = 0;
          for (const field of item.customization.values) {
            const resolvedUrl = resolveFieldUrl(field as CustomizationField);
            let imageUrl = resolvedUrl;

            if (!imageUrl) {
              const path = resolveFieldPath(field as CustomizationField);
              if (path) {
                const response = await fetch('/api/storage/get-signed-url', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ path }),
                });

                if (response.ok) {
                  const data = await response.json();
                  imageUrl = data?.url || null;
                }
              }
            }

            if (imageUrl) {
              fieldIndex++;
              const sanitizedItemName = item.name.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
              const fieldLabel = field.fieldLabel || field.fieldId || 'imagen';
              const sanitizedFieldLabel = fieldLabel.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
              const fileName = `${itemIndex}_${sanitizedItemName}_${fieldIndex}_${sanitizedFieldLabel}.jpg`;
              imageData.push({ url: imageUrl, name: fileName });
            }
          }
        }
      }

      if (imageData.length === 0) {
        notify.warning('Este pedido no tiene imágenes personalizadas para descargar');
        return;
      }

      notify.info(`Preparando ${imageData.length} imagen(es) para descargar...`);
      logger.info('[AdminOrderDetail] Starting bulk download', { count: imageData.length });

      // Crear ZIP
      const zip = new JSZip();
      const timestamp = new Date().toISOString().split('T')[0];
      const orderIdShort = order.id?.slice(0, 8) || 'pedido';

      // Descargar todas las imágenes y agregarlas al ZIP
      let successCount = 0;
      let failCount = 0;

      for (const { url, name } of imageData) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error('Download failed');
          const blob = await response.blob();
          zip.file(name, blob);
          successCount++;
        } catch (error) {
          logger.warn('[AdminOrderDetail] Failed to download image', { url, error });
          failCount++;
        }
      }

      if (successCount === 0) {
        notify.error('No se pudo descargar ninguna imagen. Verifica la conexión.');
        return;
      }

      // Generar archivo ZIP
      notify.info('Generando archivo ZIP...');
      const zipBlob = await zip.generateAsync({ type: 'blob' });

      // Descargar ZIP
      const zipUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = zipUrl;
      link.download = `${orderIdShort}_imagenes_pedido_${timestamp}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(zipUrl);

      const message =
        failCount > 0
          ? `${successCount} imágenes descargadas (${failCount} fallaron)`
          : `${successCount} imágenes descargadas correctamente`;

      notify.success(message);
      logger.info('[AdminOrderDetail] Bulk download completed', { successCount, failCount });
    } catch (error) {
      logger.error('[AdminOrderDetail] Error in bulk download', error);
      notify.error('Error al crear el archivo ZIP. Intenta nuevamente.');
    }
  };

  const batchRows = (order?.items ?? []).map((piece, itemIndex) => ({
    orderId: orderId || '',
    itemIndex,
    label: String(piece.customization?.option_nombre_caja || piece.name) + ' · ' + (itemIndex + 1),
    ...transition(piece, !!order && workflow(order).paid, missingFile(piece)),
  }));
  const batch = useBatch(batchRows, savingStatus || loading, async () => {
    if (orderId) await loadOrder(orderId);
  });
  const canBatch = workflow(order ?? {}).active && batchRows.length > 1;
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600">Cargando pedido...</p>
        </div>
      </div>
    );
  }

  if (!order) return null;

  const asDate = (date: unknown) => {
    const value = date as { toDate?: () => Date; seconds?: number; _seconds?: number } | null;
    if (value?.toDate) return value.toDate();
    const seconds = value?.seconds ?? value?._seconds;
    const parsed =
      typeof seconds === 'number'
        ? new Date(seconds * 1000)
        : new Date(typeof date === 'string' ? date : NaN);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  };
  const orderDate = asDate(order.createdAt);
 const entries:Entry[]=[];
 if(orderDate)entries.push({at:orderDate.toISOString(),title:'Pedido recibido',detail:order.source==='whatsapp'?'WhatsApp':'Tienda'});
 const paidAt=asDate(order.paymentConfirmedAt)||asDate(order.stockCapturedAt);
 if(paidAt&&workflow(order).paid)entries.push({at:paidAt.toISOString(),title:'Pago confirmado',detail:eur(order.total)});
 if(Array.isArray(order.activity))entries.push(...order.activity);

  return (
    <>
      <AccessibleModal
        isOpen={modal.isOpen}
        onClose={closeModal}
        title={modal.title}
        type={modal.type}
      >
        {modal.message}
      </AccessibleModal>

      {question && (
        <AccessibleModal
          isOpen
          title={question.title}
          onClose={() => ask(null)}
          onConfirm={question.run}
          confirmText={question.label}
          cancelText="Cancelar"
        >
          {question.body}
        </AccessibleModal>
      )}
      {/* Tracking dialog — shown when marking an item as shipped */}
      {trackingDialog.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h2 className="text-xl font-black text-gray-800 mb-1 flex items-center gap-2">
              📦 Marcar como Enviado
            </h2>
            <p className="text-sm text-gray-500 mb-5">
              {isTrial(order.id) ? (
                'Salida de prueba sin avisos. Puedes utilizar un seguimiento ficticio.'
              ) : (
                <>
                  Se registrará la salida del pedido completo. Antes de escribir por WhatsApp,
                  comprueba los avisos automáticos de envío. Con número de seguimiento intentaremos
                  avisar al cliente. Sin número se guardará sin aviso.
                </>
              )}
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">
                  Transportista <span className="text-red-500">*</span>
                </label>
                <select
                  value={trackingDialog.carrier}
                  onChange={(e) => setTrackingDialog((d) => ({ ...d, carrier: e.target.value }))}
                  className="w-full px-3 py-2.5 border-2 border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none text-sm"
                >
                  {[
                    'Correos',
                    'Correos Express',
                    'Seur',
                    'MRW',
                    'GLS',
                    'DHL',
                    'UPS',
                    'Nacex',
                    'Otro',
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">
                  Número de seguimiento
                </label>
                <input
                  type="text"
                  placeholder="Ej: ES123456789ES"
                  value={trackingDialog.trackingNumber}
                  onChange={(e) =>
                    setTrackingDialog((d) => ({ ...d, trackingNumber: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 border-2 border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">
                  URL de seguimiento <span className="text-gray-400 font-normal">(opcional)</span>
                </label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={trackingDialog.trackingUrl}
                  onChange={(e) =>
                    setTrackingDialog((d) => ({ ...d, trackingUrl: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 border-2 border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none text-sm"
                />
              </div>

              {!isTrial(order.id) && trackingDialog.trackingNumber.trim() && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-sm text-indigo-700">
                  ✉️ Se enviará un email con el número de seguimiento al cliente
                </div>
              )}
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setTrackingDialog((d) => ({ ...d, open: false }))}
                className="flex-1 px-4 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all text-sm"
              >
                Cancelar
              </button>
              <button
                disabled={
                  savingStatus ||
                  (!!trackingDialog.trackingUrl.trim() && !trackingDialog.trackingNumber.trim())
                }
                onClick={handleConfirmShipped}
                className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all text-sm flex items-center justify-center gap-2"
              >
                <Icon name="package" className="w-4 h-4" />
                Confirmar Envío
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ia-desk min-h-screen bg-gray-50 py-8">
        <div className="container mx-auto px-6 max-w-6xl">
          <div className="mb-8">
            <a
              href="/admin/orders"
              className="inline-flex items-center gap-2 text-cyan-600 hover:text-cyan-700 font-bold mb-4"
            >
              <Icon name="arrow-left" className="w-4 h-4" /> Pedidos
            </a>
            <h1 className="text-4xl font-black text-gray-800 mb-2">
              Pedido #{order.id?.slice(0, 8)} {order.source === 'whatsapp' ? '· WhatsApp' : ''}
            </h1>
            <p className="text-gray-600">
              <b>
                {order.shippingInfo?.firstName} {order.shippingInfo?.lastName} · {eur(order.total)}
              </b>{' '}
              ·{' '}
              {orderDate?.toLocaleDateString('es-ES', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
            <nav className="order-jumps" aria-label="Secciones del pedido">
              <a href="#articulos">Productos ↓</a>
              {orderId && <a href="#historial">Historial ↓</a>}
            </nav>
          </div>

          {isTrial(order.id) && (
            <p className="bg-amber-100 rounded-xl p-4 font-bold">
              PRUEBA · Pack de Reyes · 149,90 € simulados. Sin cobro, factura ni avisos automáticos.
              Los cambios se guardan en Firebase.
            </p>
          )}
          {user &&
            order.id &&
            !isTrial(order.id) &&
            (!order.userId || order.userId === 'guest') && (
              <GuestActions
                phone={order.source === 'whatsapp' ? order.shippingInfo?.phone : undefined}
                id={order.id}
                email={order.shippingInfo?.email}
                token={() => user.getIdToken()}
              />
            )}
          <OrderJourney
            order={order}
            busy={savingStatus || batch.busy}
            onDeliver={() => void handleStatusChange('delivered')}
            onShip={() =>
              setTrackingDialog({
                open: true,
                itemIndex: null,
                trackingNumber: order.trackingNumber || '',
                carrier: /mrw/i.test(order.carrier || workflow(order).method) ? 'MRW' : 'Correos',
                trackingUrl: order.trackingUrl || '',
              })
            }
          />
          {!workflow(order).pickup &&
            !['cancelled', 'canceled', 'refunded'].includes(order.status) && (
              <details className="ia-fold" open={workflow(order).canShip}>
                <summary>Preparar paquete y etiqueta</summary>
                <ShippingTools key={order.id} order={order} uid={user?.uid} />
              </details>
            )}
          {workflow(order).stage === 2 && (
            <Messages
              key="ready"
              demo={isTrial(order.id)}
              phone={order.shippingInfo?.phone || order.customerPhone}
              messages={{
                ready:
                  '¡Hola! 😊 Ya tenemos listo tu pedido de ImprimeArte' +
                  (order.items.length > 1 ? ' con los ' + order.items.length + ' artículos' : '') +
                  '. ' +
                  (workflow(order).pickup
                    ? '¿Cuándo te viene bien recogerlo?'
                    : 'Te pasaremos el seguimiento cuando salga.'),
              }}
            />
          )}
          {order.trackingNumber && order.status === 'shipped' && (
            <Messages
              demo={isTrial(order.id)}
              phone={order.shippingInfo?.phone || order.customerPhone}
              messages={{
                tracking:
                  '¡Hola! 😊 Tu pedido de ImprimeArte ya ha salido con ' +
                  (order.carrier || 'el transportista') +
                  '. El número de seguimiento es ' +
                  order.trackingNumber +
                  '. ' +
                  (order.trackingUrl || ''),
              }}
            />
          )}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white rounded-2xl shadow-lg p-6">
                <h2 id="articulos" tabIndex={-1} className="text-2xl font-black text-gray-800 mb-4 inline-flex items-center gap-2">
                  <Icon name="package" className="w-6 h-6" /> Productos
                </h2>

                {canBatch && batch.toolbar}
                <div className="space-y-4">
                  {(order.items || []).map((item: OrderItem, index: number) => (
                    <div className="ia-batch-row" key={index}>
                      {canBatch && batch.check(batchRows[index]!)}
                      <details className="ia-piece">
                        <summary>
                          <img src={safeImageSrc(item.image)} alt="" width={46} height={46} />
                          <span>
                            <b>
                              {index + 1}.{' '}
                              {String(item.customization?.option_nombre_caja || item.name)}
                            </b>
                            <small>
                              {item.quantity > 1 ? item.quantity + ' × ' : ''}
                              {item.customization?.option_nombre_caja ? item.name : 'Artículo'}
                            </small>
                          </span>
                          <em data-stage={currentStage(item)}>
                            {order.status === 'delivered'
                              ? 'Entregado'
                              : order.status === 'shipped'
                                ? 'Enviado'
                                : steps[currentStage(item)]}
                          </em>
                        </summary>
                        <div className="min-w-0">
                          {order.source === 'whatsapp' &&
                            orderId &&
                            workflow(order).active &&
                            item.customization?.designMode === 'send-later' && (
                              <OrderPhoto
                                id={orderId}
                                index={index}
                                reload={() => void loadOrder(orderId)}
                              />
                            )}
                          <PieceControls
                            piece={{
                              ...item,
                              name: item.name.endsWith(
                                ' · ' + item.customization?.option_nombre_caja
                              )
                                ? item.name
                                : [item.name, item.customization?.option_nombre_caja]
                                    .filter(Boolean)
                                    .join(' · '),
                            }}
                            position={index + 1}
                            demo={isTrial(order.id)}
                            phone={order.shippingInfo?.phone || order.customerPhone}
                            customer={order.shippingInfo?.firstName}
                            closed={!workflow(order).active || item.productionStatus === 'shipped'}
                            busy={savingStatus || batch.busy}
                            change={(s) => void changeStage(index, s)}
                          />
                          <details className="ia-files">
                            <summary>Fotos, personalización y notas</summary>
                            {item.approvedAt && orderId && user && (
                              <ApprovedImage
                                key={item.approvedAt}
                                id={orderId}
                                line={index}
                                approval={item.approvedAt}
                                exists={!!item.approvedImage}
                                closed={
                                  !workflow(order).active || item.productionStatus === 'shipped'
                                }
                                token={() => user.getIdToken()}
                              />
                            )}
                            {item.variantName && (
                              <p className="text-sm text-gray-500">Variante: {item.variantName}</p>
                            )}

                            {/* Detalles de personalización */}
                            {item.customization && (
                              <div className="mt-3 p-3 bg-purple-50 border-l-4 border-purple-500 rounded-lg">
                                <p className="text-sm text-purple-700 font-bold mb-2 flex items-center gap-2">
                                  <Icon name="sparkles" className="w-4 h-4" />
                                  Personalizado - {item.customization.categoryName || 'Producto'}
                                </p>

                                {/* Valores de personalización */}
                                {item.customization.values && (
                                  <div className="space-y-2 mt-2">
                                    {item.customization.values.map(
                                      (field: CustomizationField, idx: number) => {
                                        const resolvedUrl = resolveFieldUrl(field);

                                        return (
                                          <div key={idx} className="text-sm">
                                            <span className="font-semibold text-gray-700">
                                              {field.fieldLabel}:
                                            </span>

                                            {/* Si tiene imagen, mostrarla */}
                                            {resolvedUrl ? (
                                              <div className="mt-2 ml-4">
                                                <div className="flex items-start gap-3">
                                                  <img
                                                    src={resolvedUrl}
                                                    alt={field.fieldLabel}
                                                    className="w-32 h-32 object-contain border-2 border-purple-200 rounded-lg bg-white flex-shrink-0"
                                                  />

                                                  {/* Botón de descarga */}
                                                  <button
                                                    onClick={() =>
                                                      handleImageDownload(field, item.name)
                                                    }
                                                    className="px-3 py-2 bg-cyan-500 text-white rounded-lg font-bold hover:bg-cyan-600 transition-all flex items-center gap-2 text-sm flex-shrink-0"
                                                    title="Descargar imagen del cliente para editar y producir"
                                                  >
                                                    <Icon name="download" className="w-4 h-4" />
                                                    Descargar
                                                  </button>
                                                </div>

                                                {/* Mostrar transformaciones si existen */}
                                                {field.imageTransform && (
                                                  <div className="mt-2 text-xs text-gray-600 space-y-0.5">
                                                    <p>
                                                      • X={field.imageTransform.x.toFixed(1)}%, Y=
                                                      {field.imageTransform.y.toFixed(1)}%
                                                    </p>
                                                    <p>
                                                      • Escala:{' '}
                                                      {(field.imageTransform.scale * 100).toFixed(
                                                        0
                                                      )}
                                                      %
                                                    </p>
                                                    {field.imageTransform.rotation !== 0 && (
                                                      <p>
                                                        • Rotación: {field.imageTransform.rotation}°
                                                      </p>
                                                    )}
                                                  </div>
                                                )}
                                              </div>
                                            ) : (
                                              /* Si es un valor simple (color, talla, etc.) */
                                              <span className="ml-2 text-gray-600">
                                                {field.displayValue || field.value}
                                              </span>
                                            )}

                                            {/* Mostrar precio adicional si existe */}
                                            {field.priceModifier && field.priceModifier > 0 && (
                                              <span className="ml-2 text-xs text-green-600">
                                                (+{eur(field.priceModifier)})
                                              </span>
                                            )}
                                          </div>
                                        );
                                      }
                                    )}
                                  </div>
                                )}

                                {/* Detalle configurador V2 (formato flat, sin `values`) */}
                                <ConfiguratorDetails customization={item.customization} />

                                {/* Preview visual del mockup */}
                                <OrderItemPreview item={item} signedUrls={signedUrls} />
                              </div>
                            )}

                            <div className="flex items-center justify-between mt-3">
                              <span className="text-gray-600">
                                Cantidad: <strong>{item.quantity}</strong>
                              </span>
                              <span className="text-gray-600">
                                Precio unitario: <strong>{eur(item.price)}</strong>
                              </span>
                              <span className="font-bold text-cyan-600 text-lg">
                                {eur(Number(item.price ?? 0) * Number(item.quantity ?? 0))}
                              </span>
                            </div>

                            {/* Notas de producción internas */}
                            <div className="mt-4 pt-4 border-t border-gray-200">
                              <div className="flex items-center gap-2 mb-2">
                                <Icon name="pen" className="w-4 h-4 text-orange-600" />
                                <span className="font-bold text-sm text-gray-700">
                                  Notas de Producción (Interno)
                                </span>
                              </div>

                              {editingNotes[index] ? (
                                /* Modo edición */
                                <div className="space-y-2">
                                  <textarea
                                    value={notesContent[index] || ''}
                                    onChange={(e) =>
                                      setNotesContent({ ...notesContent, [index]: e.target.value })
                                    }
                                    placeholder="Ej: Usar tela premium, Cliente pidió entrega urgente, Revisar colores antes de imprimir..."
                                    className="w-full px-3 py-2 border-2 border-orange-300 rounded-lg focus:border-orange-500 focus:ring-2 focus:ring-orange-200 outline-none resize-none text-sm"
                                    rows={3}
                                  />
                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => handleSaveProductionNotes(index)}
                                      className="px-3 py-1.5 bg-green-500 text-white rounded-lg font-bold hover:bg-green-600 transition-all text-sm flex items-center gap-1"
                                    >
                                      <Icon name="save" className="w-4 h-4" />
                                      Guardar
                                    </button>
                                    <button
                                      onClick={() => handleCancelEditNotes(index)}
                                      className="px-3 py-1.5 bg-gray-200 text-gray-700 rounded-lg font-bold hover:bg-gray-300 transition-all text-sm"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                /* Modo lectura */
                                <div>
                                  {item.productionNotes ? (
                                    <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 relative group">
                                      <p className="text-sm text-gray-700 whitespace-pre-wrap">
                                        {item.productionNotes}
                                      </p>
                                      <button
                                        onClick={() =>
                                          handleStartEditNotes(index, item.productionNotes)
                                        }
                                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity px-2 py-1 bg-orange-500 text-white rounded text-xs font-bold hover:bg-orange-600"
                                      >
                                        Editar
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => handleStartEditNotes(index)}
                                      className="w-full px-3 py-2 border-2 border-dashed border-orange-300 rounded-lg text-orange-600 hover:bg-orange-50 hover:border-orange-400 transition-all text-sm font-medium flex items-center justify-center gap-2"
                                    >
                                      <Icon name="plus" className="w-4 h-4" />
                                      Agregar notas para el equipo de producción
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </details>
                        </div>
                      </details>
                    </div>
                  ))}
                </div>

                <div className="mt-6 pt-6 border-t-2 border-gray-200 space-y-2">
                  <div className="flex justify-between text-gray-700">
                    <span>Subtotal:</span>
                    <span className="font-bold">{eur(order.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-gray-700">
                    <span>Envío:</span>
                    <span className="font-bold">
                      {Number(order.shipping ?? 0) === 0 ? 'GRATIS' : eur(order.shipping)}
                    </span>
                  </div>
                  <div className="flex justify-between text-2xl font-black text-gray-800 pt-3 border-t-2 border-gray-200">
                    <span>Total:</span>
                    <span className="text-cyan-600">{eur(order.total)}</span>
                  </div>
                </div>
              </div>

              <details className="ia-fold">
                <summary>Cliente y dirección</summary>

                <div className="space-y-2 text-gray-700">
                  <p className="font-bold text-lg">
                    {order.shippingInfo?.firstName || '—'} {order.shippingInfo?.lastName || ''}
                  </p>
                  <p>{order.shippingInfo?.address || '—'}</p>
                  <p>
                    {order.shippingInfo?.zipCode || ''} {order.shippingInfo?.city || ''},{' '}
                    {order.shippingInfo?.state || ''}
                  </p>
                  <p>{order.shippingInfo?.country || ''}</p>
                  <div className="pt-3 border-t border-gray-200 mt-3">
                    <p className="text-sm">
                      <strong>Email:</strong> {order.shippingInfo?.email || '—'}
                    </p>
                    <p className="text-sm">
                      <strong>Teléfono:</strong> {order.shippingInfo?.phone || '—'}
                    </p>
                  </div>
                  {order.shippingInfo?.notes && (
                    <div className="pt-3 border-t border-gray-200 mt-3">
                      <p className="text-sm font-bold">Notas del cliente:</p>
                      <p className="text-sm italic text-gray-600">{order.shippingInfo?.notes}</p>
                    </div>
                  )}
                </div>
              </details>
            </div>
            <div className="space-y-4">
              {orderId && !isTrial(orderId) && order.paymentStatus === "paid" && <a className="block rounded-xl border p-4 font-bold text-purple-800" href={"/admin/rentabilidad?pedido="+encodeURIComponent(orderId)}>Costes y rentabilidad del pedido →</a>}
              {orderId&&<div id="historial" tabIndex={-1}><OrderHistory entries={entries} notice={workflow(order).stage===2?order.readyNotice:undefined} id={orderId} reload={()=>loadOrder(orderId)}/></div>}
              <details className="ia-fold" open={!workflow(order).paid}>
                <summary>
                  Pago · {order.paymentStatus === 'paid' ? 'Confirmado' : 'Revisar'}
                </summary>

                <p className="text-gray-700 font-medium">
                  {order.paymentInfo?.method === 'card' && 'Tarjeta'}
                  {order.paymentInfo?.method === 'bizum' && 'Bizum'}
                  {order.paymentInfo?.method === 'paypal' && 'PayPal'}
                  {order.paymentInfo?.method === 'transfer' && 'Transferencia'}
                  {order.paymentInfo?.method === 'cash' && 'Efectivo'}
                </p>
                {order.paymentInfo?.cardLast4 && (
                  <p className="text-sm text-gray-500 mt-1">
                    Tarjeta terminada en: ****{order.paymentInfo?.cardLast4}
                  </p>
                )}
                <div className="mt-4 pt-4 border-t border-gray-200">
                  <p className="text-sm text-gray-600">
                    <strong>Estado de pago:</strong>
                  </p>
                  <span
                    className={`inline-block mt-1 px-3 py-1 rounded-full text-sm font-bold ${order.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}
                  >
                    {isTrial(order.id)
                      ? 'Simulado'
                      : order.paymentStatus === 'paid'
                        ? 'Pagado'
                        : 'Pendiente'}
                  </span>
                  {canConfirmPayment && (
                    <button
                      type="button"
                      disabled={savingStatus}
                      onClick={() => void handleConfirmPayment()}
                      className="mt-4 w-full px-4 py-3 bg-green-700 text-white rounded-xl font-bold hover:bg-green-800 disabled:opacity-60"
                    >
                      He recibido el pago
                    </button>
                  )}
                </div>
              </details>
              <details className="ia-fold">
                <summary>Estado · {statusLabels[order.status] || order.status}</summary>

                <select
                  disabled={savingStatus}
                  value={order.status}
                  onChange={(e) => handleStatusChange(e.target.value)}
                  className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl font-bold text-lg focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 outline-none"
                >
                  {Object.entries(statusLabels).map(([status, label]) => (
                    <option
                      disabled={['paid', 'shipped', 'delivered'].includes(status)}
                      key={status}
                      value={status}
                    >
                      {label}
                    </option>
                  ))}
                </select>
                <p className="text-sm text-gray-500 mt-2">
                  Última actualización:{' '}
                  {asDate(order.updatedAt)?.toLocaleString('es-ES') ?? 'No disponible'}
                </p>
              </details>
              <details className="ia-fold">
                <summary>Archivos, factura y contacto</summary>

                <div className="space-y-3">
                  {/* Descarga masiva de imágenes - destacado */}
                  {(() => {
                    const imageCount = (order.items || []).reduce((count, item) => {
                      if (figurePath(item.customization?.uploadedImagePath)) count++;
                      if (Array.isArray(item.customization?.values)) {
                        return (
                          count +
                          item.customization.values.filter((f) => f.imageUrl || f.imagePath).length
                        );
                      }
                      return count;
                    }, 0);

                    return imageCount > 0 ? (
                      <button
                        onClick={handleBulkImageDownload}
                        className="w-full px-4 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-xl font-bold hover:from-green-600 hover:to-emerald-700 transition-all flex items-center justify-center gap-2 shadow-lg"
                        title={`Descargar ${imageCount} imagen(es) en un archivo ZIP`}
                      >
                        <Icon name="download" className="w-5 h-5" />
                        Descargar Todas las Imágenes ({imageCount})
                      </button>
                    ) : null;
                  })()}

                  <button
                    onClick={() => window.print()}
                    className="w-full px-4 py-3 bg-gray-200 text-gray-700 rounded-xl font-bold hover:bg-gray-300 transition-all flex items-center justify-center gap-2"
                  >
                    <Icon name="printer" className="w-5 h-5" /> Imprimir Pedido
                  </button>
                  {!isTrial(order.id) && (
                    <button
                      onClick={handleInvoiceDownload}
                      className="w-full px-4 py-3 bg-purple-500 text-white rounded-xl font-bold hover:bg-purple-600 transition-all text-center flex items-center justify-center gap-2"
                    >
                      <Icon name="file-text" className="w-5 h-5" /> Descargar Factura PDF
                    </button>
                  )}
                  <a
                    href={`mailto:${order.shippingInfo?.email || ''}?subject=Actualización de tu pedido ${order.id}`}
                    className="block w-full px-4 py-3 bg-cyan-500 text-white rounded-xl font-bold hover:bg-cyan-600 transition-all text-center flex items-center justify-center gap-2"
                  >
                    <Icon name="mail" className="w-5 h-5" /> Enviar Email
                  </a>
                </div>
              </details>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
