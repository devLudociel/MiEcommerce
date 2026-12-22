const attributeNames: Record<string, string> = {
  estilo: 'Estilo',
  tamano: 'Tamaño',
  mascota: 'Extra',
  bebe: 'Extra',
  envoltorio: 'Extra',
  tarjeta: 'Extra',
  paisaje: 'Extra',
  color_caja: 'Caja',
  nombre_caja: 'Nombre en la caja',
  mensaje_caja: 'Mensaje',
  detalles: 'Detalles',
  size: 'Talla',
  color: 'Color',
  print_type: 'Estampado',
  print_colors: 'Número de colores',
};
import type { CartItem } from '../../store/cartStore';

interface Props {
  customization: CartItem['customization'];
}

export default function CustomizationDetails({ customization }: Props) {
  if (!customization || Object.keys(customization).length === 0) return null;

  const lines: { label: string; value: string }[] = [];

  // New format: option_<groupId>_label fields
  const optionKeys = Object.keys(customization).filter(
    (k) => k.startsWith('option_') && k.endsWith('_label')
  );
  for (const key of optionKeys) {
    const groupId = key.slice('option_'.length, -'_label'.length);
    const label =
      attributeNames[groupId] ??
      groupId.charAt(0).toUpperCase() + groupId.slice(1).replaceAll('_', ' ');
    const val = customization[key];
    if (val)
      lines.push({
        label: groupId === 'tamano' && String(val).startsWith('MINIYO') ? 'Versión' : label,
        value: String(val),
      });
  }

  for (const id of ['nombre_caja', 'mensaje_caja', 'detalles']) {
    const value = customization['option_' + id];
    if (value && !customization['option_' + id + '_label']) {
      lines.push({ label: attributeNames[id]!, value: String(value) });
    }
  }

  // Legacy: variantLabel / variant / size
  if (optionKeys.length === 0) {
    if (customization.selectedVariantLabel || customization.variantLabel) {
      lines.push({
        label: 'Variante',
        value: String(customization.selectedVariantLabel || customization.variantLabel),
      });
    }
    if (customization.selectedSize || customization.size) {
      lines.push({
        label: 'Tamaño',
        value: String(customization.selectedSize || customization.size),
      });
    }
  }

  // Sheets info
  if (customization.sheets) {
    const sheetsNum = Number(customization.sheets);
    lines.push({ label: 'Hojas', value: `${sheetsNum} ${sheetsNum === 1 ? 'hoja' : 'hojas'}` });
  }

  // Placement
  if (customization.placementLabel || customization.placement) {
    const val = [
      customization.placementLabel || customization.placement,
      customization.placementSize,
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push({ label: 'Posición', value: val as string });
  }

  // Design
  if (
    customization.designMode === 'ready' &&
    (customization.designFileName || customization.uploadedImage)
  ) {
    lines.push({
      label: 'Diseño',
      value: String(customization.designFileName || 'Archivo adjunto'),
    });
  } else if (customization.designMode === 'need-design') {
    lines.push({ label: 'Diseño', value: 'Servicio de diseño incluido' });
  } else if (customization.designMode === 'send-later') {
    lines.push({ label: 'Diseño', value: 'Pendiente de enviar tras el pedido' });
  }

  if (customization.designNotes) {
    lines.push({ label: 'Notas', value: String(customization.designNotes) });
  }

  const designFileUrl: string | undefined = customization.designFileUrl as string | undefined;

  if (lines.length === 0 && !designFileUrl) return null;

  return (
    <div className="mt-2 space-y-1">
      {designFileUrl && (
        <div className="flex items-center gap-2 p-2 bg-indigo-50 rounded border border-indigo-200">
          <img
            src={designFileUrl}
            alt="Diseño"
            className="w-10 h-10 object-contain rounded border border-indigo-200"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <span className="text-xs text-indigo-700 font-medium">Diseño adjunto</span>
        </div>
      )}
      {lines.length > 0 && (
        <div className="text-xs text-gray-600 space-y-0.5">
          {lines.map((line) => (
            <div key={line.label} className="flex items-start gap-1">
              <span className="font-medium text-gray-700 shrink-0">{line.label}:</span>
              <span className="text-gray-600 min-w-0 break-words">{line.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
