import { useStore } from '@tanstack/react-store';
import {
  ArrowLeftRight,
  Bold,
  Brain,
  Palette,
  Download,
  ExternalLink,
  Eye,
  ImagePlus,
  Italic,
  Link2,
  ListOrdered,
  Lock,
  Maximize2,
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
import { isNonTextContent } from '../../core/model/content';
import {
  FREE_NOTE_TONE_PALETTE,
  type FreeNoteTone,
  createId,
  getEffectiveVisibleChildrenIds,
  isCentralRootNode,
  isFramelessPresentationNode,
  isFreeRootNode,
  relationshipEndpointsLabel,
} from '../../core/model/document';
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import { getNodeStreamOriginMeta } from '../../core/model/streamSedimentation';
import {
  AVAILABLE_FONT_FAMILIES,
  CLEAN_V4_PALETTE,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  resolveCanvasBackground,
} from '../../core/model/palettes';
import { groupSubmapCandidatesByWorkspace } from '../../core/model/submap';
import {
  DEFAULT_WORKSPACE_ID,
  type AttachedFile,
  type MapSummary,
  type Workspace,
} from '../../core/model/types';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import { useRegisteredInspectorSections } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useResolvedUiDark } from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  getCachedAssetBytes,
  getCachedAssetObjectUrl,
  mapRepository,
} from '../../io/storage/mapRepository';
import { markdownNoteHtml, markdownSource } from './markdownNote';
import { RichNotesEditor } from './RichNotesEditor';

const QUICK_ICONS = ['⭐', '💡', '🔥', '✅', '⚠️', '❗', '❓', '🎯', '📌', '❤️', '🚀', '📎'];
const MAX_ATTACHED_FILE_BYTES = 10 * 1024 * 1024; // 10 МБ (лимит P2P-стриминга чанков)

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export type InspectorTab = 'style' | 'content' | 'thinking';

