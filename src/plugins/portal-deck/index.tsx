// SPDX-License-Identifier: Apache-2.0

import { ArrowUpRight, Columns2, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { MindMapixBrandMark } from '../../components/common/MindMapixBrandMark';
import { DEFAULT_WORKSPACE_ID, type Point } from '../../core/model/types';
import type { MindMapixPlugin, PluginEditorContext } from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import './portalDeck.css';

export const PORTAL_DECK_PLUGIN_ID = 'portal-deck';

export interface PortalDeckSession {
  editor: EditorController;
  docId: string;
  nodeId: string;
  linkedMapId: string;
  linkedMapTitle?: string;
  clientPoint: Point;
  onNavigate: () => void;
  onOpenInSplit?: () => void;
  onOpenInspectorTab?: (tab: 'style' | 'content') => void;
}

let activeSession: PortalDeckSession | null = null;
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const fn of listeners) fn();
}

function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSessionSnapshot(): PortalDeckSession | null {
  return activeSession;
}

export function openPortalDeck(session: PortalDeckSession): void {
  activeSession = session;
  emitChange();
}

export function closePortalDeck(): void {
  if (!activeSession) return;
  activeSession = null;
  emitChange();
}

export function getActivePortalDeckSession(): PortalDeckSession | null {
  return activeSession;
}

interface ResolvedPortalMeta {
  title?: string;
  nodeCount?: number;
  workspaceName?: string;
  workspaceColor?: string;
}

const DECK_WIDTH = 276;
const DECK_ESTIMATED_HEIGHT = 126;
const VIEWPORT_MARGIN = 12;

export function computePortalDeckPosition(
  anchor: Point,
  viewport: { width: number; height: number },
): { left: number; top: number } {
  const vw = Math.max(DECK_WIDTH + VIEWPORT_MARGIN * 2, viewport.width);
  const vh = Math.max(DECK_ESTIMATED_HEIGHT + VIEWPORT_MARGIN * 2, viewport.height);
  const rawLeft = anchor.x - DECK_WIDTH / 2;
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(vw - DECK_WIDTH - VIEWPORT_MARGIN, Math.round(rawLeft)),
  );
  const belowTop = anchor.y + 10;
  const top =
    belowTop + DECK_ESTIMATED_HEIGHT + VIEWPORT_MARGIN <= vh
      ? Math.max(VIEWPORT_MARGIN, Math.round(belowTop))
      : Math.max(VIEWPORT_MARGIN, Math.round(anchor.y - DECK_ESTIMATED_HEIGHT - 22));
  return { left, top };
}

