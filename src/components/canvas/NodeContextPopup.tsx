import React, { useState } from 'react';
import {
  BOX_SHAPES,
  CENTRAL_SHAPES,
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  resolveBoxShape,
  resolveCentralShape,
} from '../../core/geometry/boxShapes';
import {
  getDescendantCount,
  isFramelessPresentationNode,
  isFreeRootNode,
} from '../../core/model/document';
import { CLEAN_V4_PALETTE, isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import type {
  GizmoIntentDescriptor,
  NodeGizmoOrbContext,
} from '../../core/gizmo';
import type { AttachedFile, MapDocument, MindNode } from '../../core/model/types';
import { useRegisteredInspectorSections } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useResolvedUiDark } from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';

const QUICK_ICONS = ['⭐', '💡', '🔥', '✅', '⚠️', '❗', '❓', '🎯', '📌', '❤️', '🚀', '📎'];

interface NodeContextPopupProps {
  doc: MapDocument;
  node: MindNode;
  editor: EditorController;
  dotsScreenPos: { x: number; y: number };
  overflowGizmoIntents?: GizmoIntentDescriptor[];
  gizmoContext?: NodeGizmoOrbContext | null;
  onClose: () => void;
  onStartConnectRelationship: (sourceNodeId: string) => void;
  onOpenInspectorTab: (tab: 'style' | 'content') => void;
  onOpenAttachedFiles?: (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => void;
  onOpenSendToMap?: (nodeIds: string[]) => void;
}

export const NodeContextPopup: React.FC<NodeContextPopupProps> = ({
  doc,
  node,
  editor,
  dotsScreenPos,
  overflowGizmoIntents = [],
  gizmoContext = null,
  onClose,
  onStartConnectRelationship,
  onOpenInspectorTab,
  onOpenAttachedFiles,
  onOpenSendToMap,
}) => {
  const { t, format } = useLanguage();
  const [subPanel, setSubPanel] = useState<'none' | 'brush' | 'attachments'>('none');
  const [hoverHint, setHoverHint] = useState<string>(() => t('Выберите действие с узлом'));
  const pluginSections = useRegisteredInspectorSections();
  const uiDark = useResolvedUiDark();
  const isDark =
    uiDark || isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(doc.settings.backgroundColor);

  const isCentral = node.kind === 'central';
  const isFreeRoot = isFreeRootNode(doc, node.id);
  const isFrameless = isFramelessPresentationNode(node);
  const isLocked = Boolean(node.locked);
  const canDelete = !isLocked && (!isCentral || doc.rootIds.length > 1);
  const hasBoundary = Boolean(doc.boundaries?.some((b) => b.nodeId === node.id));
  const palette = doc.settings.palette.length > 0 ? doc.settings.palette : CLEAN_V4_PALETTE;

  // The plugin controls and comfort mode can make the menu taller than the tile grid.
  const popupRef = React.useRef<HTMLDivElement>(null);
  const flipBelow = dotsScreenPos.y < window.innerHeight / 2;
  React.useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    const container = popup.offsetParent as HTMLElement | null;
    const width = container?.clientWidth || window.innerWidth;
    const height = container?.clientHeight || window.innerHeight;
    const half = popup.offsetWidth / 2 + 8;
    const left = Math.max(half, Math.min(width - half, dotsScreenPos.x));
    popup.style.left = `${left}px`;
    popup.style.setProperty('--popup-tip-x', `${popup.offsetWidth / 2 + dotsScreenPos.x - left}px`);
    const available = flipBelow ? height - dotsScreenPos.y - 30 : dotsScreenPos.y - 26;
    const clipped = popup.scrollHeight > available;
    popup.style.maxHeight = clipped ? `${available}px` : '';
    popup.style.overflowY = clipped ? 'auto' : '';
  });

  return (
    <div
      ref={popupRef}
      className={`node-context-popup ${flipBelow ? 'flipped-below' : ''}`}
      style={{
        top: `${flipBelow ? dotsScreenPos.y + 22 : dotsScreenPos.y - 18}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="popup-node-caption" title={node.text}>
        <span style={{ backgroundColor: node.style.branchColor }} aria-hidden="true" />
        <strong>
          {node.text.trim() || (isCentral ? t('Центральная идея') : t('Узел без названия'))}
        </strong>
      </div>
      <div className="popup-grid-3x3">
        {/* (1,1) Жёлтая: Конвертация Органическая ветка <-> Блок Box (для центра/свободного узла — дочерний блок или рамка) */}
        <button
          type="button"
          className="popup-tile tile-yellow"
          disabled={isLocked}
          onMouseEnter={() =>
            setHoverHint(
              isLocked
                ? t('Узел заблокирован — снимите замок (🔒) в Кисти или Инспекторе')
                : isCentral || isFreeRoot
                  ? isFreeRoot && isFrameless
                    ? t('Обернуть в рамку блока (Box)')
                    : t('Добавить дочерний блок (Box)')
                  : node.kind === 'box'
                    ? t('Преобразовать в органическую ветку')
                    : t('Преобразовать в ветку-блок (Box)'),
            )
          }
          onClick={() => {
            if (isLocked) return;
            if (isFreeRoot && isFrameless) {
              editor.setNodesPresentation([node.id], 'box');
            } else if (isCentral || isFreeRoot) {
              editor.addChildNode(node.id, 'box');
            } else {
              editor.setNodeKind(node.id, node.kind === 'box' ? 'organic' : 'box');
            }
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path d="M2 19 C8 18, 11 12, 16 11 C11 14, 8 19, 2 21 Z" fill="#fff" />
            <path
              d="M6 4 L12 10 M12 10 L8 10 M12 10 L12 6"
              stroke="#fff"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="17"
              y="5"
              width="14"
              height="10"
              rx="2.5"
              stroke="#fff"
              strokeWidth="2"
            />
          </svg>
        </button>

        {/* (1,2) Лаймово-зелёная: Провести стрелку связи (Relationship) */}
        <button
          type="button"
          className="popup-tile tile-lime"
          onMouseEnter={() => setHoverHint(t('Провести стрелку связи (Relationship)'))}
          onClick={() => {
            onStartConnectRelationship(node.id);
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path
              d="M5 18 C10 8, 18 6, 27 6"
              stroke="#fff"
              strokeWidth="2.3"
              strokeDasharray="3.2 3.2"
              strokeLinecap="round"
            />
            <path
              d="M23 3 L28.5 6 L23.5 9.5"
              stroke="#fff"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {/* (1,3) Синяя: Контрольные точки кривой Безье / Сброс изгиба */}
        <button
          type="button"
          className={`popup-tile tile-blue ${doc.settings.controlPointsVisible ? 'active-ring' : ''}`}
          onMouseEnter={() =>
            setHoverHint(
              doc.settings.controlPointsVisible
                ? t('Скрыть контрольные точки кривых')
                : t('Настроить изгиб (контрольные точки)'),
            )
          }
          onClick={() => {
            editor.updateSettings({
              controlPointsVisible: !doc.settings.controlPointsVisible,
            });
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <circle cx="11" cy="6" r="3.3" stroke="#fff" strokeWidth="1.8" />
            <circle cx="27" cy="14" r="3.3" stroke="#fff" strokeWidth="1.8" />
            <path
              d="M14 6 C20 6, 19 14, 24 14"
              stroke="#fff"
              strokeWidth="1.7"
              strokeDasharray="2.5 2.5"
            />
            <path
              d="M9 9 L7 17 L10.5 15.5 L12.5 19 L14.5 18 L12.5 14.5 L15.5 14 Z"
              fill="#fff"
            />
          </svg>
        </button>

        {/* (2,1) Красная: Удалить ветку */}
        <button
          type="button"
          className="popup-tile tile-red"
          disabled={!canDelete}
          onMouseEnter={() =>
            setHoverHint(
              canDelete
                ? t('Удалить узел с поддеревом (Delete)')
                : t('Единственный центр нельзя удалить'),
            )
          }
          onClick={() => {
            if (!canDelete) return;
            editor.deleteNode(node.id);
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <circle cx="17" cy="11" r="8" stroke="#fff" strokeWidth="2" />
            <line
              x1="12.5"
              y1="11"
              x2="21.5"
              y2="11"
              stroke="#fff"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {/* (2,2) Изумрудно-зелёная: Вставить родительскую ветку / Clean Up / Сделать центральной идеей */}
        <button
          type="button"
          className="popup-tile tile-green"
          disabled={!isCentral && isLocked}
          onMouseEnter={() =>
            setHoverHint(
              !isCentral && isLocked
                ? t('Узел заблокирован — снимите замок (🔒) в Кисти или Инспекторе')
                : isCentral
                  ? t('Авто-выравнивание веток карты (Clean Up)')
                  : isFreeRoot
                    ? t('Сделать новой центральной идеей карты')
                    : t('Вставить промежуточную родительскую ветку'),
            )
          }
          onClick={() => {
            if (isCentral) {
              editor.cleanUpLayout();
            } else if (isLocked) {
              return;
            } else if (isFreeRoot) {
              editor.promoteFreeNodeToCentralIdea(node.id);
            } else {
              editor.insertParentNode(node.id);
            }
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path d="M4 19 C11 17, 16 10, 30 7 C20 11, 13 18, 4 21 Z" fill="#fff" />
            <circle cx="15" cy="9" r="4.2" fill="none" stroke="#fff" strokeWidth="1.6" />
            <path d="M15 7 L15 11 M13 9 L17 9" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>

        {/* (2,3) Голубая: Облачная граница (Cloud Boundary) вокруг поддерева */}
        <button
          type="button"
          className={`popup-tile tile-cyan ${hasBoundary ? 'active-ring' : ''}`}
          onMouseEnter={() =>
            setHoverHint(
              hasBoundary
                ? t('Убрать облачную границу поддерева')
                : t('Обвести поддерево облачной границей (Boundary)'),
            )
          }
          onClick={() => {
            editor.toggleBoundary(node.id);
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path
              d="M9.5 17.5 H24.5 C27 17.5 28.8 15.8 28.8 13.5 C28.8 11.4 27.2 9.8 25.1 9.6 C24.5 6.4 21.7 4.2 18.4 4.2 C15.5 4.2 13 6 12 8.6 C11.5 8.4 10.9 8.3 10.3 8.3 C7.8 8.3 5.8 10.3 5.8 12.8 C5.8 15.4 7.4 17.5 9.5 17.5 Z"
              fill="#fff"
            />
            <path
              d="M17.5 9.5 V14.5 M15 12 H20"
              stroke="#0284c7"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {/* (3,1) Индиго-фиолетовая: Редактировать текст узла (Карандаш) */}
        <button
          type="button"
          className="popup-tile tile-indigo"
          disabled={isLocked}
          onMouseEnter={() =>
            setHoverHint(
              isLocked
                ? t('Узел заблокирован — снимите замок (🔒) в Кисти или Инспекторе')
                : t('Редактировать текст узла (F2)'),
            )
          }
          onClick={() => {
            if (isLocked) return;
            editor.startEditing(node.id);
            onClose();
          }}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path
              d="M21.5 4.5 L25.5 8.5 L14 20 L9 20.5 L9.5 15.5 L21.5 4.5 Z"
              fill="#fff"
            />
            <line x1="19" y1="7" x2="23" y2="11" stroke="#4338ca" strokeWidth="1.6" />
          </svg>
        </button>

        {/* (3,2) Терракотово-коричневая: Быстрый стиль и цвет (Кисть) */}
        <button
          type="button"
          className={`popup-tile tile-brown ${subPanel === 'brush' ? 'active-ring' : ''}`}
          onMouseEnter={() => setHoverHint(t('Цвет ветки, шрифт и свёрнутость'))}
          onClick={() => setSubPanel((p) => (p === 'brush' ? 'none' : 'brush'))}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path
              d="M22.5 3.5 L26.5 7.5 L18.5 15.5 L14.5 11.5 L22.5 3.5 Z"
              fill="#fff"
            />
            <path
              d="M13.5 12.5 C11 13, 10 15.5, 8.5 18.5 C12 18.5, 15 17.5, 16.5 15.5 Z"
              fill="#fff"
            />
          </svg>
        </button>

        {/* (3,3) Розово-малиновая: Иконки, заметки, ссылки и изображения */}
        <button
          type="button"
          className={`popup-tile tile-pink ${subPanel === 'attachments' ? 'active-ring' : ''}`}
          onMouseEnter={() => setHoverHint(t('Иконки, заметки, ссылки и картинки'))}
          onClick={() => setSubPanel((p) => (p === 'attachments' ? 'none' : 'attachments'))}
        >
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none">
            <path
              d="M17 6.5 C19.5 6.5, 22.5 8.2, 22.5 12 C22.5 16.2, 19.5 18.5, 17 18.5 C14.5 18.5, 11.5 16.2, 11.5 12 C11.5 8.2, 14.5 6.5, 17 6.5 Z"
              fill="#fff"
            />
            <path
              d="M17 6.2 C17.5 4, 19.5 3, 21 3.5"
              stroke="#fff"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="12" cy="5.5" r="1.3" fill="#fff" />
          </svg>
        </button>
      </div>

      {/* Раскрывающаяся подпанель Кисти (цвета, форма блока, жирный/курсив, свернуть/закрепить) */}
      {subPanel === 'brush' && (
        <div className="popup-subpanel">
          <div className="popup-swatches">
            {palette.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={isLocked}
                className={`color-swatch ${
                  node.style.branchColor.toLowerCase() === hex.toLowerCase() ? 'selected' : ''
                }`}
                style={{ width: 20, height: 20, backgroundColor: hex }}
                onClick={() => {
                  if (isLocked) return;
                  editor.setBranchColor(node.id, hex);
                }}
                title={isLocked ? t('Узел заблокирован') : hex}
              />
            ))}
          </div>
          {isCentral && (
            <div className="popup-central-shape-strip" role="group" aria-label={t('Форма центральной идеи')}>
              {CENTRAL_SHAPES.map((meta) => {
                const active = resolveCentralShape(node.style.centralShape) === meta.id;
                const geom = buildCentralShapeGeometry(meta.id, 2.5, 2, 23, 14, 0);
                return (
                  <button
                    key={meta.id}
                    type="button"
                    disabled={isLocked}
                    className={`popup-shape-btn ${active ? 'active' : ''}`}
                    title={`${t(meta.label)} — ${t(meta.purpose)}`}
                    onMouseEnter={() => setHoverHint(`${t(meta.label)}: ${t(meta.purpose)}`)}
                    onClick={() => editor.setCentralShape(node.id, meta.id)}
                  >
                    <svg width="28" height="18" viewBox="0 0 28 18" fill="none" aria-hidden="true">
                      <path
                        d={geom.pathD}
                        fill={active ? 'rgba(2, 132, 199, 0.16)' : 'rgba(148, 163, 184, 0.12)'}
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinejoin={geom.strokeLinejoin}
                      />
                    </svg>
                  </button>
                );
              })}
            </div>
          )}
          {!isCentral && node.kind === 'box' && (
            <div className="popup-shape-strip" role="group" aria-label={t('Фигура блока')}>
              {BOX_SHAPES.map((meta) => {
                const active = resolveBoxShape(node.style.boxShape) === meta.id;
                const geom = buildBoxShapeGeometry(meta.id, 2.5, 2, 23, 14, 0);
                return (
                  <button
                    key={meta.id}
                    type="button"
                    disabled={isLocked}
                    className={`popup-shape-btn ${active ? 'active' : ''}`}
                    title={`${t(meta.label)} — ${t(meta.purpose)}`}
                    onMouseEnter={() => setHoverHint(`${t(meta.label)}: ${t(meta.purpose)}`)}
                    onClick={() => editor.setBoxShape(node.id, meta.id)}
                  >
                    <svg width="28" height="18" viewBox="0 0 28 18" fill="none" aria-hidden="true">
                      <path
                        d={geom.pathD}
                        fill={active ? 'rgba(2, 132, 199, 0.16)' : 'rgba(148, 163, 184, 0.12)'}
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinejoin={geom.strokeLinejoin}
                      />
                      {geom.detailPathD && (
                        <path
                          d={geom.detailPathD}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                        />
                      )}
                    </svg>
                  </button>
                );
              })}
            </div>
          )}
          <div className="popup-mini-actions">
            <button
              type="button"
              className={`popup-chip ${node.style.bold ? 'active' : ''}`}
              onClick={() => editor.updateNodeStyle(node.id, { bold: !node.style.bold })}
            >
              <b>B</b>
            </button>
            <button
              type="button"
              className={`popup-chip ${node.style.italic ? 'active' : ''}`}
              onClick={() => editor.updateNodeStyle(node.id, { italic: !node.style.italic })}
            >
              <i>I</i>
            </button>
            {node.childrenIds.length > 0 && (
              <button
                type="button"
                className={`popup-chip ${node.collapsed ? 'active' : ''}`}
                title={t('⌘/ · Alt+Клик — рекурсивно всё поддерево')}
                onClick={(e) => editor.toggleCollapse(node.id, { recursive: e.altKey })}
              >
                {node.collapsed
                  ? format('Развернуть (+{count})', { count: getDescendantCount(doc, node.id) })
                  : t('Свернуть')}
              </button>
            )}
            <button
              type="button"
              className={`popup-chip ${node.pinned ? 'active' : ''}`}
              disabled={isLocked}
              title={t('Защищает ветку от авто-выравнивания Clean Up (Alt+P)')}
              onClick={() => editor.togglePin(node.id)}
            >
              {node.pinned ? t('📌 Закреп.') : t('📌 Pin')}
            </button>
            <button
              type="button"
              className={`popup-chip ${isLocked ? 'active' : ''}`}
              title={t('Блокирует любые ручные изменения узла (Alt+L)')}
              onClick={() => editor.toggleLock(node.id)}
            >
              {isLocked ? t('🔒 Заблок.') : t('🔓 Lock')}
            </button>
            <button
              type="button"
              className="popup-chip"
              onClick={() => {
                onOpenInspectorTab('style');
                onClose();
              }}
            >
              {t('Ещё…')}
            </button>
          </div>
        </div>
      )}

      {/* Раскрывающаяся подпанель Иконок и Вложений */}
      {subPanel === 'attachments' && (
        <div className="popup-subpanel">
          <div className="popup-icons-grid">
            {QUICK_ICONS.map((ic) => {
              const active = Boolean(node.attachments.icons?.includes(ic));
              return (
                <button
                  key={ic}
                  type="button"
                  disabled={isLocked}
                  className={`popup-icon-btn ${active ? 'active' : ''}`}
                  onClick={() => {
                    if (isLocked) return;
                    editor.toggleNodeIcon(node.id, ic);
                  }}
                >
                  {ic}
                </button>
              );
            })}
          </div>
          <div className="popup-mini-actions">
            <button
              type="button"
              className="popup-chip"
              onClick={() => {
                onOpenInspectorTab('content');
                onClose();
              }}
            >
              {t('📝 Заметка / 🔗 Ссылка / 🖼️ Картинка')}
            </button>
            {!isLocked && node.childrenIds.length > 0 && (
              <button
                type="button"
                className="popup-chip"
                data-testid="popup-fold-children-to-note"
                title={t('Свернуть подветки в заметку')}
                onClick={() => {
                  editor.foldChildrenIntoNote(node.id);
                  onClose();
                }}
              >
                {t('📥 Подветки → заметка')}
              </button>
            )}
            {onOpenSendToMap && (
              <button
                type="button"
                className="popup-chip"
                data-testid="popup-send-to-map"
                title={t('Отправить узлы в другую карту')}
                onClick={() => {
                  onOpenSendToMap([node.id]);
                  onClose();
                }}
              >
                {t('↗ Отправить в карту…')}
              </button>
            )}
          </div>
        </div>
      )}

      {overflowGizmoIntents.length > 0 && gizmoContext && (
        <div
          className="popup-subpanel popup-plugin-strip"
          data-testid="gizmo-overflow-popup-strip"
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: isDark ? '#94a3b8' : '#64748b',
              marginBottom: 5,
            }}
          >
            {t('Дополнительные действия пульта')}
          </div>
          <div className="popup-mini-actions">
            {overflowGizmoIntents.map((intent) => (
              <button
                key={intent.id}
                type="button"
                className="popup-chip"
                data-gizmo-overflow-action={intent.id}
                disabled={Boolean(intent.disabled || !intent.onExecute)}
                onMouseEnter={() => setHoverHint(t(intent.tooltip || intent.label))}
                onClick={(e) => {
                  intent.onExecute?.(gizmoContext, {
                    shiftKey: e.shiftKey,
                    altKey: e.altKey,
                    metaKey: e.metaKey,
                    ctrlKey: e.ctrlKey,
                  });
                }}
              >
                {t(intent.label)}
              </button>
            ))}
          </div>
        </div>
      )}

      {pluginSections.map((sec) => {
        if (!sec.renderNodePopupStrip) return null;
        const el = sec.renderNodePopupStrip({
          doc,
          editor,
          isDark,
          node,
          onClosePopup: onClose,
          onOpenAttachedFiles,
          onOpenInspectorTab,
        });
        if (!el) return null;
        return (
          <div key={sec.id} className="popup-subpanel popup-plugin-strip">
            {el}
          </div>
        );
      })}

      {!isLocked && (isFreeRoot || (isCentral && doc.rootIds.length > 1)) && (
        <div className="popup-subpanel" style={{ padding: '6px 8px' }}>
          <div className="popup-mini-actions">
            {isFreeRoot && (
              <button
                type="button"
                className="popup-chip"
                onMouseEnter={() =>
                  setHoverHint(t('Превратить свободный узел в самостоятельную центральную идею'))
                }
                onClick={() => {
                  editor.promoteFreeNodeToCentralIdea(node.id);
                  onClose();
                }}
              >
                {t('⭐ Сделать центральной идеей')}
              </button>
            )}
            {isCentral && doc.rootIds.length > 1 && (
              <button
                type="button"
                className="popup-chip"
                onMouseEnter={() =>
                  setHoverHint(t('Сделать эту центральную идею свободным узлом на холсте'))
                }
                onClick={() => {
                  editor.demoteCentralIdeaToFreeNode(node.id);
                  onClose();
                }}
              >
                {t('🗒 Сделать свободным узлом')}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="popup-hint-bar">{hoverHint}</div>
    </div>
  );
};
