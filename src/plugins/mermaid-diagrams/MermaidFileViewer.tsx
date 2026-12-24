// SPDX-License-Identifier: Apache-2.0

import {
  AlertTriangle,
  Check,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  Pencil,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { FileViewerRenderContext } from '../../core/plugins/types';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  detectMermaidDiagramType,
  inferMermaidTitle,
  renderMermaidDiagram,
  renderMermaidSvgToPngBlob,
  type MermaidRenderOutput,
} from './mermaidEngine';
import {
  dispatchExtractMermaidToCanvas,
  dispatchOpenMermaidStudio,
} from './mermaidModel';

export const MermaidFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const sourceText = useMemo(
    () => new TextDecoder('utf-8', { fatal: false }).decode(ctx.bytes),
    [ctx.bytes],
  );
  const [mode, setMode] = useState<'diagram' | 'split' | 'code'>('diagram');
  const [zoom, setZoom] = useState(1);
  const [rendered, setRendered] = useState<MermaidRenderOutput | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [extracted, setExtracted] = useState(false);

  const diagramInfo = useMemo(() => detectMermaidDiagramType(sourceText), [sourceText]);
  const baseName = useMemo(
    () => ctx.file.name.replace(/\.(mmd|mermaid)$/i, '') || 'mermaid-diagram',
    [ctx.file.name],
  );
  const title = useMemo(() => inferMermaidTitle(sourceText, baseName), [sourceText, baseName]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    renderMermaidDiagram(sourceText, { isDark: ctx.isDark, standaloneSvg: false })
      .then((out) => {
        if (cancelled) return;
        setRendered(out);
        setErrorMsg(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setRendered(null);
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка синтаксиса Mermaid');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceText, ctx.isDark]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard?.writeText(sourceText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }, [sourceText]);

  const handleDownloadSvg = useCallback(async () => {
    try {
      const standalone = await renderMermaidDiagram(sourceText, {
        isDark: ctx.isDark,
        standaloneSvg: true,
      });
      triggerFileDownload(
        new Blob([standalone.svg], { type: 'image/svg+xml;charset=utf-8' }),
        `${baseName}.svg`,
      );
    } catch {
      if (rendered) {
        triggerFileDownload(
          new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' }),
          `${baseName}.svg`,
        );
      }
    }
  }, [baseName, ctx.isDark, rendered, sourceText]);

  const handleDownloadPng = useCallback(async () => {
    try {
      const standalone = await renderMermaidDiagram(sourceText, {
        isDark: ctx.isDark,
        standaloneSvg: true,
      });
      const blob = await renderMermaidSvgToPngBlob(
        standalone.svg,
        standalone.width,
        standalone.height,
        ctx.isDark ? '#101725' : '#ffffff',
      );
      triggerFileDownload(blob, `${baseName}.png`);
    } catch {
      await handleDownloadSvg();
    }
  }, [baseName, ctx.isDark, handleDownloadSvg, sourceText]);

  const handleExtractToCanvas = useCallback(async () => {
    const handled = dispatchExtractMermaidToCanvas({
      code: sourceText,
      title,
      sourceFileName: ctx.file.name,
      onDone: (id) => {
        if (id) {
          setExtracted(true);
          window.setTimeout(() => setExtracted(false), 2200);
        }
      },
    });
    if (handled) return;
    if (ctx.onExtractFileToCanvas) {
      const file = new File([sourceText], ctx.file.name, {
        type: 'text/vnd.mermaid;charset=utf-8',
      });
      await ctx.onExtractFileToCanvas(file);
      setExtracted(true);
      window.setTimeout(() => setExtracted(false), 2200);
    }
  }, [ctx, sourceText, title]);

  const renderDiagramPane = () => (
    <div
      className={`mmd-stage ${ctx.isDark ? 'mmd-stage-dark' : 'mmd-stage-light'}`}
      style={{ minHeight: '100%', alignItems: 'flex-start' }}
    >
      {loading ? (
        <div className="mmd-loading">Построение диаграммы Mermaid…</div>
      ) : errorMsg ? (
        <div className="mmd-error-box" data-testid="mermaid-file-error">
          <div className="mmd-error-banner">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <div style={{ fontWeight: 650 }}>Ошибка синтаксиса Mermaid</div>
              <div>{errorMsg}</div>
            </div>
          </div>
          <pre className="mmd-code-pre">
            <code>{sourceText}</code>
          </pre>
        </div>
      ) : rendered ? (
        <div
          className="mmd-svg-canvas"
          data-testid="mermaid-file-rendered-svg"
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top center',
          }}
          dangerouslySetInnerHTML={{ __html: rendered.svg }}
        />
      ) : null}
    </div>
  );

  return (
    <div className="fp-viewer-column" data-testid="mermaid-file-viewer">
      <div className="fp-viewer-subbar" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="fp-viewer-hint">Mermaid · {diagramInfo.label}</span>

        <div className="fp-subbar-actions" style={{ flexWrap: 'wrap', gap: 4 }}>
          <button
            type="button"
            className={`btn fp-mini-btn ${mode === 'diagram' ? 'btn-primary' : ''}`}
            onClick={() => setMode('diagram')}
          >
            <Eye size={13} />
            <span>Диаграмма</span>
          </button>
          <button
            type="button"
            className={`btn fp-mini-btn ${mode === 'split' ? 'btn-primary' : ''}`}
            onClick={() => setMode('split')}
          >
            <Columns2 size={13} />
            <span>Вместе</span>
          </button>
          <button
            type="button"
            className={`btn fp-mini-btn ${mode === 'code' ? 'btn-primary' : ''}`}
            onClick={() => setMode('code')}
          >
            <Code2 size={13} />
            <span>Код</span>
          </button>

          {mode !== 'code' && (
            <>
              <button
                type="button"
                className="btn fp-mini-btn"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                title="Уменьшить"
              >
                <ZoomOut size={12} />
              </button>
              <button
                type="button"
                className="btn fp-mini-btn"
                onClick={() => setZoom(1)}
                title="Сбросить масштаб"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="btn fp-mini-btn"
                onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
                title="Увеличить"
              >
                <ZoomIn size={12} />
              </button>
            </>
          )}

          <button type="button" className="btn fp-mini-btn" onClick={handleCopy} title="Копировать код">
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={() => void handleDownloadSvg()}
            disabled={!rendered}
            title="Скачать SVG"
          >
            <Download size={12} />
            <span>SVG</span>
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={() => void handleDownloadPng()}
            disabled={!rendered}
            title="Скачать PNG"
          >
            <Download size={12} />
            <span>PNG</span>
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={() => void handleExtractToCanvas()}
            title="Вынести на холст как живой узел Mermaid"
          >
            <FilePlus2 size={12} />
            <span>{extracted ? '✓ На холсте' : 'На холст'}</span>
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={() => dispatchOpenMermaidStudio({ initialCode: sourceText, initialTitle: title })}
            title="Открыть в редакторе Mermaid Studio"
          >
            <Pencil size={12} />
          </button>
        </div>
      </div>

      {mode === 'code' ? (
        <div className="fp-viewer-scroll">
          <pre className="fp-plain-pre">{sourceText}</pre>
        </div>
      ) : mode === 'split' ? (
        <div className="mmd-file-viewer-split">
          <div className="mmd-file-viewer-pane">{renderDiagramPane()}</div>
          <div className="mmd-file-viewer-pane">
            <pre className="mmd-code-pre" style={{ minHeight: '100%' }}>
              <code>{sourceText}</code>
            </pre>
          </div>
        </div>
      ) : (
        <div className="fp-viewer-scroll">{renderDiagramPane()}</div>
      )}
    </div>
  );
};