interface NodeInspectorProps {
  editor: EditorController;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  onOpenAttachedFiles?: (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => void;
  onOpenNodeContent?: (nodeId: string) => void;
  availableMaps?: MapSummary[];
  workspaces?: Workspace[];
  onOpenLinkedMap?: (mapId: string) => void;
  onExtractSubmap?: (nodeId: string, clearChildren: boolean) => void;
  onSendNodesToHorizon?: (nodeIds: string[]) => void;
  onOpenSendToMap?: (nodeIds: string[]) => void;
  onSproutForkVariant?: (parentNodeId: string, variantId: string) => Promise<void> | void;
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  editor,
  activeTab: requestedTab,
  onTabChange,
  onClose,
  onOpenAttachedFiles,
  onOpenNodeContent,
  availableMaps = [],
  workspaces = [],
  onOpenLinkedMap,
  onExtractSubmap,
  onSendNodesToHorizon,
  onOpenSendToMap,
  onSproutForkVariant,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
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
  const linkRowRef = useRef<HTMLDivElement | null>(null);
  const linkEscapedRef = useRef(false);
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
        format(
          'Файл «{name}» ({size}) превышает лимит 10 МБ для Local-First P2P синхронизации.',
          { name: file.name, size: formatByteSize(file.size) },
        ),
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
      setFileError(
        format('Файл «{name}» ещё загружается по P2P или недоступен локально.', {
          name: item.name,
        }),
      );
      return;
    }
    setFileError(null);
    const copy = new Uint8Array(entry.bytes.byteLength);
    copy.set(entry.bytes);
    const blob = new Blob([copy], { type: item.mimeType || 'application/octet-stream' });
    triggerFileDownload(blob, item.name || 'attachment');
  };

  // Когда ни один узел и ни одна связь не выделены — не загромождаем холст постоянной панелью.
  // Настройки фона, крутизны и органичности холста находятся в «Настройки» (⌘,).
  if (!selectedNode && !primaryRel) {
    return null;
  }

  const hasThinking = !!selectedNode && pluginInspectorSections.some(
    (section) => section.nodeTab === 'thinking' && section.renderNodeSection,
  );
  const activeTab = requestedTab === 'thinking' && !hasThinking ? 'style' : requestedTab;

  return (
    <aside className="floating-panel inspector-drawer" aria-label={t('Инспектор узла')}>
      <div className="inspector-header">
        <div className="inspector-tabs">
          <button
            type="button"
            className={`inspector-tab ${activeTab === 'style' ? 'active' : ''}`}
            aria-pressed={activeTab === 'style'}
            onClick={() => onTabChange('style')}
          >
            <Palette size={14} aria-hidden /> {t('Стиль')}
          </button>
          <button
            type="button"
            className={`inspector-tab ${activeTab === 'content' ? 'active' : ''}`}
            aria-pressed={activeTab === 'content'}
            onClick={() => onTabChange('content')}
          >
            <span aria-hidden>📝</span> {t('Контент')}
          </button>
          {hasThinking && (
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'thinking' ? 'active' : ''}`}
              aria-pressed={activeTab === 'thinking'}
              onClick={() => onTabChange('thinking')}
            >
              <Brain size={14} aria-hidden /> {t('Мышление')}
            </button>
          )}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} title={t('Скрыть инспектор')}>
          <X size={16} />
        </button>
      </div>

      <div className="inspector-body" key={activeTab}>
        {!selectedNode ? (
          /* ======================== ИНСПЕКТОР СОЕДИНИТЕЛЬНОЙ ЛИНИИ (RELATIONSHIP) ======================== */
          (() => {
            if (!primaryRel) return null;
            const endpoints = relationshipEndpointsLabel(doc, primaryRel);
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
                        ? format('Выделено связей: {count}', { count: selectedRels.length })
                        : t('Соединительная линия')}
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
                        title={endpoints}
                      >
                        {endpoints}
                      </div>
                    )}
                  </div>
                  {!isMultiRel && relArrowEnds === 'end' && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 28, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                      onClick={() => editor.reverseRelationshipDirection(primaryRel.id)}
                      title={t('Поменять местами начало и конец стрелки')}
                    >
                      <ArrowLeftRight size={13} />
                      <span>{t('Развернуть')}</span>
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
                        <span className="field-label">{t('Текст на линии связи')}</span>
                        <textarea
                          className="textarea-control"
                          style={{ minHeight: 58 }}
                          placeholder={t('Подпись связи…')}
                          value={primaryRel.label ?? ''}
                          onChange={(e) =>
                            editor.updateRelationshipLabel(primaryRel.id, e.target.value)
                          }
                        />
                      </div>
                    )}

                    <div className="field-group">
                      <span className="field-label">{t('Цвет линии (Clean V4)')}</span>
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
                          title={t('Произвольный цвет линии')}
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
                      <span className="field-label">{t('Тип линии')}</span>
                      <div className="segmented-row">
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'dashed' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'dashed' })
                          }
                        >
                          {t('Пунктир')}
                        </button>
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'dotted' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'dotted' })
                          }
                        >
                          {t('Точки')}
                        </button>
                        <button
                          type="button"
                          className={`btn ${relLineStyle === 'solid' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { lineStyle: 'solid' })
                          }
                        >
                          {t('Сплошная')}
                        </button>
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">{t('Направление связи')}</span>
                      <div className="segmented-row">
                        <button
                          type="button"
                          className={`btn ${relArrowEnds === 'end' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'end' })
                          }
                        >
                          {t('→ В одну')}
                        </button>
                        <button
                          type="button"
                          className={`btn ${relArrowEnds === 'both' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'both' })
                          }
                        >
                          {t('↔ В обе')}
                        </button>
                        <button
                          type="button"
                          title={t('Слабая связь без стрелок')}
                          className={`btn ${relArrowEnds === 'none' ? 'btn-primary' : ''}`}
                          style={{ height: 32, fontSize: 12 }}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { arrowEnds: 'none' })
                          }
                        >
                          {t('— Слабая')}
                        </button>
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">
                        {format('Толщина линии ({width} px)', { width: relStrokeW })}
                      </span>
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
                            {format('Изгиб дуги ({value})', {
                              value: Math.round(primaryRel.curvatureOffset ?? -60),
                            })}
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                            onClick={() => editor.updateRelationshipCurvature(primaryRel.id, -60)}
                          >
                            <RotateCcw size={11} />
                            <span>{t('Сброс')}</span>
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
                      <span className="field-label">{t('Типографика и плашка подписи')}</span>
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
                          title={t('Жирный (Cmd/Ctrl + B)')}
                        >
                          <Bold size={15} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${relItalic ? 'active' : ''}`}
                          onClick={() =>
                            editor.updateRelationshipsStyle(relTargetIds, { italic: !relItalic })
                          }
                          title={t('Курсив (Cmd/Ctrl + I)')}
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
                          title={t('Цвет текста подписи')}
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
                          title={t('Заливка плашки подписи')}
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
                        <span className="field-label">{t('Быстрые иконки на линии')}</span>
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
                                title={format('Переключить иконку {icon}', { icon: ic })}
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
                            ? format('Удалить выделенные связи ({count})', {
                                count: selectedRels.length,
                              })
                            : t('Удалить соединительную линию')}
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
                        {format('Прикреплённые файлы ({count})', { count: relFiles.length })}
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
                        <span>{t('Прикрепить файл…')}</span>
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
                                    primaryRel.label || t('Соединительная линия'),
                                  )
                                : void handleDownloadAttachedFile(f)
                            }
                            title={format('Открыть «{name}» в режиме просмотра', { name: f.name })}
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
                                  primaryRel.label || t('Соединительная линия'),
                                )
                              }
                              title={t('Открыть в режиме разделённого экрана')}
                            >
                              <Eye size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 26, minWidth: 26, padding: 0 }}
                            onClick={() => void handleDownloadAttachedFile(f)}
                            title={t('Скачать прикреплённый файл')}
                          >
                            <Download size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 26, minWidth: 26, padding: 0 }}
                            onClick={() => editor.removeFileFromRelationship(primaryRel.id, f.id)}
                            title={t('Удалить файл')}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="field-group">
                      <span className="field-label">
                        {format('Гиперссылки ({count})', { count: relLinks.length })}
                      </span>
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
                              title={t('Открыть')}
                            >
                              <ExternalLink size={13} />
                            </a>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ height: 24, minWidth: 24, padding: 0 }}
                            onClick={() => editor.removeRelationshipLink(primaryRel.id, link.id)}
                            title={t('Удалить ссылку')}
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
                        {format('Изображения на линии связи ({count})', {
                          count: relImages.length,
                        })}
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
                        <span>{t('Прикрепить изображение…')}</span>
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
                            title={t('Удалить изображение')}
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
        ) : (
          <>
            {selectedNode &&
              pluginInspectorSections.map((sec) =>
                sec.renderNodeSection && (sec.nodeTab ?? 'content') === activeTab ? (
                  <React.Fragment key={`node-plugin-${sec.id}`}>
                    {sec.renderNodeSection({
                      doc,
                      editor,
                      isDark,
                      node: selectedNode,
                      selectedNodeIds: targetIds,
                      onOpenAttachedFiles,
                      onOpenInspectorTab: onTabChange,
                      onSproutForkVariant,
                      onSendNodesToHorizon,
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
                  <span>
                    {isMulti ? t('Выделенные узлы заблокированы') : t('Узел заблокирован')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                  onClick={() => editor.toggleLockNodes(targetIds)}
                >
                  {t('Разблокировать')}
                </button>
              </div>
            )}

            {isMulti ? (
              <div className="multi-select-inspector-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      {format('Выделено веток: {count}', { count: selectedNodes.length })}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {t('Изменения цвета, шрифта, формы и нумерации применяются ко всей группе.')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 28, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                    onClick={() => editor.selectNode(selectedNode.id)}
                  >
                    {t('Оставить 1')}
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, height: 30, fontSize: 12, padding: '0 10px' }}
                    disabled={allLocked}
                    onClick={() => editor.numberNodes(targetIds)}
                    title={t('Пронумеровать выбранные узлы сверху вниз (1. 2. 3.)')}
                  >
                    <ListOrdered size={14} />
                    <span>{t('Пронумеровать')}</span>
                  </button>
                  {selectedNodes.some((n) => /^\s*\d+[.)]\s+/.test(n.text)) && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 30, fontSize: 12, padding: '0 10px' }}
                      disabled={allLocked}
                      onClick={() => editor.unnumberNodes(targetIds)}
                      title={t('Убрать нумерацию с выбранных узлов')}
                    >
                      <span>{t('Снять номера')}</span>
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
                    <span className="field-label">{t('Порядок одноранговых ветвей')}</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'rotate-ccw')}
                        title={t(
                          'Циклически сдвинуть выделенные одноранговые ветки против часовой стрелки (Alt + [)',
                        )}
                      >
                        <RotateCcw size={13} />
                        <span>{t('Сдвиг ↺')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'rotate-cw')}
                        title={t(
                          'Циклически сдвинуть выделенные одноранговые ветки по часовой стрелке (Alt + ])',
                        )}
                      >
                        <RotateCw size={13} />
                        <span>{t('Сдвиг ↻')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-cw')}
                        title={t(
                          'Отсортировать одноранговые ветки (А→Я / 1→9) по часовой стрелке (Alt + Shift + ])',
                        )}
                      >
                        <span>{t('Сорт. А→Я ↻')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-ccw')}
                        title={t(
                          'Отсортировать одноранговые ветки (А→Я / 1→9) против часовой стрелки (Alt + Shift + [)',
                        )}
                      >
                        <span>{t('Сорт. А→Я ↺')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-created-cw')}
                        title={t(
                          'Отсортировать одноранговые ветки по очерёдности создания (по часовой стрелке)',
                        )}
                      >
                        <span>{t('По созданию ↻')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 30, fontSize: 11.5, padding: '0 8px' }}
                        disabled={allLocked}
                        onClick={() => editor.reorderSiblingNodes(targetIds, 'sort-created-ccw')}
                        title={t(
                          'Отсортировать одноранговые ветки по очерёдности создания (против часовой стрелки)',
                        )}
                      >
                        <span>{t('По созданию ↺')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {isFreeRootNode(doc, selectedNode.id) && (
                  <div
                    className="multi-select-inspector-card"
                    data-testid="free-node-inspector-card"
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>{t('Свободный узел')}</div>
                        {selectedNode.projection?.anchorNodeId &&
                          doc.nodes[selectedNode.projection.anchorNodeId] && (
                            <div
                              style={{
                                fontSize: 11,
                                color: 'var(--text-secondary)',
                                marginTop: 2,
                              }}
                            >
                              {format('Проекция к: «{title}»', {
                                title:
                                  doc.nodes[selectedNode.projection.anchorNodeId]!.text ||
                                  t('Центральная идея'),
                              })}
                            </div>
                          )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        data-testid="promote-free-to-central-btn"
                        disabled={isSingleLocked}
                        style={{ height: 28, padding: '0 10px', fontSize: 11.5, flexShrink: 0 }}
                        onClick={() => editor.promoteFreeNodeToCentralIdea(selectedNode.id)}
                        title={t('Превратить свободный узел в самостоятельную центральную идею карты')}
                      >
                        {t('⭐ Сделать центральной идеей')}
                      </button>
                    </div>

                    {selectedNode.presentation === 'sticky-note' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginRight: 2 }}>
                          {t('Оттенок стикера:')}
                        </span>
                        {(
                          ['amber', 'mint', 'sky', 'rose', 'lavender', 'auto'] satisfies FreeNoteTone[]
                        ).map((tone) => {
                          const swatchHex =
                            tone === 'auto'
                              ? (selectedNode.projection?.anchorNodeId
                                  ? doc.nodes[selectedNode.projection.anchorNodeId]?.style.branchColor
                                  : undefined) ?? '#0284c7'
                              : FREE_NOTE_TONE_PALETTE[tone]?.stroke ?? '#eab308';
                          return (
                            <button
                              key={tone}
                              type="button"
                              disabled={isSingleLocked}
                              onClick={() => editor.setFreeNodesTone([selectedNode.id], tone)}
                              title={
                                tone === 'auto'
                                  ? t('В цвет ближайшей ветки')
                                  : format('Оттенок: {tone}', { tone })
                              }
                              style={{
                                width: 18,
                                height: 18,
                                borderRadius: '50%',
                                border: '1.5px solid rgba(148,163,184,0.55)',
                                background: swatchHex,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {isCentralRootNode(doc, selectedNode.id) && doc.rootIds.length > 1 && (
                  <div className="field-group">
                    <button
                      type="button"
                      className="btn"
                      data-testid="demote-central-to-free-btn"
                      disabled={isSingleLocked}
                      style={{ height: 30, fontSize: 12 }}
                      onClick={() => editor.demoteCentralIdeaToFreeNode(selectedNode.id)}
                      title={t('Открепить эту центральную идею обратно в свободный узел на холсте')}
                    >
                      {t('🗒 Сделать свободным узлом')}
                    </button>
                  </div>
                )}

                <div className="field-group">
                  <span className="field-label">
                    {isNonTextContent(selectedNode.content)
                      ? t('Подпись / имя узла')
                      : t('Текст узла')}
                  </span>
                  <textarea
                    className="textarea-control"
                    style={{ minHeight: 62 }}
                    disabled={isSingleLocked}
                    placeholder={
                      isNonTextContent(selectedNode.content)
                        ? t('Подпись (опционально)…')
                        : undefined
                    }
                    value={selectedNode.text}
                    onChange={(e) => editor.updateNodeText(selectedNode.id, e.target.value)}
                  />
                </div>

                {(() => {
                  const childIds = getEffectiveVisibleChildrenIds(doc, selectedNode.id);
                  if (!canReorderSiblingNodes(doc, childIds)) return null;
                  return (
                    <div
                      className="field-group"
                      data-testid="parent-children-order-section"
                    >
                      <span className="field-label">
                        {format('Порядок дочерних ветвей ({count})', { count: childIds.length })}
                      </span>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'rotate-ccw')}
                          title={t('Сдвинуть дочерние ветви против часовой стрелки')}
                        >
                          <RotateCcw size={13} />
                          <span>{t('Сдвиг ↺')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'rotate-cw')}
                          title={t('Сдвинуть дочерние ветви по часовой стрелке')}
                        >
                          <RotateCw size={13} />
                          <span>{t('Сдвиг ↻')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'sort-cw')}
                          title={t('Отсортировать дочерние ветви (А→Я / 1→9) по часовой стрелке')}
                        >
                          <span>{t('А→Я ↻')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'sort-ccw')}
                          title={t(
                            'Отсортировать дочерние ветви (А→Я / 1→9) против часовой стрелки',
                          )}
                        >
                          <span>{t('А→Я ↺')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'sort-created-cw')}
                          title={t(
                            'Отсортировать дочерние ветви по очерёдности создания (по часовой стрелке)',
                          )}
                        >
                          <span>{t('По созданию ↻')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                          onClick={() => editor.reorderSiblingNodes(childIds, 'sort-created-ccw')}
                          title={t(
                            'Отсортировать дочерние ветви по очерёдности создания (против часовой стрелки)',
                          )}
                        >
                          <span>{t('По созданию ↺')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </>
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
                  <span className="field-label">{t('Форма центральной идеи')}</span>
                  <div className="box-shape-grid" role="group" aria-label={t('Форма центральной идеи')}>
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
                          title={`${t(meta.label)} — ${t(meta.purpose)}`}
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
                          <span>{t(meta.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeCentralMeta && (
                    <div className="box-shape-purpose">
                      {hasCentralCover
                        ? format(
                            '{purpose} (отобразится, если убрать обложку во вкладке «Контент»)',
                            { purpose: t(activeCentralMeta.purpose) },
                          )
                        : t(activeCentralMeta.purpose)}
                    </div>
                  )}
                </div>
              );
            })()}

            {hasNonCentral && selectedNodes.some((n) => !isFreeRootNode(doc, n.id)) && (
              <div className="field-group">
                <span className="field-label">{t('Форма ветки')}</span>
                <div className="segmented-row">
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => n.kind === 'organic') ? 'btn-primary' : ''}`}
                    style={{ height: 34 }}
                    disabled={allLocked}
                    onClick={() => editor.setNodesKind(targetIds, 'organic')}
                  >
                    {t('Органическая')}
                  </button>
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => n.kind === 'box' && !isFramelessPresentationNode(n)) ? 'btn-primary' : ''}`}
                    style={{ height: 34 }}
                    disabled={allLocked}
                    onClick={() => editor.setNodesKind(targetIds, 'box')}
                  >
                    {t('Блок (Box)')}
                  </button>
                </div>
              </div>
            )}

            {hasBox && selectedNodes.some((n) => isNonTextContent(n.content)) && (
              <div className="field-group">
                <span className="field-label">{t('Оформление медиа / файла')}</span>
                <div className="segmented-row">
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => isFramelessPresentationNode(n)) ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12 }}
                    disabled={allLocked}
                    onClick={() => {
                      const nextPres =
                        selectedNode.content?.type === 'image' ||
                        (selectedNode.content?.type === 'video' &&
                          Boolean(selectedNode.content.posterAssetId))
                          ? 'frameless-media'
                          : 'glyph';
                      editor.setNodesPresentation(targetIds, nextPres);
                    }}
                  >
                    {t('Как есть / Глиф')}
                  </button>
                  <button
                    type="button"
                    className={`btn ${selectedNodes.every((n) => !isFramelessPresentationNode(n)) ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12 }}
                    disabled={allLocked}
                    onClick={() => editor.setNodesPresentation(targetIds, 'box')}
                  >
                    {t('В рамке блока')}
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
                  <span className="field-label">{t('Фигура блока')}</span>
                  <div className="box-shape-grid" role="group" aria-label={t('Фигура блока')}>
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
                          title={`${t(meta.label)} — ${t(meta.purpose)}`}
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
                          <span>{t(meta.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeMeta && (
                    <div className="box-shape-purpose">{t(activeMeta.purpose)}</div>
                  )}
                </div>
              );
            })()}

            {hasNonCentral && (() => {
              const nonCentralNodes = selectedNodes.filter((n) => n.kind !== 'central');
              return (
                <div className="field-group">
                  <span className="field-label">{t('Пресеты ролей')}</span>
                  <div className="role-preset-grid" role="group" aria-label={t('Пресеты ролей')}>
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
                          title={`${t(preset.label)} — ${t(preset.description)}`}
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
                          <span>{t(preset.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="field-group">
              <span className="field-label">{t('Цвет ветки (Clean V4)')}</span>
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
                  title={t('Произвольный цвет ветки')}
                  style={{ width: 28, height: 28, padding: 0, border: 'none', background: 'none' }}
                />
              </div>
            </div>

            {(hasBox || hasCentral) && (
              <div className="field-group">
                <span className="field-label">
                  {hasCentral && !hasBox ? t('Заливка центра') : t('Заливка блока')}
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
              <span className="field-label">{t('Типографика')}</span>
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
                  title={t('Жирный (Cmd/Ctrl + B)')}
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
                  title={t('Курсив (Cmd/Ctrl + I)')}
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
                  title={t('Цвет текста')}
                  style={{ width: 26, height: 26, border: 'none', background: 'none', padding: 0 }}
                />
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">{t('Геометрия и поведение')}</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${allPinned ? 'btn-primary' : ''}`}
                  style={{ height: 32, fontSize: 12.5 }}
                  disabled={allLocked}
                  title={t('Защищает позицию и изгиб ветки от авто-выравнивания Clean Up (Alt+P)')}
                  onClick={() => editor.togglePinNodes(targetIds)}
                >
                  <Pin size={14} />
                  <span>
                    {allPinned
                      ? isMulti
                        ? t('Все закреплены')
                        : t('Закреплена')
                      : 'Pin (Alt+P)'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`btn ${allLocked ? 'btn-primary' : ''}`}
                  style={{ height: 32, fontSize: 12.5 }}
                  title={t('Запрещает любые ручные изменения, перемещение и удаление узла (Alt+L)')}
                  onClick={() => editor.toggleLockNodes(targetIds)}
                >
                  {allLocked ? <Lock size={14} /> : <Unlock size={14} />}
                  <span>
                    {allLocked
                      ? isMulti
                        ? t('Разблокировать все')
                        : t('Заблокирована')
                      : anyLocked
                        ? t('Заблок. все')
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
                    <span>{t('Сбросить изгиб')}</span>
                  </button>
                )}

                {!allLocked &&
                  selectedNodes.some(
                    (n) => Boolean(n.geometry.userSized) || Boolean(n.geometry.rotation),
                  ) && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 32, fontSize: 12.5 }}
                      onClick={() => editor.resetNodeSizeAndRotation(targetIds)}
                      title={t('Сбросить ручной масштаб и угол поворота узла')}
                    >
                      <RotateCcw size={14} />
                      <span>{t('Сбросить размер и угол')}</span>
                    </button>
                  )}

                {!allLocked &&
                  selectedNodes.some((n) => n.kind !== 'central' && n.parentId !== null) && (
                    <button
                      type="button"
                      className="btn"
                      data-testid="detach-branch-to-free-btn"
                      style={{ height: 32, fontSize: 12.5 }}
                      onClick={() =>
                        editor.detachNodesToFreeSpace(targetIds, {
                          preferStickyNoteForPlainText: true,
                        })
                      }
                      title={t(
                        'Отсоединить ветку от родителя в свободный узел с сохранением ID, поддерева и связей (или Alt+Drag)',
                      )}
                    >
                      <span>{t('🗒 В свободный узел')}</span>
                    </button>
                  )}
              </div>

              {(hasBox || hasCentral) && (
                <div style={{ marginTop: 10 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 4,
                    }}
                  >
                    <span className="field-label" style={{ marginBottom: 0 }}>
                      {format('Поворот ({angle}°)', {
                        angle: Math.round(selectedNode.geometry.rotation ?? 0),
                      })}
                    </span>
                    {Boolean(selectedNode.geometry.rotation) && !allLocked && (
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={() => editor.setNodesRotation(targetIds, 0)}
                      >
                        0°
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    aria-label={t('Угол поворота узла')}
                    min={-180}
                    max={180}
                    step={1}
                    disabled={allLocked}
                    value={Math.round(selectedNode.geometry.rotation ?? 0)}
                    onChange={(e) =>
                      editor.setNodesRotation(targetIds, Number.parseFloat(e.target.value))
                    }
                  />
                </div>
              )}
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
                      ? format('Удалить выделенные ({count})', { count: selectedNodes.length })
                      : t('Удалить узел с поддеревом')}
                  </span>
                </button>
              </div>
            )}
          </>
        ) : activeTab === 'content' && (
          /* ======================== КОНТЕНТ ВЕТКИ: ЗАМЕТКИ, ФАЙЛЫ, ССЫЛКИ, КАРТИНКИ ======================== */
          <>
            {isSingleLocked && (
              <div className="locked-inspector-banner">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 650 }}>
                  <Lock size={14} />
                  <span>{t('Узел заблокирован (только чтение)')}</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 9px', fontSize: 11.5, flexShrink: 0 }}
                  onClick={() => editor.toggleLock(selectedNode!.id)}
                >
                  {t('Разблокировать')}
                </button>
              </div>
            )}

            {selectedNode.attachments.notesFormat === 'markdown' ||
            selectedNode.attachments.notesFormat === 'html' ? (
              <label className="field-group">
                <div className="notes-header-row">
                  <span className="field-label">
                    {selectedNode.attachments.notesFormat === 'html'
                      ? t('Заметка · HTML')
                      : t('Заметка · Markdown')}
                  </span>
                  {onOpenNodeContent && (
                    <button
                      type="button"
                      className="notes-tool-btn"
                      title={t('Открыть во вьювере')}
                      aria-label={t('Открыть во вьювере')}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenNodeContent(selectedNode.id);
                      }}
                    >
                      <Maximize2 size={13} />
                    </button>
                  )}
                </div>
                <textarea
                  className="input"
                  style={{ minHeight: 220, resize: 'vertical', fontFamily: 'monospace', lineHeight: 1.5 }}
                  placeholder={
                    selectedNode.attachments.notesFormat === 'html'
                      ? t('Вставьте HTML-код. Для просмотра нажмите 📝 на ветке.')
                      : t('Введите Markdown. Для просмотра нажмите 📝 на ветке.')
                  }
                  disabled={isSingleLocked}
                  value={markdownSource(selectedNode.attachments.notesHtml)}
                  onChange={(e) => editor.setNotesHtml(selectedNode.id, markdownNoteHtml(e.target.value))}
                />
              </label>
            ) : (
            <RichNotesEditor
              nodeId={selectedNode!.id}
              notesHtml={selectedNode!.attachments.notesHtml}
              disabled={isSingleLocked}
              headerAction={
                onOpenNodeContent ? (
                  <button
                    type="button"
                    className="notes-tool-btn"
                    title={t('Открыть во вьювере')}
                    aria-label={t('Открыть во вьювере')}
                    onClick={() => onOpenNodeContent(selectedNode!.id)}
                  >
                    <Maximize2 size={13} />
                  </button>
                ) : undefined
              }
              onChange={(html) => editor.setNotesHtml(selectedNode!.id, html)}
            />
            )}

            {selectedNode.content?.type === 'image' &&
              (() => {
                const primaryAssetId = selectedNode.content.assetId;
                const primaryMeta = doc.assets[primaryAssetId];
                const primaryUrl = getCachedAssetObjectUrl(doc.id, primaryAssetId);
                if (!primaryUrl && !primaryMeta) return null;
                const natW = primaryMeta?.width ?? selectedNode.content.width;
                const natH = primaryMeta?.height ?? selectedNode.content.height;
                const origName = primaryMeta?.originalName || selectedNode.text || 'image.png';

                return (
                  <div className="field-group" data-testid="inspector-primary-image-card">
                    <span className="field-label">{t('Полноразмерное изображение узла')}</span>
                    <div
                      className="link-item"
                      style={{ alignItems: 'center', gap: 10, padding: '8px 10px' }}
                    >
                      {primaryUrl && (
                        <img
                          src={primaryUrl}
                          alt={origName}
                          style={{
                            width: 56,
                            height: 42,
                            objectFit: 'contain',
                            borderRadius: 6,
                            background: 'rgba(15, 23, 42, 0.08)',
                          }}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={origName}
                        >
                          {origName}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          {natW && natH ? `${natW} × ${natH} px` : t('Оригинал')}
                          {primaryMeta?.byteSize ? ` · ${formatByteSize(primaryMeta.byteSize)}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ height: 28, minWidth: 28, padding: 0 }}
                        title={t('Скачать полноразмерный оригинал')}
                        onClick={() =>
                          void handleDownloadAttachedFile({
                            id: `primary-${primaryAssetId}`,
                            assetId: primaryAssetId,
                            name: origName,
                            mimeType: primaryMeta?.mimeType || 'image/png',
                            byteSize: primaryMeta?.byteSize ?? 0,
                          })
                        }
                      >
                        <Download size={14} />
                      </button>
                    </div>
                  </div>
                );
              })()}

            {/* Вложенная карта (Sub-map / Drill-down) */}
            {onOpenLinkedMap && (() => {
              const currentWorkspaceId = doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;
              const linkedSummary = selectedNode.attachments.linkedMapId
                ? availableMaps.find((m) => m.id === selectedNode.attachments.linkedMapId)
                : undefined;
              const linkedWorkspaceId = linkedSummary?.workspaceId ?? currentWorkspaceId;
              const isCrossStarLink =
                Boolean(linkedSummary) && linkedWorkspaceId !== currentWorkspaceId;
              const linkedWorkspace = isCrossStarLink
                ? workspaces.find((w) => w.id === linkedWorkspaceId)
                : undefined;
              const submapGroups = groupSubmapCandidatesByWorkspace({
                maps: availableMaps,
                currentMapId: doc.id,
                currentWorkspaceId,
                workspaces,
              });
              const useOptgroups = workspaces.length > 0 || submapGroups.length > 1;

              return (
              <div className="field-group">
                <span className="field-label">{t('Вложенная карта (Sub-map)')}</span>
                {selectedNode.attachments.linkedMapId ? (
                  <div className="submap-link-card" data-testid="inspector-submap-card">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12.5,
                          fontWeight: 650,
                          minWidth: 0,
                        }}
                        title={
                          linkedSummary?.title ??
                          selectedNode.attachments.linkedMapTitle ??
                          t('Вложенная карта')
                        }
                      >
                        <MindMapixBrandMark size={16} />
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {linkedSummary?.title ??
                            selectedNode.attachments.linkedMapTitle ??
                            t('Вложенная карта')}
                        </span>
                      </div>
                      {isCrossStarLink && (
                        <div
                          data-testid="inspector-submap-star-badge"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            marginTop: 3,
                            fontSize: 11,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <span
                            className="workspace-color-dot"
                            style={{
                              background: linkedWorkspace?.color ?? '#38bdf8',
                              width: 6,
                              height: 6,
                            }}
                          />
                          <span>
                            {format('Звезда: {name}', {
                              name: linkedWorkspace?.name ?? t('Другая звезда'),
                            })}
                          </span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                      onClick={() => onOpenLinkedMap(selectedNode.attachments.linkedMapId!)}
                    >
                      {t('Открыть →')}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ height: 28, minWidth: 28, padding: 0 }}
                      disabled={isSingleLocked}
                      onClick={() => editor.unlinkNodeSubmap(selectedNode.id)}
                      title={t('Отвязать подкарту')}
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
                        <MindMapixBrandMark size={15} />
                        <span>
                          {selectedNode.childrenIds.length > 0
                            ? format('Вынести поддерево ({count}) в подкарту', {
                                count: selectedNode.childrenIds.length,
                              })
                            : t('Создать вложенную подкарту')}
                        </span>
                      </button>
                    )}

                    {submapGroups.length > 0 && (
                      <select
                        className="input-control"
                        data-testid="inspector-submap-select"
                        disabled={isSingleLocked}
                        value=""
                        onChange={(e) => {
                          const targetId = e.target.value;
                          if (!targetId) return;
                          const target = availableMaps.find((m) => m.id === targetId);
                          editor.linkNodeToSubmap(selectedNode.id, targetId, target?.title);
                        }}
                      >
                        <option value="">{t('Привязать существующую карту…')}</option>
                        {useOptgroups
                          ? submapGroups.map((group) => (
                              <optgroup
                                key={group.workspaceId}
                                label={
                                  group.isCurrentWorkspace
                                    ? format('{name} (текущая звезда)', {
                                        name: group.workspaceName,
                                      })
                                    : `★ ${group.workspaceName}`
                                }
                              >
                                {group.maps.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.title}
                                  </option>
                                ))}
                              </optgroup>
                            ))
                          : submapGroups.flatMap((group) =>
                              group.maps.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.title}
                                </option>
                              )),
                            )}
                      </select>
                    )}
                  </div>
                )}

                {onSendNodesToHorizon && (
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 4 }}
                    onClick={() => onSendNodesToHorizon([selectedNode.id])}
                    title={t('Спроецировать этот узел на новый контекст на Поверхности Горизонта')}
                  >
                    <span>{t('✧ На Горизонт (проекция в контекст)…')}</span>
                  </button>
                )}
                {onOpenSendToMap && submapGroups.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    data-testid="inspector-send-to-map-btn"
                    style={{ marginTop: 4 }}
                    onClick={() => onOpenSendToMap(targetIds)}
                    title={t('Отправить узлы в другую карту')}
                  >
                    <span>{t('↗ Отправить в карту…')}</span>
                  </button>
                )}
              </div>
              );
            })()}

            <div className="field-group">
              <span className="field-label">
                {format('Прикреплённые файлы ({count})', {
                  count: selectedNode!.attachments.attachedFiles?.length ?? 0,
                })}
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
                <span>{t('Прикрепить файл…')}</span>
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
                    title={format('Открыть «{name}» в режиме просмотра', { name: f.name })}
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
                      title={t('Открыть в режиме разделённого экрана')}
                    >
                      <Eye size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 26, minWidth: 26, padding: 0 }}
                    onClick={() => void handleDownloadAttachedFile(f)}
                    title={t('Скачать прикреплённый файл')}
                  >
                    <Download size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 26, minWidth: 26, padding: 0 }}
                    disabled={isSingleLocked}
                    onClick={() => editor.removeFileFromNode(selectedNode!.id, f.id)}
                    title={t('Удалить файл')}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <div className="field-group">
              <span className="field-label">
                {format('Гиперссылки ({count})', { count: selectedNode.attachments.links.length })}
              </span>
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
                    <a href={link.url} target="_blank" rel="noopener noreferrer" title={t('Открыть')}>
                      <ExternalLink size={13} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 24, minWidth: 24, padding: 0 }}
                    disabled={isSingleLocked}
                    onClick={() => editor.removeLink(selectedNode.id, link.id)}
                    title={t('Удалить ссылку')}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}

              <div
                ref={linkRowRef}
                className="link-add-row"
                onBlur={(e) => {
                  if (linkEscapedRef.current) {
                    linkEscapedRef.current = false;
                    return;
                  }
                  if (e.relatedTarget instanceof Node && linkRowRef.current?.contains(e.relatedTarget)) {
                    return;
                  }
                  if (newLinkUrl.trim()) {
                    editor.addLink(selectedNode.id, newLinkUrl, newLinkKind);
                    setNewLinkUrl('');
                  }
                }}
              >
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
                      e.preventDefault();
                      editor.addLink(selectedNode.id, newLinkUrl, newLinkKind);
                      setNewLinkUrl('');
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      linkEscapedRef.current = true;
                      setNewLinkUrl('');
                      e.currentTarget.blur();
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
                  ? t('Обложка Центральной идеи')
                  : format('Изображения на ветке ({count})', {
                      count: selectedNode.attachments.branchImages.length,
                    })}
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
                <span>{t('Прикрепить изображение…')}</span>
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
                  <span style={{ flex: 1, fontSize: 12 }}>{t('Обложка центра')}</span>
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
                      title={t('Сбросить поворот (0°)')}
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
                    title={t('Удалить изображение')}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            {(() => {
              const streamOrigin = getNodeStreamOriginMeta(selectedNode);
              if (!streamOrigin) return null;
              return (
                <div className="field-group" data-testid="node-stream-origin-section">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <span className="field-label">
                      {format('Исток фразы (#{seq} · ×{mass})', {
                        seq: streamOrigin.seq,
                        mass: streamOrigin.mass,
                      })}
                    </span>
                    <button
                      type="button"
                      data-testid="copy-stream-origin-to-notes-btn"
                      className="btn"
                      style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                      disabled={isSingleLocked}
                      onClick={() => editor.copyStreamOriginToNotes(selectedNode.id)}
                    >
                      {t('В заметку')}
                    </button>
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: 'rgba(148, 163, 184, 0.1)',
                    }}
                  >
                    «{streamOrigin.excerpt}»
                  </div>
                  {streamOrigin.facets.length > 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {format('Грани повторов ({count}):', { count: streamOrigin.facets.length })}
                      </span>
                      {streamOrigin.facets.map((facet, fIdx) => {
                        const isCurrent =
                          facet.text.trim().toLowerCase() ===
                          selectedNode.text.trim().toLowerCase();
                        return (
                          <div
                            key={`${facet.seq}-${fIdx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                              fontSize: 11.5,
                            }}
                          >
                            <span style={{ flex: 1 }}>{facet.text}</span>
                            {!isCurrent && (
                              <button
                                type="button"
                                className="popup-chip"
                                style={{ fontSize: 10.5, padding: '2px 6px' }}
                                disabled={isSingleLocked}
                                onClick={() =>
                                  editor.promoteStreamOriginFacet(selectedNode.id, facet.text)
                                }
                              >
                                {t('Заголовком')}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {selectedNode.attachments.legacyTask && (
              <div className="field-group">
                <span className="field-label">{t('Метаданные задачи (.imx)')}</span>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  {selectedNode.attachments.legacyTask.startDate && (
                    <div>
                      {format('Старт: {value}', {
                        value: selectedNode.attachments.legacyTask.startDate,
                      })}
                    </div>
                  )}
                  {selectedNode.attachments.legacyTask.dueDate && (
                    <div>
                      {format('Срок: {value}', {
                        value: selectedNode.attachments.legacyTask.dueDate,
                      })}
                    </div>
                  )}
                  {selectedNode.attachments.legacyTask.completion !== undefined && (
                    <div>
                      {format('Готовность: {value}%', {
                        value: selectedNode.attachments.legacyTask.completion,
                      })}
                    </div>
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