const PortalDeckHud: React.FC<PluginEditorContext> = ({ doc, editor, isDark }) => {
  const session = useSyncExternalStore(subscribeSession, getSessionSnapshot, () => null);
  const isMine = Boolean(session && session.editor === editor && session.docId === doc.id);
  const deckRef = useRef<HTMLDivElement | null>(null);
  const [meta, setMeta] = useState<ResolvedPortalMeta | null>(null);

  const currentWorkspaceId = doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;

  // Закрываем пульт, если целевой узел был удалён или отвязан от подкарты
  const portalStillValid = Boolean(
    isMine &&
      session &&
      doc.nodes[session.nodeId]?.attachments.linkedMapId === session.linkedMapId,
  );

  useEffect(() => {
    if (isMine && !portalStillValid) {
      closePortalDeck();
    }
  }, [isMine, portalStillValid]);

  // Подгружаем название целевой карты, число узлов и звезду только в момент открытия пульта
  useEffect(() => {
    if (!portalStillValid || !session) {
      setMeta(null);
      return;
    }
    let cancelled = false;
    void Promise.all([mapRepository.listSummaries(), mapRepository.listWorkspaces()])
      .then(([maps, workspaces]) => {
        if (cancelled) return;
        const summary = maps.find((m) => m.id === session.linkedMapId);
        if (!summary) {
          setMeta(null);
          return;
        }
        const wsId = summary.workspaceId ?? DEFAULT_WORKSPACE_ID;
        const ws = wsId !== currentWorkspaceId ? workspaces.find((w) => w.id === wsId) : undefined;
        setMeta({
          title: summary.title,
          nodeCount: summary.nodeCount,
          workspaceName: ws?.name,
          workspaceColor: ws?.color,
        });
      })
      .catch(() => {
        if (!cancelled) setMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, [portalStillValid, session, currentWorkspaceId]);

  // Слушатели клика вне пульта, Escape / Enter и прокрутки вешаются ТОЛЬКО когда пульт открыт
  useEffect(() => {
    if (!portalStillValid || !session) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (deckRef.current && target && deckRef.current.contains(target)) return;
      if (target?.closest('[data-submap-portal]')) return;
      closePortalDeck();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePortalDeck();
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        const nav = session.onNavigate;
        closePortalDeck();
        nav();
      }
    };
    const onWheel = () => {
      closePortalDeck();
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('wheel', onWheel);
    };
  }, [portalStillValid, session]);

  const pos = useMemo(() => {
    if (!session) return { left: 16, top: 16 };
    return computePortalDeckPosition(session.clientPoint, {
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 800,
    });
  }, [session]);

  if (!portalStillValid || !session || typeof document === 'undefined') {
    return null;
  }

  const displayTitle = meta?.title ?? session.linkedMapTitle ?? 'Вложенная карта';

  return createPortal(
    <div
      ref={deckRef}
      className="pd-deck"
      data-testid="portal-deck-popover"
      data-theme={isDark ? 'dark' : 'light'}
      role="dialog"
      aria-label={`Портал в карту ${displayTitle}`}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="pd-header">
        <div className="pd-title-wrap">
          <MindMapixBrandMark size={20} />
          <div className="pd-title-meta">
            <div className="pd-title" title={displayTitle}>
              {displayTitle}
            </div>
            <div className="pd-subtitle">
              {meta?.workspaceName ? (
                <>
                  <span
                    className="pd-star-dot"
                    style={{ background: meta.workspaceColor ?? '#38bdf8' }}
                  />
                  <span>{meta.workspaceName}</span>
                </>
              ) : (
                <span>Портал подкарты</span>
              )}
              {typeof meta?.nodeCount === 'number' && (
                <span>· {meta.nodeCount} узл.</span>
              )}
            </div>
          </div>
        </div>

        <div className="pd-header-tools">
          {session.onOpenInspectorTab && (
            <button
              type="button"
              className="pd-tool-btn"
              data-testid="portal-deck-settings"
              title="Настроить или отвязать портал в инспекторе"
              aria-label="Настроить портал"
              onClick={() => {
                const { nodeId, onOpenInspectorTab } = session;
                closePortalDeck();
                editor.selectNode(nodeId);
                onOpenInspectorTab?.('content');
              }}
            >
              <SlidersHorizontal size={13} />
            </button>
          )}
          <button
            type="button"
            className="pd-tool-btn"
            data-testid="portal-deck-close"
            title="Закрыть (Esc)"
            aria-label="Закрыть пульт портала"
            onClick={closePortalDeck}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="pd-actions">
        <button
          type="button"
          className="pd-btn pd-btn-primary"
          data-testid="portal-deck-navigate"
          onClick={() => {
            const nav = session.onNavigate;
            closePortalDeck();
            nav();
          }}
        >
          <span>Перейти</span>
          <ArrowUpRight size={14} />
        </button>

        <button
          type="button"
          className="pd-btn"
          data-testid="portal-deck-split"
          disabled={!session.onOpenInSplit}
          title={
            session.onOpenInSplit
              ? 'Разделить экран и открыть карту в правой панели (быстро: Alt + клик)'
              : 'Правая панель недоступна в этом режиме'
          }
          onClick={() => {
            const openSplit = session.onOpenInSplit;
            closePortalDeck();
            openSplit?.();
          }}
        >
          <Columns2 size={14} />
          <span>Справа</span>
        </button>
      </div>

      {session.onOpenInSplit && (
        <div className="pd-hint">Двойной клик — перейти · Alt+клик — сразу справа</div>
      )}
    </div>,
    document.body,
  );
};

export const portalDeckPlugin: MindMapixPlugin = {
  id: PORTAL_DECK_PLUGIN_ID,
  name: 'Пульт портала подкарт (Split & Jump)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Компактный пульт при клике по значку портала подкарты: выбор между переходом в карту и открытием её в правой split-панели рядом с текущей.',
  enabledByDefault: true,
  canvasOverlays: [
    {
      id: 'portal-deck-overlay',
      renderHudOverlay: (ctx) => <PortalDeckHud key={ctx.doc.id} {...ctx} />,
      onCanvasBackgroundClearSelection: () => {
        closePortalDeck();
      },
      onSubmapPortalClick: (ctx) => {
        // Быстрый шорткат: Alt + клик сразу открывает карту в правой панели
        if (ctx.modifiers.altKey && ctx.onOpenInSplit) {
          closePortalDeck();
          ctx.onOpenInSplit();
          return true;
        }
        // Повторный клик по тому же значку при уже открытом пульте — сразу переход в карту
        if (
          activeSession &&
          activeSession.editor === ctx.editor &&
          activeSession.nodeId === ctx.nodeId &&
          activeSession.linkedMapId === ctx.linkedMapId
        ) {
          closePortalDeck();
          ctx.onNavigate();
          return true;
        }
        openPortalDeck({
          editor: ctx.editor,
          docId: ctx.doc.id,
          nodeId: ctx.nodeId,
          linkedMapId: ctx.linkedMapId,
          linkedMapTitle: ctx.linkedMapTitle,
          clientPoint: ctx.clientPoint,
          onNavigate: ctx.onNavigate,
          onOpenInSplit: ctx.onOpenInSplit,
          onOpenInspectorTab: ctx.onOpenInspectorTab,
        });
        return true;
      },
    },
  ],
};
