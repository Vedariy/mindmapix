import { useStore } from '@tanstack/react-store';
import {
  ArrowLeftRight,
  Bold,
  Download,
  ExternalLink,
  Eye,
  ImagePlus,
  Italic,
  Link2,
  ListOrdered,
  Lock,
  Paperclip,
  Pin,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import React, { useRef, useState } from 'react';
import {
  BOX_ROLE_PRESETS,
  BOX_SHAPES,
  CENTRAL_SHAPES,
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxShapeMeta,
  getCentralShapeMeta,
  resolveBoxShape,
  resolveCentralShape,
} from '../../core/geometry/boxShapes';
import { createId } from '../../core/model/document';
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import {
  AVAILABLE_FONT_FAMILIES,
  CLEAN_V4_PALETTE,
  MAP_THEME_PRESETS,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  resolveCanvasBackground,
} from '../../core/model/palettes';
import type { AttachedFile, MapSummary } from '../../core/model/types';
import { useRegisteredInspectorSections } from '../../core/plugins/registry';
import {
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  getCachedAssetBytes,
  getCachedAssetObjectUrl,
  mapRepository,
} from '../../io/storage/mapRepository';
import { RichNotesEditor } from './RichNotesEditor';

const QUICK_ICONS = ['⭐', '💡', '🔥', '✅', '⚠️', '❗', '❓', '🎯', '📌', '❤️', '🚀', '📎'];
const MAX_ATTACHED_FILE_BYTES = 10 * 1024 * 1024; // 10 МБ (лимит P2P-стриминга чанков)

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

interface NodeInspectorProps {
  editor: EditorController;
  activeTab: 'style' | 'content';
  onTabChange: (tab: 'style' | 'content') => void;
  onClose: () => void;
  onOpenAttachedFiles?: (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => void;
  availableMaps?: MapSummary[];
  onOpenLinkedMap?: (mapId: string) => void;
  onExtractSubmap?: (nodeId: string, clearChildren: boolean) => void;
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  editor,
  activeTab,
  onTabChange,
  onClose,
  onOpenAttachedFiles,
  availableMaps = [],
  onOpenLinkedMap,
  onExtractSubmap,
}) => {
  const doc = useStore(editor.store, (s) => s.doc);
  const appSettings = useAppSettings();
  const uiDark = useResolvedUiDark();
  const resolvedCanvasBg = resolveCanvasBackground(
    doc.settings.backgroundColor,
    doc.settings.themeId,
    uiDark,
  );
  const isDark =
    uiDark || isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(resolvedCanvasBg);
  const pluginInspectorSections = useRegisteredInspectorSections();
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;
  const selectedNodes = selectedNodeIds
    .map((id) => doc.nodes[id])
    .filter((n): n is NonNullable<typeof n> => Boolean(n));
  const selectedRels = (doc.relationships ?? []).filter((r) => selectedRelIds.includes(r.id));
  const primaryRel = !selectedNode ? selectedRels[selectedRels.length - 1] : undefined;
  const isMultiRel = selectedRels.length > 1;
  const relTargetIds = selectedRels.map((r) => r.id);

  const isMulti = selectedNodes.length > 1;
  const targetIds = isMulti ? selectedNodes.map((n) => n.id) : selectedNode ? [selectedNode.id] : [];
  const hasNonCentral = selectedNodes.some((n) => n.kind !== 'central');
  const hasCentral = selectedNodes.some((n) => n.kind === 'central');
  const hasBox = selectedNodes.some((n) => n.kind === 'box');
  const hasCustomCurve = selectedNodes.some((n) => Boolean(n.geometry.controlPoints));
  const allPinned = selectedNodes.length > 0 && selectedNodes.every((n) => n.pinned);
  const allLocked = selectedNodes.length > 0 && selectedNodes.every((n) => Boolean(n.locked));
  const anyLocked = selectedNodes.some((n) => Boolean(n.locked));
  const isSingleLocked = Boolean(selectedNode?.locked);
  const canDeleteSelected =
    !allLocked &&
    (selectedNodes.some((n) => n.kind !== 'central' && !n.locked) || doc.rootIds.length > 1);

  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkKind, setNewLinkKind] = useState<'WEB' | 'FILE'>('WEB');
  const [fileError, setFileError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const relImageInputRef = useRef<HTMLInputElement | null>(null);
  const relFileInputRef = useRef<HTMLInputElement | null>(null);

  const palette = doc.settings.palette.length > 0 ? doc.settings.palette : CLEAN_V4_PALETTE;

  const readAndMeasureImageAsset = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const assetId = createId();
    const mimeType = file.type || 'image/png';
    const objectUrl = await mapRepository.saveSingleAsset(doc.id, assetId, bytes, mimeType);

    let width = 180;
    let height = 120;
    if (objectUrl) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          width = img.naturalWidth || 180;
          height = img.naturalHeight || 120;
          resolve();
        };
        img.onerror = () => resolve();
        img.src = objectUrl;
      });
    }

    return {
      id: assetId,
      mimeType,
      byteSize: bytes.byteLength,
      width,
      height,
      originalName: file.name,
    };
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedNode) return;
    const meta = await readAndMeasureImageAsset(file);
    editor.registerAssetAndAttach(
      selectedNode.id,
      meta,
      selectedNode.kind === 'central' ? 'central' : 'branch',
    );
  };

  const handleRelImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !primaryRel) return;
    const meta = await readAndMeasureImageAsset(file);
    editor.attachImageToRelationship(primaryRel.id, meta);
  };

  const storeBinaryFileAsset = async (file: File) => {
    if (file.size > MAX_ATTACHED_FILE_BYTES) {
      setFileError(
        `Файл «${file.name}» (${formatByteSize(file.size)}) превышает лимит 10 МБ для Local-First P2P синхронизации.`,
      );
      return null;
    }
    setFileError(null);
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const assetId = createId();
    const mimeType = file.type || 'application/octet-stream';
    await mapRepository.saveSingleAsset(doc.id, assetId, bytes, mimeType);
    return {
      id: assetId,
      mimeType,
      byteSize: bytes.byteLength,
      originalName: file.name,
    };
  };

  const handleNodeFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedNode) return;
    const meta = await storeBinaryFileAsset(file);
    if (meta) {
      editor.attachFileToNode(selectedNode.id, meta);
    }
  };

  const handleRelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !primaryRel) return;
    const meta = await storeBinaryFileAsset(file);
    if (meta) {
      editor.attachFileToRelationship(primaryRel.id, meta);
    }
  };

  const handleDownloadAttachedFile = async (item: AttachedFile) => {
    let entry = getCachedAssetBytes(doc.id, item.assetId);
    if (!entry) {
      const loaded = await mapRepository.loadMapWithAssets(doc.id);
      const raw = loaded?.assetBlobs[item.assetId];
      if (raw) {
        entry = { bytes: raw, mimeType: item.mimeType };
      }
    }
    if (!entry) {
      setFileError(`Файл «${item.name}» ещё загружается по P2P или недоступен локально.`);
      return;
    }
    setFileError(null);
    const copy = new Uint8Array(entry.bytes.byteLength);
    copy.set(entry.bytes);
    const blob = new Blob([copy], { type: item.mimeType || 'application/octet-stream' });
    triggerFileDownload(blob, item.name || 'attachment');
  };

  const isEmptySelection = !selectedNode && !primaryRel;
  const effectiveSteepness = doc.settings.branchSteepness ?? appSettings.branchSteepness;
  const activePreset = MAP_THEME_PRESETS.find((p) => p.id === (doc.settings.themeId ?? 'clean-v4'));
  const defaultPresetBg = activePreset?.backgroundColor ?? '#ffffff';

  return (
    <aside
      className={`floating-panel inspector-drawer ${isEmptySelection ? 'is-empty' : ''}`}
      aria-label={isEmptySelection ? 'Настройки холста карты' : 'Инспектор узла'}
    >
      <div className="inspector-header">
        {isEmptySelection ? (
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
            Холст и стиль карты
          </div>
        ) : (
          <div className="inspector-tabs">
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'style' ? 'active' : ''}`}
              onClick={() => onTabChange('style')}
            >
              Стиль
            </button>
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'content' ? 'active' : ''}`}
              onClick={() => onTabChange('content')}
            >
              Контент
            </button>
          </div>
        )}
        <button type="button" className="icon-btn" onClick={onClose} title="Скрыть инспектор">
          <X size={16} />
        </button>
      </div>

      <div className="inspector-body">
        {!selectedNode ? (
          !primaryRel ? (
            <>
              <div className="field-group">
                <span className="field-label">Фон холста</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="color"
                    aria-label="Цвет фона холста"
                    value={resolvedCanvasBg}
                    onChange={(e) => editor.updateSettings({ backgroundColor: e.target.value })}
                  />
                  <button
                    type="button"
                    className={`popup-chip ${
                      doc.settings.backgroundColor.toLowerCase() === defaultPresetBg.toLowerCase()
                        ? 'active'
                        : ''
                    }`}
                    style={{ fontSize: 11.5 }}
                    onClick={() => editor.updateSettings({ backgroundColor: defaultPresetBg })}
                    title="Адаптировать фон автоматически под выбранную светлую/тёмную тему"
                  >
                    Авто (по теме)
                  </button>
                  <div style={{ display: 'inline-flex', gap: 5, marginLeft: 'auto' }}>
                    {(
                      [
                        { hex: '#111622', label: 'Тёмный сланец' },
                        { hex: '#ffffff', label: 'Чистый белый' },
                        { hex: '#fdfaf3', label: 'Тёплая бумага' },
                      ] as const
                    ).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        className={`color-swatch ${
                          resolvedCanvasBg.toLowerCase() === sw.hex ? 'selected' : ''
                        }`}
                        style={{ width: 22, height: 22, backgroundColor: sw.hex }}
                        title={sw.label}
                        onClick={() => editor.updateSettings({ backgroundColor: sw.hex })}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="field-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="field-label">
                    Крутизна изгиба веток ({Math.round(effectiveSteepness * 100)}%)
                  </span>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    {(
                      [
                        { label: 'Пологий', val: 0.15 },
                        { label: 'Баланс', val: 0.45 },
                        { label: 'Крутой', val: 0.85 },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className={`popup-chip ${
                          Math.abs(effectiveSteepness - p.val) < 0.06 ? 'active' : ''
                        }`}
                        style={{ fontSize: 10.5, padding: '2px 6px' }}
                        onClick={() => {
                          editor.updateSettings({ branchSteepness: p.val });
                          updateAppSettings({ branchSteepness: p.val });
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Крутизна изгиба веток"
                  min={0}
                  max={1}
                  step={0.05}
                  value={effectiveSteepness}
                  onChange={(e) => {
                    const next = Number.parseFloat(e.target.value);
                    editor.updateSettings({ branchSteepness: next });
                    updateAppSettings({ branchSteepness: next });
                  }}
                />
              </div>

              <div className="field-group">
                <span className="field-label">
                  Органичность изгибов ({doc.settings.organicness})
                </span>
                <input
                  type="range"
                  min={-2}
                  max={2}
                  step={0.5}
                  value={doc.settings.organicness}
                  onChange={(e) =>
                    editor.updateSettings({ organicness: Number.parseFloat(e.target.value) })
                  }
                />
              </div>

              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                Кликните по любой ветке или соединительной линии на холсте для настройки её формы,
                текста и вложений.
              </div>
            </>
          ) : (
          /* ======================== ИНСПЕКТОР СОЕДИНИТЕЛЬНОЙ ЛИНИИ (RELATIONSHIP) ======================== */
          (() => {
            const srcTitle = doc.nodes[primaryRel.sourceNodeId]?.text || 'Узел';
            const tgtTitle = doc.nodes[primaryRel.targetNodeId]?.text || 'Узел';
            const relColor = primaryRel.color || '#65a30d';
            const relLineStyle = primaryRel.style?.lineStyle ?? 'dashed';
            const relArrowEnds = primaryRel.style?.arrowEnds ?? 'end';
            const relStrokeW = primaryRel.style?.strokeWidth ?? 2.5;
            const relFontFamily = primaryRel.style?.fontFamily ?? 'Inter';
            const relFontSize = primaryRel.style?.fontSize ?? 13;
            const relBold = primaryRel.style?.bold ?? true;
            const relItalic = primaryRel.style?.italic ?? false;
            const relTextColor = primaryRel.style?.textColor ?? '#1e293b';
            const relFillColor = primaryRel.style?.fillColor ?? lightenHex(relColor, 0.88);
            const relFiles = primaryRel.attachments?.attachedFiles ?? [];
            const relLinks = primaryRel.attachments?.links ?? [];
            const relImages = primaryRel.attachments?.branchImages ?? [];
            const relIcons = primaryRel.attachments?.icons ?? [];

            return (
              <>
                <div className="multi-select-inspector-card">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {isMultiRel
                        ? `Выделено связей: ${selectedRels.length}`
                        : 'Соединительная линия'}
                    </div>
                    {!isMultiRel && (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          marginTop: 2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={`${srcTitle} → ${tgtTitle}`}
                      >
                        {srcTitle} → {tgtTitle}
                      </div>
                    )}
                  </div>
                  {!isMultiRel && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 28, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                      onClick={() => editor.reverseRelationshipDirection(primaryRel.id)}
                      title="Поменять местами начало и конец стрелки"
                    >
                      <ArrowLeftRight size={13} />
                      <span>Развернуть</span>
                    </button>
                  )}
                </div>

                {pluginInspectorSections.map((sec) =>
                  sec.renderRelationshipSection ? (
                    <React.Fragment key={`rel-plugin-${sec.id}`}>
                      {sec.renderRelationshipSection({
                        doc,
                        editor,
                        isDark,
                        relationship: primaryRel,
                        selectedRelIds: relTargetIds,
                        onOpenAttachedFiles,
                        onOpenInspectorTab: onTabChange,
                      })}
                    </React.Fragment>
                  ) : null,
                )}

                {activeTab === 'style' ? (
                  <>
                    {!isMultiRel && (
                      <div className="field-group">
                        <span className="field-label">Текст на линии связи</span>
                        <textarea
                          className="textarea-control"
                          style={{ minHeight: 58 }}
                          placeholder="Подпись связи…"
                          value={primaryRel.label ?? ''}
                          onChange={(e) =>
                            editor.updateRelationshipLabel(primaryRel.id, e.target.value)
                          }
                        />
                      </div>
                    )}

                    <div className="field-group">
                      <span className="field-label">Цвет линии (Clean V4)</span>
                      <div className="color-swatches">
                        {palette.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`color-swatch ${
                              relColor.toLowerCase() === hex.toLowerCase() ? 'selected' : ''
                            }`}
                            style={{ backgroundColor: hex }}
                            onClick={() => editor.setRelationshipsColor(relTargetIds, hex)}
                            title={hex}
                          />
                        ))}
                        <input
                          type="color"
                          value={relColor}
                          onChange={(e) =>
                            editor.setRelationshipsColor(relTargetIds, e.target.value)
                          }
                          title="Произвольный цвет линии"
                          style={{
                            width: 28,
                            height: 28,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                          }}
                        />
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">Тип линии</span>
                      <div className="segmented-row">
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'dashed' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'dashed' })
                          }
                        >
                          Пунктир
                        </button>
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'dotted' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'dotted' })
                          }
                        >
                          Точки
                        </button>
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'solid' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'solid' })
                          }
                        >
                          Сплошная
                        </button>
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">Наконечники стрелки</span>
                      <div className="segmented-row">
                        <button
                          type="button"
                          className={`btn ${relArrowEnds === 'end' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'end' })
                          }
                        >
                          → В конец
                        </button>
                        <button
                          type="button"
                          className={`btn ${relArrowEnds === 'both' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'both' })
                          }
                        >
                          ↔ Оба
                        </button>
                        <button
                          type="button"
                          className={`btn ${relArrowEnds === 'none' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'none' })
                          }
                        >
                          — Линия
                        </button>
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">Толщина линии ({relStrokeW} px)</span>
                      <input
                        type="range"
                        min={1.5}
                        max={7}
                        step={0.5}
                        value={relStrokeW}
                        onChange={(e) =>
                          editor.updateRelationshipsStyle(relTargetIds, {
                            strokeWidth: Number.parseFloat(e.target.value),
                          })
                        }
                      />
                    </div>

                    {!isMultiRel && (
                      <div className="field-group">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span className="field-label">
                            Изгиб дуги ({Math.round(primaryRel.curvatureOffset ?? -60)})
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                            onClick={() => editor.updateRelationshipCurvature(primaryRel.id, -60)}
                          >
                            <RotateCcw size={11} />
                            <span>Сброс</span>
                          </button>
                        </div>
                        <input
                          type="range"
                          min={-260}
                          max={260}
                          step={5}
                          value={primaryRel.curvatureOffset ?? -60}
                          onChange={(e) =>
                            editor.updateRelationshipCurvature(
                              primaryRel.id,
                              Number.parseFloat(e.target.value),
                            )
                          }
                        />
                      </div>
                    )}

                    <div className="field-group">
                      <span className="field-label">Типографика и плашка подписи</span>
                      <select
                        className="input-control"
                        value={relFontFamily}
                        onChange={(e) =>
                          editor.updateRelationshipsStyle(relTargetIds, {
                            fontFamily: e.target.value,
                          })
                        }
                      >
                        {AVAILABLE_FONT_FAMILIES.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 32, padding: '0 10px' }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, {
                              fontSize: relFontSize - 1,
                            })
                          }
                        >
                          −
                        </button>
                        <span
                          style={{
                            minWidth: 46,
                            textAlign: 'center',
                            fontSize: 13,
                            fontWeight: 600,
                          }}
                        >
                          {relFontSize} px
                        </span>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 32, padding: '0 10px' }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, {
                              fontSize: relFontSize + 1,
                            })
                          }
                        >
                          +
                        </button>

                        <button
                          type="button"
                          className={`icon-btn ${relBold ? 'active' : ''}`}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { bold: !relBold })
                          }
                          title="Жирный (Cmd/Ctrl + B)"
                        >
                          <Bold size={15} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${relItalic ? 'active' : ''}`}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { italic: !relItalic })
                          }
                          title="Курсив (Cmd/Ctrl + I)"
                        >
                          <Italic size={15} />
                        </button>
                        <input
                          type="color"
                          value={relTextColor}
                          onChange={(e) =>
                            editor.updateRelationshipsStyle(relTargetIds, {
                              textColor: e.target.value,
                            })
                          }
                          title="Цвет текста подписи"
                          style={{
                            width: 26,
                            height: 26,
                            border: 'none',
                            background: 'none',
                            padding: 0,
                          }}
                        />
                        <input
                          type="color"
                          value={relFillColor}
                          onChange={(e) =>
                            editor.updateRelationshipsStyle(relTargetIds, {
                              fillColor: e.target.value,
                            })
                          }
                          title="Заливка плашки подписи"
                          style={{
                            width: 26,
                            height: 26,
                            border: 'none',
                            background: 'none',
                            padding: 0,
                          }}
                        />
                      </div>
                    </div>

                    {!isMultiRel && (
                      <div className="field-group">
                        <span className="field-label">Быстрые иконки на линии</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {QUICK_ICONS.map((ic) => {
                            const active = relIcons.includes(ic);
                            return (
                              <button
                                key={ic}
                                type="button"
                                className={`icon-btn ${active ? 'active' : ''}`}
                                style={{ height: 30, minWidth: 30, fontSize: 15 }}
                                onClick={() => editor.toggleRelationshipIcon(primaryRel.id, ic)}
                                title={`Переключить иконку ${ic}`}
                              >
                                {ic}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                      <button
                        type="button"
                        className="btn"
                        style={{
                          width: '100%',
                          color: 'var(--danger)',
                          borderColor: '#fecaca',
                          background: 'var(--danger-soft)',
                        }}
                        onClick={() => editor.removeRelationships(relTargetIds)}
                      >
                        <Trash2 size={15} />
                        <span>
                          {isMultiRel
                            ? `Удалить выделенные связи (${selectedRels.length})`
                            : 'Удалить соединительную линию'}
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  /* ======================== КОНТЕНТ СВЯЗИ: ЗАМЕТКИ, ФАЙЛЫ, ССЫЛКИ, КАРТИНКИ ======================== */
                  <>
                    <RichNotesEditor
                      nodeId={`rel-${primaryRel.id}`}
                      notesHtml={primaryRel.attachments?.notesHtml}
                      onChange={(html) => editor.setRelationshipNotesHtml(primaryRel.id, html)}
                    />

                    <div className="field-group">
                      <span className="field-label">
                        Прикреплённые файлы ({relFiles.length})
                      </span>
                      <input
                        ref={relFileInputRef}
                        type="file"
                        style={{ display: 'none' }}
                        onChange={handleRelFileUpload}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={() => relFileInputRef.current?.click()}
                      >
                        <Paperclip size={15} />
                        <span>Прикрепить файл…</span>
                      </button>

                      {fileError && (
                        <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 4 }}>
                          {fileError}
                        </div>
                      )}

                      {relFiles.map((f, idx) => (
                        <div key={f.id} className="link-item" style={{ marginTop: 6 }}>
                          <Paperclip size={14} style={{ flexShrink: 0, color: '#9333ea' }} />
                          <button
                            type="button"
                            className="attached-file-open-btn"
                            onClick={() =>
                              onOpenAttachedFiles
                                ? onOpenAttachedFiles(
                                    relFiles,
                                    idx,
                                    primaryRel.label || 'Соединительная линия',
                                  )
                                : void handleDownloadAttachedFile(f)
                            }
                            title={`Открыть «${f.name}» в режиме просмотра`}
                          >
                            <div className="attached-file-name">{f.name}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                              {formatByteSize(f.byteSize)}
                            </div>
                          </button>
                          {onOpenAttachedFiles && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ height: 26, minWidth: 26, padding: 0 }}
                              onClick={() =>
                                onOpenAttachedFiles(
                                  relFiles,
                                  idx,
                                  primaryRel.label || 'Соединительная линия',
                                )
                              }
                              title="Открыть в режиме разделённого экрана"
                            >
                              <Eye size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 26, minWidth: 26, padding: 0 }}
                            onClick={() => void handleDownloadAttachedFile(f)}
                            title="Скачать прикреплённый файл"
                          >
                            <Download size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 26, minWidth: 26, padding: 0 }}
                            onClick={() => editor.removeFileFromRelationship(primaryRel.id, f.id)}
                            title="Удалить файл"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="field-group">
                      <span className="field-label">Гиперссылки ({relLinks.length})</span>
                      {relLinks.map((link) => (
                        <div key={link.id} className="link-item">
                          <Link2 size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                          {link.kind === 'WEB' ? (
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={link.url}
                            >
                              {link.url}
                            </a>
                          ) : (
                            <span
                              title={link.url}
                              style={{
                                flex: 1,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {link.url}
                            </span>
                          )}
                          {link.kind === 'WEB' && (
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Открыть"
                            >
                              <ExternalLink size={13} />
                            </a>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 24, minWidth: 24, padding: 0 }}
                            onClick={() => editor.removeRelationshipLink(primaryRel.id, link.id)}
                            title="Удалить ссылку"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}

                      <div className="link-add-row">
                        <select
                          className="input-control link-kind-select"
                          value={newLinkKind}
                          onChange={(e) => setNewLinkKind(e.target.value as 'WEB' | 'FILE')}
                        >
                          <option value="WEB">WEB</option>
                          <option value="FILE">FILE</option>
                        </select>
                        <input
                          type="text"
                          className="input-control link-url-input"
                          placeholder="https://..."
                          value={newLinkUrl}
                          onChange={(e) => setNewLinkUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newLinkUrl.trim()) {
                              editor.addRelationshipLink(primaryRel.id, newLinkUrl, newLinkKind);
                              setNewLinkUrl('');
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary link-add-btn"
                          onClick={() => {
                            if (newLinkUrl.trim()) {
                              editor.addRelationshipLink(primaryRel.id, newLinkUrl, newLinkKind);
                              setNewLinkUrl('');
                            }
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">
                        Изображения на линии связи ({relImages.length})
                      </span>
                      <input
                        ref={relImageInputRef}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleRelImageUpload}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={() => relImageInputRef.current?.click()}
                      >
                        <ImagePlus size={16} />
                        <span>Прикрепить изображение…</span>
                      </button>

                      {relImages.map((bImg) => (
                        <div key={bImg.id} className="link-item" style={{ marginTop: 6 }}>
                          <img
                            src={getCachedAssetObjectUrl(doc.id, bImg.assetId)}
                            alt=""
                            style={{
                              width: 44,
                              height: 32,
                              objectFit: 'contain',
                              borderRadius: 4,
                            }}
                          />
                          <span style={{ flex: 1, fontSize: 12 }}>
                            {Math.round(bImg.width)}×{Math.round(bImg.height)} px
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() =>
                              editor.removeRelationshipImage(primaryRel.id, bImg.id)
                            }
                            title="Удалить изображение"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            );
          })()
          )
        ) : (
          <>
            {selectedNode &&
              pluginInspectorSections.map((sec) =>
                sec.renderNodeSection ? (
                  <React.Fragment key={`node-plugin-${sec.id}`}>
                    {sec.renderNodeSection({
                      doc,
                      editor,
                      isDark,
                      node: selectedNode,
                      selectedNodeIds: targetIds,
                      onOpenAttachedFiles,
                      onOpenInspectorTab: onTabChange,
                    })}
                  </React.Fragment>
                ) : null,
              )}

            {activeTab === 'style' ? (
              <>
                {allLocked && (
              <div className="locked-inspector-banner">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 650 }}>
                  <Lock size={14} />
                  <span>{isMulti ? 'Выделенные узлы заблокированы' : 'Узел заблокирован'}</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                  onClick={() => editor.toggleLockNodes(targetIds)}
                >
                  Разблокировать
                </button>
              </div>
            )}

            {isMulti ? (
              <div className="multi-select-inspector-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      Выделено веток: {selectedNodes.length}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      Изменения цвета, шрифта, формы и нумерации применяются ко всей группе.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 28, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                    onClick={() => editor.selectNode(selectedNode.id)}
                  >
                    Оставить 1
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, height: 30, fontSize: 12, padding: '0 10px' }}
                    disabled={allLocked}
                    onClick={() => editor.numberNodes(targetIds)}
                    title="Пронумеровать выбранные узлы сверху вниз (1. 2. 3.)"
                  >
                    <ListOrdered size={14} />
                    <span>Пронумеровать</span>
                  </button>
                  {selectedNodes.some((n) => /^\s*\d+[.)]\s+/.test(n.text)) && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 30, fontSize: 12, padding: '0 10px' }}
                      disabled={allLocked}
                      onClick={() => editor.unnumberNodes(targetIds)}
                      title="Убрать нумерацию с выбранных узлов"
                    >
                      <span>Снять номера</span>
                    </button>
                  )}
                </div>

                {canReorderSiblingNodes(doc, targetIds) && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span className="field-label">Порядок одноранговых ветвей</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'rotate-ccw')}
                        title="Циклически сдвинуть выделенные одноранговые ветки против часовой стрелки (Alt + [)"
                      >
                        <RotateCcw size={13} />
                        <span>Сдвиг ↺</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'rotate-cw')}
                        title="Циклически сдвинуть выделенные одноранговые ветки по часовой стрелке (Alt + ])"
                      >
                        <RotateCw size={13} />
                        <span>Сдвиг ↻</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-cw')}
                        title="Отсортировать одноранговые ветки (А→Я / 1→9) по часовой стрелке (Alt + Shift + ])"
                      >
                        <span>Сорт. А→Я ↻</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-ccw')}
                        title="Отсортировать одноранговые ветки (А→Я / 1→9) против часовой стрелки (Alt + Shift + [)"
                      >
                        <span>Сорт. А→Я ↺</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="field-group">
                <span className="field-label">Текст узла</span>
                <textarea
                  className="textarea-control"
                  style={{ minHeight: 62 }}
                  disabled={isSingleLocked}
                  value={selectedNode.text}
                  onChange={(e) => editor.updateNodeText(selectedNode.id, e.target.value)}
                />
              </div>
            )}

            {hasCentral && (() => {
              const centralNodes = selectedNodes.filter((n) => n.kind === 'central');
              const primaryCentralShape =
                selectedNode.kind === 'central'
                  ? resolveCentralShape(selectedNode.style.centralShape)
                  : resolveCentralShape(centralNodes[0]?.style.centralShape);
              const allSameCentralShape =
                centralNodes.length > 0 &&
                centralNodes.every(
                  (n) => resolveCentralShape(n.style.centralShape) === primaryCentralShape,
                );
              const activeCentralMeta = allSameCentralShape
                ? getCentralShapeMeta(primaryCentralShape)
                : null;
              const hasCentralCover = Boolean(
                selectedNode.kind === 'central' && selectedNode.attachments.centralImageAssetId,
              );

              return (
                <div className="field-group">
                  <span className="field-label">Форма центральной идеи</span>
                  <div className="box-shape-grid" role="group" aria-label="Форма центральной идеи">
                    {CENTRAL_SHAPES.map((meta) => {
                      const isActive = allSameCentralShape && primaryCentralShape === meta.id;
                      const previewGeom = buildCentralShapeGeometry(meta.id, 3, 2.5, 30, 17, 0);
                      return (
                        <button
                          key={meta.id}
                          type="button"
                          className={`box-shape-btn central-shape-btn ${isActive ? 'active' : ''}`}
                          disabled={allLocked}
                          aria-pressed={isActive}
                          title={`${meta.label} — ${meta.purpose}`}
                          onClick={() => editor.setCentralsShape(targetIds, meta.id)}
                        >
                          <svg
                            width="36"
                            height="22"
                            viewBox="0 0 36 22"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d={previewGeom.pathD}
                              fill={
                                isActive
                                  ? lightenHex(selectedNode.style.branchColor, 0.84)
                                  : 'rgba(148, 163, 184, 0.14)'
                              }
                              stroke={isActive ? selectedNode.style.branchColor : 'currentColor'}
                              strokeWidth="2"
                              strokeLinejoin={previewGeom.strokeLinejoin}
                            />
                          </svg>
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeCentralMeta && (
                    <div className="box-shape-purpose">
                      {hasCentralCover
                        ? `${activeCentralMeta.purpose} (отобразится, если убрать обложку во вкладке «Контент»)`
                        : activeCentralMeta.purpose}
                    </div>
                  )}
                </div>
              );
            })()}

            {hasNonCentral && (
              <div className="field-group">
                <span className="field-label">Форма ветки</span>
                <div className="segmented-row">
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => n.kind === 'organic') ? 'btn-primary' : ''}`}
                    style={{ height: 34 }}
                    disabled={allLocked}
                    onClick={() => editor.setNodesKind(targetIds, 'organic')}
                  >
                    Органическая
                  </button>
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => n.kind === 'box') ? 'btn-primary' : ''}`}
                    style={{ height: 34 }}
                    disabled={allLocked}
                    onClick={() => editor.setNodesKind(targetIds, 'box')}
                  >
                    Блок (Box)
                  </button>
                </div>
              </div>
            )}

            {hasBox && (() => {
              const boxNodes = selectedNodes.filter((n) => n.kind === 'box');
              const primaryShape =
                selectedNode.kind === 'box'
                  ? resolveBoxShape(selectedNode.style.boxShape)
                  : resolveBoxShape(boxNodes[0]?.style.boxShape);
              const allSameShape =
                boxNodes.length > 0 &&
                boxNodes.every((n) => resolveBoxShape(n.style.boxShape) === primaryShape);
              const activeMeta = allSameShape ? getBoxShapeMeta(primaryShape) : null;

              return (
                <div className="field-group">
                  <span className="field-label">Фигура блока</span>
                  <div className="box-shape-grid" role="group" aria-label="Фигура блока">
                    {BOX_SHAPES.map((meta) => {
                      const isActive = allSameShape && primaryShape === meta.id;
                      const previewGeom = buildBoxShapeGeometry(meta.id, 3, 2.5, 30, 17, 0);
                      return (
                        <button
                          key={meta.id}
                          type="button"
                          className={`box-shape-btn ${isActive ? 'active' : ''}`}
                          disabled={allLocked}
                          aria-pressed={isActive}
                          title={`${meta.label} — ${meta.purpose}`}
                          onClick={() => editor.setBoxesShape(targetIds, meta.id)}
                        >
                          <svg
                            width="36"
                            height="22"
                            viewBox="0 0 36 22"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d={previewGeom.pathD}
                              fill={
                                isActive
                                  ? lightenHex(selectedNode.style.branchColor, 0.84)
                                  : 'rgba(148, 163, 184, 0.14)'
                              }
                              stroke={isActive ? selectedNode.style.branchColor : 'currentColor'}
                              strokeWidth="1.7"
                              strokeLinejoin={previewGeom.strokeLinejoin}
                            />
                            {previewGeom.detailPathD && (
                              <path
                                d={previewGeom.detailPathD}
                                fill="none"
                                stroke={isActive ? selectedNode.style.branchColor : 'currentColor'}
                                strokeWidth="1.3"
                                strokeLinejoin="round"
                                opacity="0.8"
                              />
                            )}
                          </svg>
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeMeta && (
                    <div className="box-shape-purpose">{activeMeta.purpose}</div>
                  )}
                </div>
              );
            })()}

            {hasNonCentral && (() => {
              const nonCentralNodes = selectedNodes.filter((n) => n.kind !== 'central');
              return (
                <div className="field-group">
                  <span className="field-label">Пресеты ролей</span>
                  <div className="role-preset-grid" role="group" aria-label="Пресеты ролей">
                    {BOX_ROLE_PRESETS.map((preset) => {
                      const isActive =
                        nonCentralNodes.length > 0 &&
                        nonCentralNodes.every(
                          (n) =>
                            n.kind === 'box' &&
                            resolveBoxShape(n.style.boxShape) === preset.boxShape &&
                            n.style.branchColor.toLowerCase() === preset.color.toLowerCase(),
                        );
                      const iconGeom = buildBoxShapeGeometry(preset.boxShape, 2, 1.5, 20, 13, 0);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`role-preset-btn ${isActive ? 'active' : ''}`}
                          disabled={allLocked}
                          aria-pressed={isActive}
                          title={`${preset.label} — ${preset.description}`}
                          onClick={() => editor.applyBoxRolePreset(targetIds, preset.id)}
                        >
                          <svg
                            width="24"
                            height="16"
                            viewBox="0 0 24 16"
                            fill="none"
                            aria-hidden="true"
                            style={{ flexShrink: 0 }}
                          >
                            <path
                              d={iconGeom.pathD}
                              fill={lightenHex(preset.color, 0.82)}
                              stroke={preset.color}
                              strokeWidth="1.6"
                              strokeLinejoin={iconGeom.strokeLinejoin}
                            />
                            {iconGeom.detailPathD && (
                              <path
                                d={iconGeom.detailPathD}
                                fill="none"
                                stroke={preset.color}
                                strokeWidth="1.2"
                                strokeLinejoin="round"
                              />
                            )}
                          </svg>
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="field-group">
              <span className="field-label">Цвет ветки (Clean V4)</span>
              <div className="color-swatches" style={allLocked ? { opacity: 0.45 } : undefined}>
                {palette.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`color-swatch ${
                      selectedNode.style.branchColor.toLowerCase() === hex.toLowerCase()
                        ? 'selected'
                        : ''
                    }`}
                    style={{ backgroundColor: hex }}
                    disabled={allLocked}
                    onClick={() => editor.setBranchesColor(targetIds, hex)}
                    title={hex}
                  />
                ))}
                <input
                  type="color"
                  disabled={allLocked}
                  value={selectedNode.style.branchColor}
                  onChange={(e) => editor.setBranchesColor(targetIds, e.target.value)}
                  title="Произвольный цвет ветки"
                  style={{ width: 28, height: 28, padding: 0, border: 'none', background: 'none' }}
                />
              </div>
            </div>

            {(hasBox || hasCentral) && (
              <div className="field-group">
                <span className="field-label">
                  {hasCentral && !hasBox ? 'Заливка центра' : 'Заливка блока'}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="color"
                    disabled={allLocked}
                    value={selectedNode.style.fillColor ?? (hasCentral && !hasBox ? '#ffffff' : '#e0f2fe')}
                    onChange={(e) => editor.setFillColors(targetIds, e.target.value)}
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {selectedNode.style.fillColor ?? (hasCentral && !hasBox ? '#ffffff' : '')}
                  </span>
                </div>
              </div>
            )}

            <div className="field-group">
              <span className="field-label">Типографика</span>
              <select
                className="input-control"
                disabled={allLocked}
                value={selectedNode.style.fontFamily}
                onChange={(e) =>
                  editor.updateNodesStyle(targetIds, { fontFamily: e.target.value })
                }
              >
                {AVAILABLE_FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 32, padding: '0 10px' }}
                  disabled={allLocked}
                  onClick={() =>
                    editor.updateNodesStyle(targetIds, {
                      fontSize: selectedNode.style.fontSize - 2,
                    })
                  }
                >
                  −
                </button>
                <span
                  style={{
                    minWidth: 48,
                    textAlign: 'center',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {selectedNode.style.fontSize} px
                </span>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 32, padding: '0 10px' }}
                  disabled={allLocked}
                  onClick={() =>
                    editor.updateNodesStyle(targetIds, {
                      fontSize: selectedNode.style.fontSize + 2,
                    })
                  }
                >
                  +
                </button>

                <button
                  type="button"
                  className={`icon-btn ${selectedNode.style.bold ? 'active' : ''}`}
                  disabled={allLocked}
                  onClick={() =>
                    editor.updateNodesStyle(targetIds, { bold: !selectedNode.style.bold })
                  }
                  title="Жирный (Cmd/Ctrl + B)"
                >
                  <Bold size={15} />
                </button>
                <button
                  type="button"
                  className={`icon-btn ${selectedNode.style.italic ? 'active' : ''}`}
                  disabled={allLocked}
                  onClick={() =>
                    editor.updateNodesStyle(targetIds, { italic: !selectedNode.style.italic })
                  }
                  title="Курсив (Cmd/Ctrl + I)"
                >
                  <Italic size={15} />
                </button>
                <input
                  type="color"
                  disabled={allLocked}
                  value={selectedNode.style.textColor}
                  onChange={(e) =>
                    editor.updateNodesStyle(targetIds, { textColor: e.target.value })
                  }
                  title="Цвет текста"
                  style={{ width: 26, height: 26, border: 'none', background: 'none', padding: 0 }}
                />
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">Геометрия и поведение</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${allPinned ? 'btn-primary' : ''}`}
                  style={{ height: 32, fontSize: 12.5 }}
                  disabled={allLocked}
                  title="Защищает позицию и изгиб ветки от авто-выравнивания Clean Up (Alt+P)"
                  onClick={() => editor.togglePinNodes(targetIds)}
                >
                  <Pin size={14} />
                  <span>
                    {allPinned
                      ? isMulti
                        ? 'Все закреплены'
                        : 'Закреплена'
                      : 'Pin (Alt+P)'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`btn ${allLocked ? 'btn-primary' : ''}`}
                  style={{ height: 32, fontSize: 12.5 }}
                  title="Запрещает любые ручные изменения, перемещение и удаление узла (Alt+L)"
                  onClick={() => editor.toggleLockNodes(targetIds)}
                >
                  {allLocked ? <Lock size={14} /> : <Unlock size={14} />}
                  <span>
                    {allLocked
                      ? isMulti
                        ? 'Разблокировать все'
                        : 'Заблокирована'
                      : anyLocked
                        ? 'Заблок. все'
                        : 'Lock (Alt+L)'}
                  </span>
                </button>

                {hasCustomCurve && !allLocked && (
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => editor.resetNodesControlPoints(targetIds)}
                  >
                    <RotateCcw size={14} />
                    <span>Сбросить изгиб</span>
                  </button>
                )}
              </div>
            </div>

            {canDeleteSelected && (
              <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  className="btn"
                  style={{
                    width: '100%',
                    color: 'var(--danger)',
                    borderColor: '#fecaca',
                    background: 'var(--danger-soft)',
                  }}
                  onClick={() =>
                    isMulti ? editor.deleteNodes(targetIds) : editor.deleteNode(selectedNode.id)
                  }
                >
                  <Trash2 size={15} />
                  <span>
                    {isMulti
                      ? `Удалить выделенные (${selectedNodes.length})`
                      : 'Удалить узел с поддеревом'}
                  </span>
                </button>
              </div>
            )}
          </>
        ) : (
          /* ======================== КОНТЕНТ ВЕТКИ: ЗАМЕТКИ, ФАЙЛЫ, ССЫЛКИ, КАРТИНКИ ======================== */
          <>
            {isSingleLocked && (
              <div className="locked-inspector-banner">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 650 }}>
                  <Lock size={14} />
                  <span>Узел заблокирован (только чтение)</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                  onClick={() => editor.toggleLock(selectedNode!.id)}
                >
                  Разблокировать
                </button>
              </div>
            )}

            <RichNotesEditor
              nodeId={selectedNode!.id}
              notesHtml={selectedNode!.attachments.notesHtml}
              disabled={isSingleLocked}
              onChange={(html) => editor.setNotesHtml(selectedNode!.id, html)}
            />

            {/* Вложенная карта (Sub-map / Drill-down) */}
            {onOpenLinkedMap && (
              <div className="field-group">
                <span className="field-label">Вложенная карта (Sub-map)</span>
                {selectedNode.attachments.linkedMapId ? (
                  <div className="submap-link-card">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 650,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={selectedNode.attachments.linkedMapTitle || 'Вложенная карта'}
                      >
                        🗺️{' '}
                        {availableMaps.find((m) => m.id === selectedNode.attachments.linkedMapId)
                          ?.title ??
                          selectedNode.attachments.linkedMapTitle ??
                          'Вложенная карта'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                      onClick={() => onOpenLinkedMap(selectedNode.attachments.linkedMapId!)}
                    >
                      Открыть →
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ height: 28, minWidth: 28, padding: 0 }}
                      disabled={isSingleLocked}
                      onClick={() => editor.unlinkNodeSubmap(selectedNode.id)}
                      title="Отвязать подкарту"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {onExtractSubmap && (
                      <button
                        type="button"
                        className="btn"
                        disabled={isSingleLocked}
                        onClick={() =>
                          onExtractSubmap(selectedNode.id, selectedNode.childrenIds.length > 0)
                        }
                      >
                        <span>
                          🗺️{' '}
                          {selectedNode.childrenIds.length > 0
                            ? `Вынести поддерево (${selectedNode.childrenIds.length}) в подкарту`
                            : 'Создать вложенную подкарту'}
                        </span>
                      </button>
                    )}

                    {availableMaps.filter((m) => m.id !== doc.id).length > 0 && (
                      <select
                        className="input-control"
                        disabled={isSingleLocked}
                        value=""
                        onChange={(e) => {
                          const targetId = e.target.value;
                          if (!targetId) return;
                          const target = availableMaps.find((m) => m.id === targetId);
                          editor.linkNodeToSubmap(selectedNode.id, targetId, target?.title);
                        }}
                      >
                        <option value="">Привязать существующую карту…</option>
                        {availableMaps
                          .filter((m) => m.id !== doc.id)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.title}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="field-group">
              <span className="field-label">
                Прикреплённые файлы ({selectedNode!.attachments.attachedFiles?.length ?? 0})
              </span>
              <input
                ref={fileInputRef}
                type="file"
                style={{ display: 'none' }}
                onChange={handleNodeFileUpload}
              />
              <button
                type="button"
                className="btn"
                disabled={isSingleLocked}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={15} />
                <span>Прикрепить файл…</span>
              </button>

              {fileError && (
                <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 4 }}>
                  {fileError}
                </div>
              )}

              {(selectedNode!.attachments.attachedFiles ?? []).map((f, idx, arr) => (
                <div key={f.id} className="link-item" style={{ marginTop: 6 }}>
                  <Paperclip size={14} style={{ flexShrink: 0, color: '#9333ea' }} />
                  <button
                    type="button"
                    className="attached-file-open-btn"
                    onClick={() =>
                      onOpenAttachedFiles
                        ? onOpenAttachedFiles(arr, idx, selectedNode!.text)
                        : void handleDownloadAttachedFile(f)
                    }
                    title={`Открыть «${f.name}» в режиме просмотра`}
                  >
                    <div className="attached-file-name">{f.name}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      {formatByteSize(f.byteSize)}
                    </div>
                  </button>
                  {onOpenAttachedFiles && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ height: 26, minWidth: 26, padding: 0 }}
                      onClick={() => onOpenAttachedFiles(arr, idx, selectedNode!.text)}
                      title="Открыть в режиме разделённого экрана"
                    >
                      <Eye size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 26, minWidth: 26, padding: 0 }}
                    onClick={() => void handleDownloadAttachedFile(f)}
                    title="Скачать прикреплённый файл"
                  >
                    <Download size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 26, minWidth: 26, padding: 0 }}
                    disabled={isSingleLocked}
                    onClick={() => editor.removeFileFromNode(selectedNode!.id, f.id)}
                    title="Удалить файл"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <div className="field-group">
              <span className="field-label">Гиперссылки ({selectedNode.attachments.links.length})</span>
              {selectedNode.attachments.links.map((link) => (
                <div key={link.id} className="link-item">
                  <Link2 size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                  {link.kind === 'WEB' ? (
                    <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
                      {link.url}
                    </a>
                  ) : (
                    <span
                      title={link.url}
                      style={{
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {link.url}
                    </span>
                  )}
                  {link.kind === 'WEB' && (
                    <a href={link.url} target="_blank" rel="noopener noreferrer" title="Открыть">
                      <ExternalLink size={13} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 24, minWidth: 24, padding: 0 }}
                    disabled={isSingleLocked}
                    onClick={() => editor.removeLink(selectedNode.id, link.id)}
                    title="Удалить ссылку"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}

              <div className="link-add-row">
                <select
                  className="input-control link-kind-select"
                  disabled={isSingleLocked}
                  value={newLinkKind}
                  onChange={(e) => setNewLinkKind(e.target.value as 'WEB' | 'FILE')}
                >
                  <option value="WEB">WEB</option>
                  <option value="FILE">FILE</option>
                </select>
                <input
                  type="text"
                  className="input-control link-url-input"
                  placeholder="https://..."
                  disabled={isSingleLocked}
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newLinkUrl.trim()) {
                      editor.addLink(selectedNode.id, newLinkUrl, newLinkKind);
                      setNewLinkUrl('');
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary link-add-btn"
                  disabled={isSingleLocked}
                  onClick={() => {
                    if (newLinkUrl.trim()) {
                      editor.addLink(selectedNode.id, newLinkUrl, newLinkKind);
                      setNewLinkUrl('');
                    }
                  }}
                >
                  +
                </button>
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">
                {selectedNode.kind === 'central'
                  ? 'Обложка Центральной идеи'
                  : `Изображения на ветке (${selectedNode.attachments.branchImages.length})`}
              </span>

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleImageUpload}
              />

              <button
                type="button"
                className="btn"
                disabled={isSingleLocked}
                onClick={() => imageInputRef.current?.click()}
              >
                <ImagePlus size={16} />
                <span>Прикрепить изображение…</span>
              </button>

              {selectedNode.kind === 'central' && selectedNode.attachments.centralImageAssetId && (
                <div className="link-item" style={{ marginTop: 6 }}>
                  <img
                    src={getCachedAssetObjectUrl(
                      doc.id,
                      selectedNode.attachments.centralImageAssetId,
                    )}
                    alt=""
                    style={{ width: 44, height: 32, objectFit: 'contain', borderRadius: 4 }}
                  />
                  <span style={{ flex: 1, fontSize: 12 }}>Обложка центра</span>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={isSingleLocked}
                    onClick={() => editor.removeImageAttachment(selectedNode.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}

              {selectedNode.attachments.branchImages.map((bImg) => (
                <div key={bImg.id} className="link-item" style={{ marginTop: 6 }}>
                  <img
                    src={getCachedAssetObjectUrl(doc.id, bImg.assetId)}
                    alt=""
                    style={{ width: 44, height: 32, objectFit: 'contain', borderRadius: 4 }}
                  />
                  <span style={{ flex: 1, fontSize: 12 }}>
                    {Math.round(bImg.width)}×{Math.round(bImg.height)} px
                    {bImg.rotation ? ` · ${Math.round(bImg.rotation)}°` : ''}
                  </span>
                  {Boolean(bImg.rotation) && (
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={isSingleLocked}
                      title="Сбросить поворот (0°)"
                      onClick={() =>
                        editor.updateBranchImage(selectedNode.id, bImg.id, { rotation: 0 })
                      }
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={isSingleLocked}
                    onClick={() => editor.removeImageAttachment(selectedNode.id, bImg.id)}
                    title="Удалить изображение"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            {selectedNode.attachments.legacyTask && (
              <div className="field-group">
                <span className="field-label">Метаданные задачи (.imx)</span>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  {selectedNode.attachments.legacyTask.startDate && (
                    <div>Старт: {selectedNode.attachments.legacyTask.startDate}</div>
                  )}
                  {selectedNode.attachments.legacyTask.dueDate && (
                    <div>Срок: {selectedNode.attachments.legacyTask.dueDate}</div>
                  )}
                  {selectedNode.attachments.legacyTask.completion !== undefined && (
                    <div>Готовность: {selectedNode.attachments.legacyTask.completion}%</div>
                  )}
                </div>
              </div>
            )}
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
