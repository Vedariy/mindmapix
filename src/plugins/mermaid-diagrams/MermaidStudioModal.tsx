// SPDX-License-Identifier: Apache-2.0

import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Moon,
  RotateCcw,
  Save,
  Sun,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Point } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  MERMAID_TEMPLATES,
  detectMermaidDiagramType,
  inferMermaidTitle,
  renderMermaidDiagram,
  renderMermaidSvgToPngBlob,
  type MermaidRenderOutput,
} from './mermaidEngine';
import { saveMermaidDiagramToCanvas } from './mermaidPersistence';

export interface MermaidStudioModalProps {
  editor: EditorController;
  isDark: boolean;
  nodeId?: string;
  initialCode?: string;
  initialTitle?: string;
  worldPoint?: Point;
  onClose: () => void;
}

export const MermaidStudioModal: React.FC<MermaidStudioModalProps> = ({
  editor,
  isDark,
  nodeId,
  initialCode,
  initialTitle,
  worldPoint,
  onClose,
}) => {
  const defaultCode = initialCode?.trim() || MERMAID_TEMPLATES[0]!.code;
  const [code, setCode] = useState(defaultCode);
  const [title, setTitle] = useState(initialTitle?.trim() || inferMermaidTitle(defaultCode));
  const [titleTouched, setTitleTouched] = useState(Boolean(initialTitle?.trim()));
  const [previewDark, setPreviewDark] = useState(isDark);
  const [zoom, setZoom] = useState(1);
  const [rendered, setRendered] = useState<MermaidRenderOutput | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const diagramInfo = useMemo(() => detectMermaidDiagramType(code), [code]);
  const lineCount = useMemo(() => code.split('\n').length, [code]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      renderMermaidDiagram(code, { isDark: previewDark, standaloneSvg: false })
        .then((out) => {
          if (cancelled) return;
          setRendered(out);
          setErrorMsg(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setErrorMsg(err instanceof Error ? err.message : 'Ошибка синтаксиса Mermaid');
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, previewDark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const handleApplyTemplate = (tplCode: string, tplLabel: string) => {
    setCode(tplCode);
    if (!titleTouched) {
      setTitle(inferMermaidTitle(tplCode, tplLabel));
    }
  };

  const handleSave = useCallback(async () => {
    if (saving || !code.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveMermaidDiagramToCanvas({
        editor,
        isDark: previewDark,
        code,
        title: title.trim() || undefined,
        nodeId,
        worldPoint,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сохранить диаграмму');
    } finally {
      setSaving(false);
    }
  }, [code, editor, nodeId, onClose, previewDark, saving, title, worldPoint]);

  const handleDownloadSvg = async () => {
    try {
      const standalone = await renderMermaidDiagram(code, {
        isDark: previewDark,
        standaloneSvg: true,
      });
      const slug = (title || 'mermaid-diagram')
        .toLowerCase()
        .replace(/[^a-z0-9а-яё_-]+/gi, '-')
        .slice(0, 48);
      triggerFileDownload(
        new Blob([standalone.svg], { type: 'image/svg+xml;charset=utf-8' }),
        `${slug || 'mermaid-diagram'}.svg`,
      );
    } catch {
      // ignore
    }
  };

  const handleDownloadPng = async () => {
    try {
      const standalone = await renderMermaidDiagram(code, {
        isDark: previewDark,
        standaloneSvg: true,
      });
      const blob = await renderMermaidSvgToPngBlob(
        standalone.svg,
        standalone.width,
        standalone.height,
        previewDark ? '#101725' : '#ffffff',
      );
      const slug = (title || 'mermaid-diagram')
        .toLowerCase()
        .replace(/[^a-z0-9а-яё_-]+/gi, '-')
        .slice(0, 48);
      triggerFileDownload(blob, `${slug || 'mermaid-diagram'}.png`);
    } catch {
      await handleDownloadSvg();
    }
  };

  const handleDownloadMmd = () => {
    const slug = (title || 'mermaid-diagram')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .slice(0, 48);
    triggerFileDownload(
      new Blob([`${code.trim()}\n`], { type: 'text/vnd.mermaid;charset=utf-8' }),
      `${slug || 'mermaid-diagram'}.mmd`,
    );
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="mmd-studio-backdrop"
      data-theme={isDark ? 'dark' : 'light'}
      data-testid="mermaid-studio-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mmd-studio-modal" role="dialog" aria-label="Редактор Mermaid-диаграмм">
        <header className="mmd-studio-header">
          <div className="mmd-studio-title-group">
            <Workflow size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <input
              type="text"
              className="mmd-studio-title-input"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleTouched(true);
              }}
              placeholder="Название диаграммы…"
              aria-label="Название диаграммы Mermaid"
            />
            <span className="badge">{diagramInfo.label}</span>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Закрыть (Esc)"
            aria-label="Закрыть редактор Mermaid"
          >
            <X size={16} />
          </button>
        </header>

        <div className="mmd-studio-templates" aria-label="Шаблоны Mermaid">
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginRight: 2, flexShrink: 0 }}>
            Шаблоны:
          </span>
          {MERMAID_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="mmd-template-chip"
              onClick={() => handleApplyTemplate(tpl.code, tpl.label)}
              title={tpl.label}
            >
              {tpl.shortLabel}
            </button>
          ))}
        </div>

        <div className="mmd-studio-body">
          <div className="mmd-studio-editor-pane">
            <div className="mmd-studio-pane-bar">
              <span>Код Mermaid · {lineCount} строк</span>
              <button type="button" className="mmd-action-btn" onClick={() => void handleCopy()}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
            <textarea
              className="mmd-studio-textarea"
              value={code}
              spellCheck={false}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const next = `${code.slice(0, start)}  ${code.slice(end)}`;
                  setCode(next);
                  window.requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 2;
                  });
                }
              }}
              aria-label="Исходный код Mermaid"
            />
            {errorMsg && (
              <div style={{ padding: '8px 12px', borderTop: '1px solid var(--border-subtle)' }}>
                <div className="mmd-error-banner">
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{errorMsg}</span>
                </div>
              </div>
            )}
          </div>

          <div className="mmd-studio-preview-pane">
            <div className="mmd-studio-pane-bar">
              <span>Предпросмотр</span>
              <div className="mmd-block-actions">
                <button
                  type="button"
                  className="mmd-action-btn"
                  onClick={() => setPreviewDark((v) => !v)}
                  title="Переключить тему диаграммы (тёмная / светлая)"
                >
                  {previewDark ? <Moon size={12} /> : <Sun size={12} />}
                  <span>{previewDark ? 'Тёмная' : 'Светлая'}</span>
                </button>
                <button
                  type="button"
                  className="mmd-action-btn"
                  onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                >
                  <ZoomOut size={12} />
                </button>
                <button type="button" className="mmd-action-btn" onClick={() => setZoom(1)}>
                  <RotateCcw size={11} />
                  <span>{Math.round(zoom * 100)}%</span>
                </button>
                <button
                  type="button"
                  className="mmd-action-btn"
                  onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
                >
                  <ZoomIn size={12} />
                </button>
              </div>
            </div>

            <div
              className={`mmd-studio-preview-scroll ${previewDark ? 'mmd-stage-dark' : 'mmd-stage-light'}`}
            >
              {rendered ? (
                <div
                  className="mmd-svg-canvas"
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                  dangerouslySetInnerHTML={{ __html: rendered.svg }}
                />
              ) : (
                <div className="mmd-loading">
                  {errorMsg ? 'Исправьте синтаксис слева для предпросмотра' : 'Рендеринг диаграммы…'}
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="mmd-studio-footer">
          <div className="mmd-block-actions">
            <button
              type="button"
              className="mmd-action-btn"
              onClick={() => void handleDownloadSvg()}
              disabled={!rendered}
            >
              <Download size={12} />
              <span>Скачать .svg</span>
            </button>
            <button
              type="button"
              className="mmd-action-btn"
              onClick={() => void handleDownloadPng()}
              disabled={!rendered}
            >
              <Download size={12} />
              <span>Скачать .png</span>
            </button>
            <button type="button" className="mmd-action-btn" onClick={handleDownloadMmd}>
              <Download size={12} />
              <span>Скачать .mmd</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="mermaid-studio-save"
              disabled={saving || !code.trim() || Boolean(errorMsg)}
              onClick={() => void handleSave()}
              title="Сохранить на карту (Cmd/Ctrl + Enter)"
            >
              <Save size={14} />
              <span>{saving ? 'Сохраняем…' : nodeId ? 'Обновить узел' : 'Сохранить на карту'}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default MermaidStudioModal;
