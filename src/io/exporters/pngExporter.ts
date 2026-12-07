import { computeMapBoundingBox } from '../../core/geometry/textLayout';
import type { MapDocument } from '../../core/model/types';
import { renderStandaloneSvg } from './svgExporter';

export async function renderHiDpiPngBlob(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array> = {},
  scale = 2,
): Promise<Blob> {
  const svgMarkup = renderStandaloneSvg(doc, assetBlobs);
  const bbox = computeMapBoundingBox(doc, 72);

  // Ограничиваем максимальную сторону Canvas до 8192px для стабильности браузера
  const maxDimension = Math.max(bbox.width * scale, bbox.height * scale);
  const safeScale = maxDimension > 8192 ? (8192 / Math.max(bbox.width, bbox.height)) : scale;

  const canvasWidth = Math.max(1, Math.round(bbox.width * safeScale));
  const canvasHeight = Math.max(1, Math.round(bbox.height * safeScale));

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Не удалось растеризовать SVG в PNG'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D контекст недоступен');
    }

    ctx.fillStyle = doc.settings.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Не удалось сформировать PNG Blob'));
        },
        'image/png',
        1.0,
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function triggerFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
