// SPDX-License-Identifier: MIT

import { computeMapBoundingBox } from '../../core/geometry/textLayout';
import type { MapDocument } from '../../core/model/types';
import { renderStandaloneSvg } from './svgExporter';

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function escapePdfString(raw: string): string {
  // Безопасная ASCII-строка для PDF /Title (не-ASCII кодируем в UTF-16BE hex при необходимости)
  const isAscii = /^[\x20-\x7e]*$/.test(raw);
  if (isAscii) {
    return `(${raw.replace(/([\\()])/g, '\\$1')})`;
  }
  let hex = 'FEFF';
  for (let i = 0; i < raw.length; i++) {
    hex += raw.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

/**
 * Собирает корректный бинарный PDF 1.4 документ из готового JPEG-потока (`/DCTDecode`)
 * без внешних зависимостей, с точными смещениями `xref` и пропорциональными полями.
 */
export function buildPdfFromJpegBytes(params: {
  jpegBytes: Uint8Array;
  imgWidthPx: number;
  imgHeightPx: number;
  title?: string;
}): Uint8Array {
  const { jpegBytes, imgWidthPx, imgHeightPx, title = 'mindmapix' } = params;
  const enc = new TextEncoder();

  // Масштабируем страницу в PDF points (72 pt = 1 inch) с аккуратными полями 24pt,
  // подбирая комфортный печатный размер (A4 Landscape ~842x595pt и выше для широких карт)
  const marginPt = 24;
  const aspect = imgWidthPx / Math.max(1, imgHeightPx);
  const contentWidthPt = aspect >= 1 ? Math.max(794, Math.min(1600, imgWidthPx * 0.45)) : Math.max(547, Math.min(1150, imgWidthPx * 0.45));
  const contentHeightPt = contentWidthPt / aspect;
  const pageWidthPt = Number((contentWidthPt + marginPt * 2).toFixed(2));
  const pageHeightPt = Number((contentHeightPt + marginPt * 2).toFixed(2));

  const drawCmd = `q\n${contentWidthPt.toFixed(2)} 0 0 ${contentHeightPt.toFixed(2)} ${marginPt.toFixed(2)} ${marginPt.toFixed(2)} cm\n/Im0 Do\nQ\n`;
  const drawCmdBytes = enc.encode(drawCmd);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // obj 0
  let cursor = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.byteLength;
  };
  const pushText = (s: string) => pushBytes(enc.encode(s));

  // Header + binary comment marker
  pushText('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog
  offsets.push(cursor);
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages
  offsets.push(cursor);
  pushText('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // Object 3: Page
  offsets.push(cursor);
  pushText(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // Object 4: JPEG Image XObject
  offsets.push(cursor);
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(imgWidthPx)} /Height ${Math.round(imgHeightPx)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushText('\nendstream\nendobj\n');

  // Object 5: Page Content Stream
  offsets.push(cursor);
  pushText(`5 0 obj\n<< /Length ${drawCmdBytes.byteLength} >>\nstream\n`);
  pushBytes(drawCmdBytes);
  pushText('endstream\nendobj\n');

  // Object 6: Info metadata
  offsets.push(cursor);
  pushText(
    `6 0 obj\n<< /Title ${escapePdfString(title)} /Creator (mindmapix) /Producer (mindmapix PDF 1.4 Exporter) >>\nendobj\n`,
  );

  // Cross-reference table
  const xrefOffset = cursor;
  pushText(`xref\n0 ${offsets.length}\n`);
  pushText('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushText(`${String(offsets[i]!).padStart(10, '0')} 00000 n \n`);
  }

  pushText(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatUint8Arrays(chunks);
}

/**
 * Рендерит карту в готовый PDF-файл высокого разрешения (HiDPI 3x) для мгновенного скачивания.
 */
export async function renderMapPdfBlob(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array> = {},
  scale = 3,
): Promise<Blob> {
  const svgMarkup = renderStandaloneSvg(doc, assetBlobs);
  const bbox = computeMapBoundingBox(doc, 72);

  const maxDimension = Math.max(bbox.width * scale, bbox.height * scale);
  const safeScale = maxDimension > 6144 ? 6144 / Math.max(bbox.width, bbox.height) : scale;
  const canvasWidth = Math.max(1, Math.round(bbox.width * safeScale));
  const canvasHeight = Math.max(1, Math.round(bbox.height * safeScale));

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Не удалось растеризовать SVG для PDF'));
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

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Не удалось сформировать JPEG-поток для PDF'));
        },
        'image/jpeg',
        0.94,
      );
    });

    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const pdfBytes = buildPdfFromJpegBytes({
      jpegBytes,
      imgWidthPx: canvasWidth,
      imgHeightPx: canvasHeight,
      title: doc.meta.title || 'mindmapix',
    });

    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    return new Blob([copy], { type: 'application/pdf' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Открывает системный диалог печати / сохранения в 100% векторный PDF с выделяемым текстом
 * через скрытый iframe без всплывающих окон.
 */
export function printVectorMapToPdf(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array> = {},
): void {
  const svgMarkup = renderStandaloneSvg(doc, assetBlobs);
  const bbox = computeMapBoundingBox(doc, 72);
  const orientation = bbox.width >= bbox.height ? 'landscape' : 'portrait';
  const safeTitle = (doc.meta.title || 'mindmapix').replace(/[<>]/g, '');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!frameDoc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }

  frameDoc.open();
  frameDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${safeTitle}</title>
    <style>
      @page { size: ${orientation}; margin: 8mm; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: ${doc.settings.backgroundColor || '#ffffff'};
        display: flex;
        align-items: center;
        justify-content: center;
      }
      svg {
        max-width: 100%;
        max-height: 100vh;
        width: auto;
        height: auto;
      }
    </style>
  </head>
  <body>${svgMarkup}</body>
</html>`);
  frameDoc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 800);
  };
  iframe.contentWindow.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  }, 150);
}
