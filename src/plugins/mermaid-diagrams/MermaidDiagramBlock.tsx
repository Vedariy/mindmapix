// SPDX-License-Identifier: Apache-2.0

import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  Maximize2,
  Pencil,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  detectMermaidDiagramType,
  inferMermaidTitle,
  renderMermaidDiagram,
  renderMermaidSvgToPngBlob,
  type MermaidRenderOutput,
} from './mermaidEngine';
import {
  computeProportionalFitScale,
  dispatchExtractMermaidToCanvas,
  dispatchOpenMermaidStudio,
} from './mermaidModel';

export interface MermaidDiagramBlockProps {
  code: string;
  isDark: boolean;
  sourceFileName?: string;
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
  /** Показать кнопку открытия в Mermaid Studio (для создания/редактирования узла) */
  allowStudioOpen?: boolean;
  /** Компактный режим (например, для превью в инспекторе) */
  compact?: boolean;
}

function buildDownloadBaseName(code: string, sourceFileName?: string): string {
  const title = inferMermaidTitle(code, sourceFileName?.replace(/\.(md|markdown|mmd|mermaid)$/i, ''));
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'mermaid-diagram';
}

export const MermaidDiagramBlock: React.FC<MermaidDiagramBlockProps> = ({
  code,
  isDark,
  sourceFileName,
  onExtractFileToCanvas,
  allowStudioOpen = true,
  compact = false,
}) => {
  const [viewMode, setViewMode] = useState<'diagram' | 'code'>('diagram');
  const [rendered, setRendered] = useState<MermaidRenderOutput | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [extracted, setExtracted] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxFit, setLightboxFit] = useState(true);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxViewportSize, setLightboxViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? Math.max(320, window.innerWidth - 72) : 1200,
    height: typeof window !== 'undefined' ? Math.max(240, window.innerHeight - 130) : 720,
  }));

  const dragRef = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const lightboxViewportRef = useRef<HTMLDivElement | null>(null);

  const fitScale = useMemo(() => {
    if (!rendered) return 1;
    return computeProportionalFitScale({
      contentWidth: rendered.width,
      contentHeight: rendered.height,
      viewportWidth: lightboxViewportSize.width,
      viewportHeight: lightboxViewportSize.height,
      padding: 48,
      minScale: 0.15,
      maxScale: 4,
    });
  }, [rendered, lightboxViewportSize.width, lightboxViewportSize.height]);

  const effectiveLightboxZoom = lightboxFit ? fitScale : lightboxZoom;
  const lightboxDisplayWidth = rendered ? Math.max(60, Math.floor(rendered.width * effectiveLightboxZoom)) : 0;
  const lightboxDisplayHeight = rendered ? Math.max(60, Math.floor(rendered.height * effectiveLightboxZoom)) : 0;

  const diagramInfo = useMemo(() => detectMermaidDiagramType(code), [code]);
  const inferredTitle = useMemo(() => inferMermaidTitle(code), [code]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    renderMermaidDiagram(code, { isDark, standaloneSvg: false })
      .then((out) => {
        if (cancelled) return;
        setRendered(out);
        setErrorMsg(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'Ошибка синтаксиса диаграммы Mermaid';
        setRendered(null);
        setErrorMsg(msg);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code, isDark]);

  useLayoutEffect(() => {
    if (!lightboxOpen) return;
    const el = lightboxViewportRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setLightboxViewportSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h },
        );
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [lightboxOpen, rendered]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightboxOpen(false);
      } else if (e.key === '0' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setLightboxFit(true);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setLightboxFit(false);
        setLightboxZoom(Math.min(5, Math.round(effectiveLightboxZoom * 1.2 * 100) / 100));
      } else if (e.key === '-') {
        e.preventDefault();
        setLightboxFit(false);
        setLightboxZoom(Math.max(0.15, Math.round((effectiveLightboxZoom / 1.2) * 100) / 100));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxOpen, effectiveLightboxZoom]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard может быть недоступен в headless/sandbox среде
    }
  }, [code]);

  const handleDownloadSvg = useCallback(async () => {
    try {
      const standalone = await renderMermaidDiagram(code, { isDark, standaloneSvg: true });
      const blob = new Blob([standalone.svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerFileDownload(blob, `${buildDownloadBaseName(code, sourceFileName)}.svg`);
    } catch {
      if (!rendered) return;
      const blob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerFileDownload(blob, `${buildDownloadBaseName(code, sourceFileName)}.svg`);
    }
  }, [code, isDark, rendered, sourceFileName]);

  const handleDownloadPng = useCallback(async () => {
    try {
      const standalone = await renderMermaidDiagram(code, { isDark, standaloneSvg: true });
      const pngBlob = await renderMermaidSvgToPngBlob(
        standalone.svg,
        standalone.width,
        standalone.height,
        isDark ? '#101725' : '#ffffff',
      );
      triggerFileDownload(pngBlob, `${buildDownloadBaseName(code, sourceFileName)}.png`);
    } catch {
      // Fallback к SVG при недоступности Canvas
      await handleDownloadSvg();
    }
  }, [code, handleDownloadSvg, isDark, sourceFileName]);

  const handleExtractToCanvas = useCallback(async () => {
    const handledByOverlay = dispatchExtractMermaidToCanvas({
      code,
      title: inferredTitle,
      sourceFileName,
      onDone: (createdId) => {
        if (createdId) {
          setExtracted(true);
          window.setTimeout(() => setExtracted(false), 2200);
        }
      },
    });
    if (handledByOverlay) {
      return;
    }
    if (onExtractFileToCanvas) {
      const file = new File([code], `${buildDownloadBaseName(code, sourceFileName)}.mmd`, {
        type: 'text/vnd.mermaid;charset=utf-8',
      });
      await onExtractFileToCanvas(file);
      setExtracted(true);
      window.setTimeout(() => setExtracted(false), 2200);
    }
  }, [code, inferredTitle, onExtractFileToCanvas, sourceFileName]);

  const handleOpenInStudio = useCallback(() => {
    dispatchOpenMermaidStudio({
      initialCode: code,
      initialTitle: inferredTitle,
    });
  }, [code, inferredTitle]);

  return (
    <div
      className="mmd-block"
      data-testid="mermaid-diagram-block"
      data-mermaid-kind={diagramInfo.kind}
      data-mermaid-theme={isDark ? 'dark' : 'light'}
    >
      <div className="mmd-block-header">
        <span className="mmd-block-badge" title={`Mermaid · ${diagramInfo.label}`}>
          <span className="mmd-block-badge-dot" aria-hidden="true" />
          <span>Mermaid · {diagramInfo.label}</span>
        </span>

        <div className="mmd-block-actions">
          <button
            type="button"
            className={`mmd-action-btn ${viewMode === 'diagram' ? 'active' : ''}`}
            onClick={() => setViewMode('diagram')}
            title="Показать диаграмму"
          >
            <Eye size={12} />
            <span>Диаграмма</span>
          </button>
          <button
            type="button"
            className={`mmd-action-btn ${viewMode === 'code' ? 'active' : ''}`}
            onClick={() => setViewMode('code')}
            title="Показать исходный код Mermaid"
          >
            <Code2 size={12} />
            <span>Код</span>
          </button>

          {!compact && rendered && (
            <button
              type="button"
              className="mmd-action-btn"
              onClick={() => {
                setLightboxFit(true);
                setLightboxOpen(true);
              }}
              title="Открыть на весь экран с масштабированием"
            >
              <Maximize2 size={12} />
            </button>
          )}

          <button
            type="button"
            className="mmd-action-btn"
            onClick={handleCopy}
            title="Скопировать код Mermaid"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {!compact && <span>{copied ? 'Скопировано' : 'Копировать'}</span>}
          </button>

          {!compact && rendered && (
            <button
              type="button"
              className="mmd-action-btn"
              onClick={() => void handleDownloadSvg()}
              title="Скачать диаграмму в SVG"
            >
              <Download size={12} />
              <span>SVG</span>
            </button>
          )}

          {!compact && (onExtractFileToCanvas || typeof window !== 'undefined') && (
            <button
              type="button"
              className="mmd-action-btn"
              data-testid="mermaid-extract-to-canvas"
              onClick={() => void handleExtractToCanvas()}
              title="Вынести диаграмму прямо на холст карты как живой узел Mermaid"
            >
              <FilePlus2 size={12} />
              <span>{extracted ? '✓ На холсте' : 'На холст'}</span>
            </button>
          )}

          {!compact && allowStudioOpen && (
            <button
              type="button"
              className="mmd-action-btn"
              onClick={handleOpenInStudio}
              title="Открыть в редакторе Mermaid Studio"
            >
              <Pencil size={12} />
            </button>
          )}
        </div>
      </div>

      {viewMode === 'code' ? (
        <pre className="mmd-code-pre" data-testid="mermaid-source-code">
          <code>{code}</code>
        </pre>
      ) : (
        <div className={`mmd-stage ${isDark ? 'mmd-stage-dark' : 'mmd-stage-light'}`}>
          {loading ? (
            <div className="mmd-loading">Построение диаграммы Mermaid…</div>
          ) : errorMsg ? (
            <div className="mmd-error-box" data-testid="mermaid-error-box">
              <div className="mmd-error-banner">
                <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <div style={{ fontWeight: 650 }}>Не удалось построить диаграмму Mermaid</div>
                  <div>{errorMsg}</div>
                </div>
              </div>
              <pre className="mmd-code-pre">
                <code>{code}</code>
              </pre>
            </div>
          ) : rendered ? (
            <div
              className="mmd-svg-canvas"
              data-testid="mermaid-rendered-svg"
              dangerouslySetInnerHTML={{ __html: rendered.svg }}
            />
          ) : null}
        </div>
      )}

      {lightboxOpen &&
        rendered &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="mmd-lightbox-backdrop"
            data-theme={isDark ? 'dark' : 'light'}
            onClick={(e) => {
              if (e.target === e.currentTarget) setLightboxOpen(false);
            }}
          >
            <div className="mmd-lightbox-panel" role="dialog" aria-label={inferredTitle}>
              <header className="mmd-lightbox-header">
                <div className="mmd-lightbox-title">
                  <span className="mmd-block-badge-dot" aria-hidden="true" />
                  <span>{inferredTitle}</span>
                  <span className="badge">{diagramInfo.label}</span>
                </div>
                <div className="mmd-block-actions">
                  <button
                    type="button"
                    className="mmd-action-btn"
                    onClick={() => {
                      setLightboxFit(false);
                      setLightboxZoom(Math.max(0.15, Math.round((effectiveLightboxZoom / 1.2) * 100) / 100));
                    }}
                    title="Уменьшить (-)"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <span style={{ fontSize: 12, minWidth: 46, textAlign: 'center', fontWeight: 600 }}>
                    {Math.round(effectiveLightboxZoom * 100)}%
                  </span>
                  <button
                    type="button"
                    className="mmd-action-btn"
                    onClick={() => {
                      setLightboxFit(false);
                      setLightboxZoom(Math.min(5, Math.round(effectiveLightboxZoom * 1.2 * 100) / 100));
                    }}
                    title="Увеличить (+)"
                  >
                    <ZoomIn size={13} />
                  </button>
                  <button
                    type="button"
                    className={`mmd-action-btn ${lightboxFit ? 'active' : ''}`}
                    data-testid="mermaid-lightbox-fit"
                    onClick={() => setLightboxFit(true)}
                    title="Вписать по экрану (F / 0)"
                  >
                    <Scan size={12} />
                    <span>По экрану</span>
                  </button>
                  <button
                    type="button"
                    className={`mmd-action-btn ${!lightboxFit && Math.abs(lightboxZoom - 1) < 0.01 ? 'active' : ''}`}
                    onClick={() => {
                      setLightboxFit(false);
                      setLightboxZoom(1);
                    }}
                    title="Исходный масштаб 100% (1:1)"
                  >
                    <span>1:1</span>
                  </button>
                  <button
                    type="button"
                    className="mmd-action-btn"
                    onClick={() => void handleDownloadSvg()}
                  >
                    <Download size={12} />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    className="mmd-action-btn"
                    onClick={() => void handleDownloadPng()}
                  >
                    <Download size={12} />
                    <span>PNG</span>
                  </button>
                  <button
                    type="button"
                    className="mmd-action-btn"
                    onClick={() => setLightboxOpen(false)}
                    title="Закрыть (Esc)"
                  >
                    <X size={14} />
                  </button>
                </div>
              </header>
              <div
                ref={lightboxViewportRef}
                className={`mmd-lightbox-viewport ${isDark ? 'mmd-stage-dark' : 'mmd-stage-light'}`}
                onWheel={(e) => {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
                    setLightboxFit(false);
                    setLightboxZoom(
                      Math.max(0.15, Math.min(5, Math.round(effectiveLightboxZoom * factor * 100) / 100)),
                    );
                  }
                }}
                onMouseDown={(e) => {
                  const vp = lightboxViewportRef.current;
                  if (!vp) return;
                  dragRef.current = {
                    active: true,
                    startX: e.clientX,
                    startY: e.clientY,
                    scrollLeft: vp.scrollLeft,
                    scrollTop: vp.scrollTop,
                  };
                }}
                onMouseMove={(e) => {
                  const st = dragRef.current;
                  const vp = lightboxViewportRef.current;
                  if (!st?.active || !vp) return;
                  vp.scrollLeft = st.scrollLeft - (e.clientX - st.startX);
                  vp.scrollTop = st.scrollTop - (e.clientY - st.startY);
                }}
                onMouseUp={() => {
                  dragRef.current = null;
                }}
                onMouseLeave={() => {
                  dragRef.current = null;
                }}
              >
                <div
                  className="mmd-lightbox-scale"
                  data-testid="mermaid-lightbox-canvas"
                  style={{
                    width: `${lightboxDisplayWidth}px`,
                    height: `${lightboxDisplayHeight}px`,
                  }}
                  dangerouslySetInnerHTML={{ __html: rendered.svg }}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
