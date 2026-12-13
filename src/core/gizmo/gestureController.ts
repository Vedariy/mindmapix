// SPDX-License-Identifier: MIT

import type React from 'react';
import type { Point } from '../model/types';
import type { EditorController } from '../store/editorStore';
import type { GizmoClickModifiers } from './types';

export interface GizmoDragMovePayload {
  clientX: number;
  clientY: number;
  worldPoint: Point;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

export interface StartGizmoPointerGestureOptions {
  event: React.PointerEvent<Element>;
  editor: EditorController;
  clientToWorld: (clientX: number, clientY: number) => Point;
  /** Метка атомарной транзакции истории Undo при переходе в режим перетаскивания */
  transactionLabel?: string;
  /** Порог сдвига курсора в экранных пикселях для отличия клика от перетаскивания (по умолчанию 4px) */
  activationThresholdPx?: number;
  /** Немедленный перехват на pointerdown (например, для Alt+Клик сброса); если вернул true — жест завершён */
  onImmediateModifierClick?: (modifiers: GizmoClickModifiers) => boolean | void;
  /** Короткий клик без перетаскивания (< activationThresholdPx) */
  onClick?: (modifiers: GizmoClickModifiers & { clientX: number; clientY: number }) => void;
  /** Вызывается один раз в момент превышения порога перетаскивания (после beginTransaction) */
  onDragStart?: (startPayload: GizmoDragMovePayload) => void;
  /** Вызывается на каждый pointermove, а также мгновенно при нажатии/отпускании Shift / Alt / Meta во время drag */
  onDragMove: (payload: GizmoDragMovePayload) => void;
  /** Вызывается после commitTransaction при отпускании кнопки мыши */
  onDragEnd?: (endPayload: GizmoDragMovePayload) => void;
  /** Вызывается после cancelTransaction при нажатии Escape или pointercancel */
  onDragCancel?: () => void;
}

/**
 * Унифицированный контроллер жестов `click-and-drag` для сфер контекстного пульта узла.
 * Единообразно обрабатывает порог активации drag, короткие клики с модификаторами,
 * живой пересчёт при зажатии `Shift` / `Alt` / `⌘`, отмену по `Escape` и запись всего жеста в 1 шаг `Undo`.
 */
export function startGizmoPointerGesture(options: StartGizmoPointerGestureOptions): void {
  const {
    event,
    editor,
    clientToWorld,
    transactionLabel,
    activationThresholdPx = 4,
    onImmediateModifierClick,
    onClick,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
  } = options;

  if (event.button !== 0) return;
  event.stopPropagation();
  event.preventDefault();

  const initialModifiers: GizmoClickModifiers = {
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
  };

  if (onImmediateModifierClick?.(initialModifiers)) {
    return;
  }

  const startClientX = event.clientX;
  const startClientY = event.clientY;
  let lastClientX = startClientX;
  let lastClientY = startClientY;
  let moved = false;
  let finished = false;

  const buildPayload = (
    clientX: number,
    clientY: number,
    mods: GizmoClickModifiers,
  ): GizmoDragMovePayload => ({
    clientX,
    clientY,
    worldPoint: clientToWorld(clientX, clientY),
    ...mods,
  });

  const cleanup = () => {
    window.removeEventListener('pointermove', handlePointerMove, true);
    window.removeEventListener('pointerup', handlePointerUp, true);
    window.removeEventListener('pointercancel', handlePointerCancel, true);
    window.removeEventListener('keydown', handleKeyChange, true);
    window.removeEventListener('keyup', handleKeyChange, true);
  };

  const handlePointerMove = (ev: PointerEvent) => {
    if (finished) return;
    lastClientX = ev.clientX;
    lastClientY = ev.clientY;

    const mods: GizmoClickModifiers = {
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      ctrlKey: ev.ctrlKey,
    };

    if (!moved) {
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (dist < activationThresholdPx) {
        return;
      }
      moved = true;
      if (transactionLabel) {
        editor.beginTransaction(transactionLabel);
      }
      onDragStart?.(buildPayload(startClientX, startClientY, mods));
    }

    onDragMove(buildPayload(ev.clientX, ev.clientY, mods));
  };

  const handleKeyChange = (ev: KeyboardEvent) => {
    if (finished || !moved) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finished = true;
      cleanup();
      if (transactionLabel) {
        editor.cancelTransaction();
      }
      onDragCancel?.();
      return;
    }

    if (
      ev.key === 'Shift' ||
      ev.key === 'Alt' ||
      ev.key === 'Meta' ||
      ev.key === 'Control'
    ) {
      onDragMove(
        buildPayload(lastClientX, lastClientY, {
          shiftKey: ev.shiftKey,
          altKey: ev.altKey,
          metaKey: ev.metaKey,
          ctrlKey: ev.ctrlKey,
        }),
      );
    }
  };

  const handlePointerUp = (ev: PointerEvent) => {
    if (finished) return;
    finished = true;
    cleanup();

    const mods: GizmoClickModifiers = {
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      ctrlKey: ev.ctrlKey,
    };

    if (moved) {
      if (transactionLabel) {
        editor.commitTransaction(transactionLabel);
      }
      onDragEnd?.(buildPayload(ev.clientX, ev.clientY, mods));
      return;
    }

    onClick?.({
      ...mods,
      clientX: ev.clientX,
      clientY: ev.clientY,
    });
  };

  const handlePointerCancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    if (moved) {
      if (transactionLabel) {
        editor.cancelTransaction();
      }
      onDragCancel?.();
    }
  };

  window.addEventListener('pointermove', handlePointerMove, true);
  window.addEventListener('pointerup', handlePointerUp, true);
  window.addEventListener('pointercancel', handlePointerCancel, true);
  window.addEventListener('keydown', handleKeyChange, true);
  window.addEventListener('keyup', handleKeyChange, true);
}
