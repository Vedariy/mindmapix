import { useStore } from '@tanstack/react-store';
import { requestWebResource } from '../../core/plugins/webResource';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  Check,
  Eye,
  Filter,
  RefreshCw,
  SlidersHorizontal,
  Waves,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type CanvasMultiFingerCallbacks,
  type CanvasMultiFingerController,
  attachCanvasMultiFingerGestures,
  computeWheelZoomFactor,
  zoomPanAroundLocalPoint,
} from '../../core/geometry/canvasGesturePhysics';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import { blurActiveExternalTextControl } from '../common/blurActiveTextControl';
import { shouldAllowBrowserPinchZoomOut } from '../../core/geometry/viewportZoomGuard';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { getSubtreeIds, getVisibleNodeIds } from '../../core/model/document';
import {
  computeParticipantSectorAngleRad,
  computePersonalGladeSeedPosition,
} from '../../core/model/horizon';
import {
  getNodeStreamOriginMeta,
  sedimentThoughtStreamDeterministic,
  shouldTreatAsContinuousStream,
} from '../../core/model/streamSedimentation';
import {
  CLEAN_V4_PALETTE,
  adaptBranchColorForDark,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  resolveCanvasBackground,
  tintForTheme,
} from '../../core/model/palettes';
import type {
  MapDocument,
  MindNode,
  PersonalGladeState,
  Point,
  StreamSedimentationDraft,
} from '../../core/model/types';
import {
  useAllowedSystemOneProviders,
  useRegisteredFastCaptureAddons,
  useResolvedCanvasAttentionMask,
} from '../../core/plugins/registry';
import type {
  CollabSessionPort,
  FastCaptureAddonContext,
  FastCaptureBubbleAnchorPoint,
  FastCaptureStageOverlayContext,
} from '../../core/plugins/types';
import { appSettingsStore, useResolvedUiDark } from '../../core/store/appSettingsStore';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { EditorController } from '../../core/store/editorStore';

export interface BubbleNodeLayout {
  id: string;
  node: MindNode;
  x: number;
  y: number;
  radius: number;
  depth: number;
  groupRootId: string;
  fontSize: number;
  lineH: number;
  lines: string[];
}

export interface GroupHalo {
  groupId: string;
  cx: number;
  cy: number;
  radius: number;
  color: string;
}

function tokenizeForBubbleWrap(text: string): string[] {
  const rawWords = text.trim().split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const word of rawWords) {
    // Разрешаем аккуратный перенос составных слов по дефису («Инженерно-архитектурный», «Механизм-дизайн»)
    if (word.length > 12 && word.includes('-') && !word.startsWith('-')) {
      const parts = word.split('-');
      parts.forEach((p, idx) => {
        if (!p) return;
        tokens.push(idx < parts.length - 1 ? `${p}-` : p);
      });
    } else {
      tokens.push(word);
    }
  }
  return tokens.length > 0 ? tokens : ['…'];
}

function fitBubbleMetrics(
  node: MindNode,
  depth: number,
): { radius: number; fontSize: number; lineH: number; lines: string[] } {
  const iconPrefix = node.attachments.icons?.length ? node.attachments.icons.join('') + ' ' : '';
  const summaryText = resolveContentDisplaySummary(
    getNodeContent(node),
    node.fallbackRepresentation,
  ).trim();
  const fullText = `${iconPrefix}${summaryText || '…'}`;
  const tokens = tokenizeForBubbleWrap(fullText);
  const longestTokenChars = tokens.reduce((m, t) => Math.max(m, t.length), 0);

  const bold = depth <= 1;
  const fontSize =
    node.kind === 'central' || depth === 0
      ? 15
      : depth === 1
        ? 13
        : longestTokenChars >= 15
          ? 11
          : 11.8;

  const fontFamily = node.style.fontFamily || 'Inter';
  const maxTokenW = tokens.reduce(
    (m, t) => Math.max(m, estimateTextWidth(t, fontSize, fontFamily, bold)),
    0,
  );
  const baseTargetW = depth === 0 ? 124 : depth === 1 ? 104 : 88;
  const targetLineWidth = Math.max(baseTargetW, Math.min(148, maxTokenW + 2));

  // Собираем строки с мягкой склейкой дефисных частей, если они помещаются на одну строку
  const allLines: string[] = [];
  let cur = '';
  for (const tok of tokens) {
    if (!cur) {
      cur = tok;
      continue;
    }
    const glue = cur.endsWith('-') ? '' : ' ';
    const candidate = `${cur}${glue}${tok}`;
    if (estimateTextWidth(candidate, fontSize, fontFamily, bold) <= targetLineWidth) {
      cur = candidate;
    } else {
      allLines.push(cur);
      cur = tok;
    }
  }
  if (cur) allLines.push(cur);

  const maxLines = 4;
  let lines = allLines.slice(0, maxLines);
  if (allLines.length > maxLines) {
    let last = lines[maxLines - 1]!;
    while (
      last.length > 4 &&
      estimateTextWidth(`${last}…`, fontSize, fontFamily, bold) > targetLineWidth + 8
    ) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[maxLines - 1] = `${last}…`;
  }

  const lineH = fontSize * 1.24;
  const padX = depth === 0 ? 15 : 11;
  const minR = node.kind === 'central' || depth === 0 ? 64 : depth === 1 ? 46 : 36;

  // Строгий расчёт радиуса по теореме Пифагора: все углы каждой строки гарантированно внутри круга
  let requiredR = Math.max(minR, (lines.length * lineH) / 2 + 13);
  lines.forEach((ln, idx) => {
    const w = estimateTextWidth(ln, fontSize, fontFamily, bold);
    const yCenter = (idx - (lines.length - 1) / 2) * lineH;
    const cornerX = w / 2 + padX;
    const cornerY = Math.abs(yCenter) + fontSize * 0.56;
    requiredR = Math.max(requiredR, Math.hypot(cornerX, cornerY));
  });

  return {
    radius: Math.ceil(requiredR),
    fontSize,
    lineH,
    lines,
  };
}

interface PackedCluster {
  headId: string;
  bubbles: BubbleNodeLayout[];
  cx: number;
  cy: number;
  encloseRadius: number;
}

function translateCluster(cluster: PackedCluster, dx: number, dy: number): void {
  cluster.cx += dx;
  cluster.cy += dy;
  for (const b of cluster.bubbles) {
    b.x += dx;
    b.y += dy;
  }
}

function recomputeClusterBounds(cluster: PackedCluster): void {
  if (cluster.bubbles.length === 0) return;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const b of cluster.bubbles) {
    minX = Math.min(minX, b.x - b.radius);
    minY = Math.min(minY, b.y - b.radius);
    maxX = Math.max(maxX, b.x + b.radius);
    maxY = Math.max(maxY, b.y + b.radius);
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  let maxR = 0;
  for (const b of cluster.bubbles) {
    maxR = Math.max(maxR, Math.hypot(b.x - cx, b.y - cy) + b.radius);
  }
  cluster.cx = cx;
  cluster.cy = cy;
  cluster.encloseRadius = maxR;
}

function packSubtreeCluster(
  doc: MapDocument,
  visibleSet: Set<string>,
  nodeId: string,
  depth: number,
  outwardAngle: number,
  groupRootId: string,
): PackedCluster {
  const node = doc.nodes[nodeId]!;
  const metrics = fitBubbleMetrics(node, depth);
  const selfBubble: BubbleNodeLayout = {
    id: nodeId,
    node,
    x: 0,
    y: 0,
    radius: metrics.radius,
    depth,
    groupRootId,
    fontSize: metrics.fontSize,
    lineH: metrics.lineH,
    lines: metrics.lines,
  };

  const kids = node.collapsed ? [] : node.childrenIds.filter((cid) => visibleSet.has(cid));
  if (kids.length === 0) {
    return {
      headId: nodeId,
      bubbles: [selfBubble],
      cx: 0,
      cy: 0,
      encloseRadius: selfBubble.radius,
    };
  }

  // Веер дочерних подкластеров наружу от родителя, чтобы нити не пересекали сам узел
  const fanSpan =
    kids.length === 1
      ? 0
      : kids.length <= 4
        ? Math.min(Math.PI * 1.15, 0.54 * kids.length)
        : Math.min(Math.PI * 1.5, 0.42 * kids.length);
  const startAngle = outwardAngle - fanSpan / 2;

  const childClusters: PackedCluster[] = kids.map((kidId, idx) => {
    const t = kids.length === 1 ? 0.5 : idx / (kids.length - 1);
    const childAngle = kids.length === 1 ? outwardAngle : startAngle + t * fanSpan;
    return packSubtreeCluster(doc, visibleSet, kidId, depth + 1, childAngle, groupRootId);
  });

  const totalChildSpan = childClusters.reduce((acc, c) => acc + c.encloseRadius * 2 + 18, 0);
  const arcOrbit = fanSpan > 0.2 ? totalChildSpan / (fanSpan + 0.35) : 0;

  childClusters.forEach((childCluster, idx) => {
    const t = kids.length === 1 ? 0.5 : idx / (kids.length - 1);
    const angle = kids.length === 1 ? outwardAngle : startAngle + t * fanSpan;
    const minClear = selfBubble.radius + childCluster.encloseRadius + 22;
    const dist = Math.max(minClear, arcOrbit * 0.78) + (kids.length >= 5 ? (idx % 2) * 22 : 0);
    const targetCx = Math.cos(angle) * dist;
    const targetCy = Math.sin(angle) * dist;
    translateCluster(childCluster, targetCx - childCluster.cx, targetCy - childCluster.cy);
  });

  // Жёстко разводим подкластеры детей друг от друга и от родительского пузыря
  for (let iter = 0; iter < 28; iter++) {
    let moved = false;
    for (let i = 0; i < childClusters.length; i++) {
      const ci = childClusters[i]!;
      const dRoot = Math.hypot(ci.cx, ci.cy);
      const minRootDist = selfBubble.radius + ci.encloseRadius + 16;
      if (dRoot < minRootDist) {
        moved = true;
        const push = minRootDist - Math.max(0.5, dRoot);
        const ux = dRoot > 0.5 ? ci.cx / dRoot : Math.cos(outwardAngle);
        const uy = dRoot > 0.5 ? ci.cy / dRoot : Math.sin(outwardAngle);
        translateCluster(ci, ux * push, uy * push);
      }

      for (let j = i + 1; j < childClusters.length; j++) {
        const cj = childClusters[j]!;
        const dx = cj.cx - ci.cx;
        const dy = cj.cy - ci.cy;
        const d = Math.hypot(dx, dy);
        const minDist = ci.encloseRadius + cj.encloseRadius + 16;
        if (d < minDist) {
          moved = true;
          const overlap = (minDist - Math.max(0.5, d)) * 0.52;
          const ux = d > 0.5 ? dx / d : Math.cos(i + j);
          const uy = d > 0.5 ? dy / d : Math.sin(i + j);
          translateCluster(ci, -ux * overlap, -uy * overlap);
          translateCluster(cj, ux * overlap, uy * overlap);
        }
      }
    }
    if (!moved) break;
  }

  const allBubbles: BubbleNodeLayout[] = [selfBubble];
  for (const cc of childClusters) {
    allBubbles.push(...cc.bubbles);
  }

  // Финальная мягкая релаксация внутри самого кластера
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < allBubbles.length; i++) {
      const a = allBubbles[i]!;
      for (let j = i + 1; j < allBubbles.length; j++) {
        const b = allBubbles[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minDist = a.radius + b.radius + 14;
        if (d < minDist) {
          moved = true;
          const overlap = minDist - Math.max(0.5, d);
          const ux = d > 0.5 ? dx / d : Math.cos(i + j);
          const uy = d > 0.5 ? dy / d : Math.sin(i + j);
          if (i === 0) {
            b.x += ux * overlap;
            b.y += uy * overlap;
          } else {
            a.x -= ux * overlap * 0.5;
            a.y -= uy * overlap * 0.5;
            b.x += ux * overlap * 0.5;
            b.y += uy * overlap * 0.5;
          }
        }
      }
    }
    if (!moved) break;
  }

  const packed: PackedCluster = {
    headId: nodeId,
    bubbles: allBubbles,
    cx: 0,
    cy: 0,
    encloseRadius: selfBubble.radius,
  };
  recomputeClusterBounds(packed);
  return packed;
}

export function computeBubbleWebLayout(
  doc: MapDocument,
  localPreviewVariantByNodeId?: Record<string, string>,
): {
  bubbles: BubbleNodeLayout[];
  byId: Map<string, BubbleNodeLayout>;
  halos: GroupHalo[];
} {
  const visibleSet = new Set(getVisibleNodeIds(doc, localPreviewVariantByNodeId));
  const bubbles: BubbleNodeLayout[] = [];
  const byId = new Map<string, BubbleNodeLayout>();
  const pinnedCustom = new Set<string>();

  interface RootTreeLayout {
    rootBubble: BubbleNodeLayout;
    groupClusters: PackedCluster[];
    allTreeBubbles: BubbleNodeLayout[];
    minX: number;
    maxX: number;
  }

  const rootTrees: RootTreeLayout[] = [];

  for (const rootId of doc.rootIds) {
    const root = doc.nodes[rootId];
    if (!root || !visibleSet.has(rootId)) continue;

    const rootMetrics = fitBubbleMetrics(root, 0);
    const rootBubble: BubbleNodeLayout = {
      id: rootId,
      node: root,
      x: 0,
      y: 0,
      radius: rootMetrics.radius,
      depth: 0,
      groupRootId: rootId,
      fontSize: rootMetrics.fontSize,
      lineH: rootMetrics.lineH,
      lines: rootMetrics.lines,
    };

    const visibleLvl1 = root.collapsed
      ? []
      : root.childrenIds.filter((cid) => visibleSet.has(cid));

    const groupClusters: PackedCluster[] = [];
    if (visibleLvl1.length > 0) {
      // Предварительные углы направлений вокруг корня (для 4 квадрантов — ровно по 4 углам)
      const baseStartAngle = visibleLvl1.length === 4 ? -Math.PI * 0.38 : -Math.PI / 2;
      const prelimClusters = visibleLvl1.map((cid, idx) => {
        const prelimAngle = baseStartAngle + (Math.PI * 2 * idx) / visibleLvl1.length;
        return packSubtreeCluster(doc, visibleSet, cid, 1, prelimAngle, cid);
      });

      // Перераспределяем угловые сектора пропорционально реальному радиусу каждого кластера
      const weights = prelimClusters.map((c) => c.encloseRadius + 30);
      const sumWeights = weights.reduce((a, b) => a + b, 0) || 1;
      const totalCircumference = prelimClusters.reduce(
        (acc, c) => acc + (c.encloseRadius + 18) * 2 + 34,
        0,
      );
      const ringOrbit = totalCircumference / (Math.PI * 2);

      let angleCursor = baseStartAngle;
      prelimClusters.forEach((cluster, idx) => {
        const slice = (Math.PI * 2 * weights[idx]!) / sumWeights;
        const midAngle =
          visibleLvl1.length === 4 && idx === 0
            ? baseStartAngle
            : angleCursor + slice / 2;
        if (!(visibleLvl1.length === 4 && idx === 0)) {
          angleCursor += slice;
        } else {
          angleCursor = baseStartAngle + slice / 2;
        }

        const haloPad = cluster.bubbles.length >= 2 ? 18 : 0;
        const minRootClear = rootBubble.radius + cluster.encloseRadius + haloPad + 36;
        const orbit = Math.max(minRootClear, ringOrbit);
        const targetCx = Math.cos(midAngle) * orbit;
        const targetCy = Math.sin(midAngle) * orbit;
        translateCluster(cluster, targetCx - cluster.cx, targetCy - cluster.cy);
        groupClusters.push(cluster);
      });

      // Строгое разведение ореолов групп (GroupHalo) друг от друга и от корня дерева
      for (let iter = 0; iter < 45; iter++) {
        let moved = false;
        for (let i = 0; i < groupClusters.length; i++) {
          const gi = groupClusters[i]!;
          const haloPadI = gi.bubbles.length >= 2 ? 18 : 4;
          const ri = gi.encloseRadius + haloPadI;

          const dRoot = Math.hypot(gi.cx, gi.cy);
          const minRootDist = rootBubble.radius + ri + 24;
          if (dRoot < minRootDist) {
            moved = true;
            const push = minRootDist - Math.max(0.5, dRoot);
            const ux = dRoot > 0.5 ? gi.cx / dRoot : 1;
            const uy = dRoot > 0.5 ? gi.cy / dRoot : 0;
            translateCluster(gi, ux * push, uy * push);
          }

          for (let j = i + 1; j < groupClusters.length; j++) {
            const gj = groupClusters[j]!;
            const haloPadJ = gj.bubbles.length >= 2 ? 18 : 4;
            const rj = gj.encloseRadius + haloPadJ;

            const dx = gj.cx - gi.cx;
            const dy = gj.cy - gi.cy;
            const d = Math.hypot(dx, dy);
            const minDist = ri + rj + 26;
            if (d < minDist) {
              moved = true;
              const overlap = (minDist - Math.max(0.5, d)) * 0.52;
              const ux = d > 0.5 ? dx / d : Math.cos(i + j);
              const uy = d > 0.5 ? dy / d : Math.sin(i + j);
              translateCluster(gi, -ux * overlap, -uy * overlap);
              translateCluster(gj, ux * overlap, uy * overlap);
            }
          }
        }
        if (!moved) break;
      }
    }

    const allTreeBubbles: BubbleNodeLayout[] = [rootBubble];
    let minX = -rootBubble.radius;
    let maxX = rootBubble.radius;
    for (const gc of groupClusters) {
      const haloPad = gc.bubbles.length >= 2 ? 18 : 0;
      minX = Math.min(minX, gc.cx - gc.encloseRadius - haloPad);
      maxX = Math.max(maxX, gc.cx + gc.encloseRadius + haloPad);
      allTreeBubbles.push(...gc.bubbles);
    }

    rootTrees.push({
      rootBubble,
      groupClusters,
      allTreeBubbles,
      minX,
      maxX,
    });
  }

  // Разводим несколько корневых деревьев (MultiMap) по горизонтали с гарантированным коридором 160 px
  if (rootTrees.length > 0) {
    const treeGap = 160;
    const shifts: number[] = [];
    let cursorRight = 0;
    rootTrees.forEach((tree, idx) => {
      if (idx === 0) {
        shifts.push(0);
        cursorRight = tree.maxX;
      } else {
        const shiftX = cursorRight + treeGap - tree.minX;
        shifts.push(shiftX);
        cursorRight = tree.maxX + shiftX;
      }
    });

    // Центрируем всю композицию мульти-карты вокруг x = 0
    const overallMinX = rootTrees[0]!.minX + shifts[0]!;
    const overallMaxX = rootTrees[rootTrees.length - 1]!.maxX + shifts[shifts.length - 1]!;
    const centerOffset = rootTrees.length > 1 ? -(overallMinX + overallMaxX) * 0.5 : 0;

    rootTrees.forEach((tree, idx) => {
      const dx = shifts[idx]! + centerOffset;
      if (Math.abs(dx) > 1e-3) {
        for (const b of tree.allTreeBubbles) {
          b.x += dx;
        }
        for (const gc of tree.groupClusters) {
          gc.cx += dx;
        }
      }
      for (const b of tree.allTreeBubbles) {
        bubbles.push(b);
        byId.set(b.id, b);
      }
    });
  }

  // Свободные семена в открытой почве холста (орбитальные Личные поляны и посевы с Горизонта)
  const rootIdSet = new Set(doc.rootIds);
  for (const node of Object.values(doc.nodes)) {
    if (node.parentId === null && !rootIdSet.has(node.id) && visibleSet.has(node.id)) {
      const metrics = fitBubbleMetrics(node, 1);
      const pos = node.geometry.capturePos ?? { x: node.geometry.x, y: node.geometry.y };
      const freeBubble: BubbleNodeLayout = {
        id: node.id,
        node,
        x: pos.x,
        y: pos.y,
        radius: metrics.radius,
        depth: 1,
        groupRootId: node.id,
        fontSize: metrics.fontSize,
        lineH: metrics.lineH,
        lines: metrics.lines,
      };
      bubbles.push(freeBubble);
      byId.set(node.id, freeBubble);
      pinnedCustom.add(node.id);
    }
  }

  // Применяем пользовательские ручные позиции (capturePos), если человек перетаскивал отдельные пузыри
  for (const b of bubbles) {
    if (b.node.geometry.capturePos) {
      b.x = b.node.geometry.capturePos.x;
      b.y = b.node.geometry.capturePos.y;
      pinnedCustom.add(b.id);
    }
  }

  if (pinnedCustom.size > 0) {
    for (let iter = 0; iter < 16; iter++) {
      let movedAny = false;
      for (let i = 0; i < bubbles.length; i++) {
        const a = bubbles[i]!;
        for (let j = i + 1; j < bubbles.length; j++) {
          const b = bubbles[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minGap = a.groupRootId === b.groupRootId ? 14 : 26;
          const minDist = a.radius + b.radius + minGap;

          if (dist < minDist) {
            movedAny = true;
            const overlap = minDist - Math.max(0.5, dist);
            const ux = dist > 0.5 ? dx / dist : Math.cos(i + j);
            const uy = dist > 0.5 ? dy / dist : Math.sin(i + j);

            const aFixed = a.depth === 0 || pinnedCustom.has(a.id);
            const bFixed = b.depth === 0 || pinnedCustom.has(b.id);

            if (aFixed && !bFixed) {
              b.x += ux * overlap;
              b.y += uy * overlap;
            } else if (!aFixed && bFixed) {
              a.x -= ux * overlap;
              a.y -= uy * overlap;
            } else if (!aFixed && !bFixed) {
              a.x -= ux * overlap * 0.5;
              a.y -= uy * overlap * 0.5;
              b.x += ux * overlap * 0.5;
              b.y += uy * overlap * 0.5;
            }
          }
        }
      }
      if (!movedAny) break;
    }
  }

  // Строим ореолы цветовых групп (Bubble Groups) по ограничивающей окружности каждого кластера 1-го уровня
  const groupsMap = new Map<string, BubbleNodeLayout[]>();
  for (const b of bubbles) {
    if (b.depth >= 1) {
      const arr = groupsMap.get(b.groupRootId) ?? [];
      arr.push(b);
      groupsMap.set(b.groupRootId, arr);
    }
  }

  const halos: GroupHalo[] = [];
  for (const [groupId, members] of groupsMap.entries()) {
    if (members.length < 2) continue;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const m of members) {
      minX = Math.min(minX, m.x - m.radius);
      minY = Math.min(minY, m.y - m.radius);
      maxX = Math.max(maxX, m.x + m.radius);
      maxY = Math.max(maxY, m.y + m.radius);
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    let maxR = 0;
    for (const m of members) {
      maxR = Math.max(maxR, Math.hypot(m.x - cx, m.y - cy) + m.radius + 18);
    }
    halos.push({
      groupId,
      cx,
      cy,
      radius: maxR,
      color: members[0]!.node.style.branchColor,
    });
  }

  return { bubbles, byId, halos };
}

interface FastCaptureViewProps {
  editor: EditorController;
  collabSession?: CollabSessionPort | null;
  spacePressed?: boolean;
}

export const FastCaptureView: React.FC<FastCaptureViewProps> = ({
  editor,
  collabSession,
  spacePressed = false,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const forceCapturePanMode = spacePressed;
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const fastCaptureAddons = useRegisteredFastCaptureAddons();

  const svgRef = useRef<SVGSVGElement | null>(null);
  const captureInputRef = useRef<HTMLInputElement | null>(null);

  const [captureTargetId, setCaptureTargetId] = useState<string>(
    selectedNodeId ?? doc.rootIds[0] ?? '',
  );
  const [lastCreatedId, setLastCreatedId] = useState<string | null>(null);
  const [recentPopId, setRecentPopId] = useState<string | null>(null);
  const [draftIdea, setDraftIdea] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  const toolsTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !toolsRef.current?.contains(event.target)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [toolsOpen]);

  const [focusFlowMode, setFocusFlowMode] = useState(false);
  const [coresAndTensionsOnly, setCoresAndTensionsOnly] = useState(false);
  const [sedimentDraft, setSedimentDraft] = useState<StreamSedimentationDraft | null>(null);
  const [sedimentBusy, setSedimentBusy] = useState(false);
  const sedimentAbortRef = useRef<AbortController | null>(null);
  const sedimentEditedManuallyRef = useRef(false);
  const allowedSystemOneProviders = useAllowedSystemOneProviders(doc);
  const attentionMask = useResolvedCanvasAttentionMask({
    doc,
    selectedNodeIds,
    viewMode: 'capture',
    captureTargetId,
  });

  useEffect(() => {
    return () => {
      sedimentAbortRef.current?.abort();
    };
  }, []);

  const [pan, setPan] = useState({ x: 0, y: -24 });
  const [zoom, setZoom] = useState(0.95);
  const [panning, setPanning] = useState(false);
  const panningRef = useRef<{ lastX: number; lastY: number } | null>(null);
  const [threeFingerPanning, setThreeFingerPanning] = useState(false);
  const panZoomRef = useRef({ pan, zoom });
  panZoomRef.current = { pan, zoom };
  const multiFingerControllerRef = useRef<CanvasMultiFingerController | null>(null);
  const multiFingerCallbacksRef = useRef<CanvasMultiFingerCallbacks>({
    onZoomAtLocalPoint: () => {},
    onPanBy: () => {},
  });
  const [draggingBubble, setDraggingBubble] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    worldPos: Point;
    moved: boolean;
    dropTargetId: string | null;
  } | null>(null);
  const [editingBubble, setEditingBubble] = useState<{ nodeId: string; text: string } | null>(
    null,
  );
  const bubbleEditCardRef = useRef<HTMLDivElement | null>(null);
  const editingBubbleRef = useRef<{ nodeId: string; text: string } | null>(null);
  const bubbleEditHandledRef = useRef(false);
  editingBubbleRef.current = editingBubble;

  useEffect(() => {
    if (editingBubble?.nodeId) {
      bubbleEditHandledRef.current = false;
    }
  }, [editingBubble?.nodeId]);

  const commitEditingBubble = useCallback(
    (refocusCaptureBar = false) => {
      if (bubbleEditHandledRef.current) return;
      const cur = editingBubbleRef.current;
      if (!cur) return;
      bubbleEditHandledRef.current = true;
      editingBubbleRef.current = null;
      editor.updateNodeText(cur.nodeId, cur.text);
      setEditingBubble(null);
      if (refocusCaptureBar) {
        captureInputRef.current?.focus();
      }
    },
    [editor],
  );

  useEffect(() => {
    if (!editingBubble) return;
    const onWindowPointerDownCapture = (ev: PointerEvent) => {
      if (ev.target instanceof Node && bubbleEditCardRef.current?.contains(ev.target)) {
        return;
      }
      commitEditingBubble(false);
    };
    window.addEventListener('pointerdown', onWindowPointerDownCapture, true);
    return () => window.removeEventListener('pointerdown', onWindowPointerDownCapture, true);
  }, [editingBubble, commitEditingBubble]);

  // Держим валидный узел-прицел быстрого потока
  useEffect(() => {
    if (!doc.nodes[captureTargetId] && doc.rootIds[0]) {
      setCaptureTargetId(doc.rootIds[0]);
    }
  }, [doc.nodes, doc.rootIds, captureTargetId]);

  useEffect(() => {
    captureInputRef.current?.focus();
  }, []);

  const uiIsDark = useResolvedUiDark();
  const effectiveBg = resolveCanvasBackground(
    doc.settings.backgroundColor,
    doc.settings.themeId,
    uiIsDark,
  );
  const isDark = isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(effectiveBg);
  const palette = doc.settings.palette.length > 0 ? doc.settings.palette : CLEAN_V4_PALETTE;

  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const layout = useMemo(
    () => computeBubbleWebLayout(doc, localPreviewVariantByNodeId),
    [doc, localPreviewVariantByNodeId],
  );
  const fittedMapIdRef = useRef<string | null>(null);

  const fitBubbleConstellation = () => {
    if (layout.bubbles.length === 0) return;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const b of layout.bubbles) {
      minX = Math.min(minX, b.x - b.radius);
      minY = Math.min(minY, b.y - b.radius);
      maxX = Math.max(maxX, b.x + b.radius);
      maxY = Math.max(maxY, b.y + b.radius);
    }
    for (const h of layout.halos) {
      minX = Math.min(minX, h.cx - h.radius);
      minY = Math.min(minY, h.cy - h.radius);
      maxX = Math.max(maxX, h.cx + h.radius);
      maxY = Math.max(maxY, h.cy + h.radius);
    }
    const spanW = Math.max(320, maxX - minX + 120);
    const spanH = Math.max(260, maxY - minY + 180);
    const viewW =
      svgRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const viewH =
      (svgRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800)) - 110;
    const targetZ = Math.max(0.26, Math.min(0.96, Math.min(viewW / spanW, viewH / spanH)));
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    setZoom(targetZ);
    setPan({ x: -midX * targetZ, y: -midY * targetZ - 26 });
  };

  useEffect(() => {
    if (fittedMapIdRef.current !== doc.id && layout.bubbles.length > 0) {
      fittedMapIdRef.current = doc.id;
      fitBubbleConstellation();
    }
  }, [doc.id, layout]);

  const clientToWorld = (clientX: number, clientY: number): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    const cx = (rect?.width ?? window.innerWidth) / 2 + pan.x;
    const cy = (rect?.height ?? window.innerHeight) / 2 + pan.y;
    const lx = clientX - (rect?.left ?? 0);
    const ly = clientY - (rect?.top ?? 0);
    return {
      x: (lx - cx) / zoom,
      y: (ly - cy) / zoom,
    };
  };

  const applyZoomFactorAtLocalPoint = useCallback((factor: number, localX: number, localY: number) => {
    if (factor === 1) return;
    const el = svgRef.current;
    const originX =
      (el?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280)) / 2;
    const originY =
      (el?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800)) / 2;
    const cur = panZoomRef.current;
    const nextZoom = Math.max(0.15, Math.min(2.6, cur.zoom * factor));
    if (nextZoom === cur.zoom) return;
    const nextPan = zoomPanAroundLocalPoint({
      pan: cur.pan,
      zoom: cur.zoom,
      nextZoom,
      localX,
      localY,
      originX,
      originY,
    });
    panZoomRef.current = { pan: nextPan, zoom: nextZoom };
    setZoom(nextZoom);
    setPan(nextPan);
  }, []);

  // Колёсико мыши и жест двумя пальцами на трекпаде масштабируют облако пузырей относительно курсора
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (shouldAllowBrowserPinchZoomOut(e)) {
        return;
      }
      e.preventDefault();
      const factor = computeWheelZoomFactor(e, appSettingsStore.state.zoomSensitivity);
      if (factor !== 1) {
        const rect = el.getBoundingClientRect();
        applyZoomFactorAtLocalPoint(factor, e.clientX - rect.left, e.clientY - rect.top);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyZoomFactorAtLocalPoint]);

  multiFingerCallbacksRef.current = {
    onGestureInterrupt: () => {
      panningRef.current = null;
      setPanning(false);
      setDraggingBubble(null);
    },
    onZoomAtLocalPoint: (factor, localX, localY) => {
      applyZoomFactorAtLocalPoint(factor, localX, localY);
    },
    onPanBy: (dx, dy) => {
      setPan((p) => {
        const next = { x: p.x + dx, y: p.y + dy };
        panZoomRef.current = { ...panZoomRef.current, pan: next };
        return next;
      });
    },
    onThreeFingerPanStateChange: (active) => {
      setThreeFingerPanning(active);
    },
  };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ctrl = attachCanvasMultiFingerGestures(el, multiFingerCallbacksRef);
    multiFingerControllerRef.current = ctrl;
    return () => {
      ctrl.detach();
      if (multiFingerControllerRef.current === ctrl) {
        multiFingerControllerRef.current = null;
      }
    };
  }, []);

  // Глобальное панорамирование холста (зажатое колёсико или Пробел + ЛКМ)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const cur = panningRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.lastX;
      const dy = e.clientY - cur.lastY;
      cur.lastX = e.clientX;
      cur.lastY = e.clientY;
      if (dx !== 0 || dy !== 0) {
        setPan((p) => {
          const next = { x: p.x + dx, y: p.y + dy };
          panZoomRef.current = { ...panZoomRef.current, pan: next };
          return next;
        });
      }
    };
    const onUp = () => {
      if (panningRef.current) {
        panningRef.current = null;
        setPanning(false);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  // Перетаскивание пузыря + определение drop-цели для перепривязки в другую группу
  useEffect(() => {
    if (!draggingBubble) return;
    const forbiddenSubtree = new Set(getSubtreeIds(doc, draggingBubble.nodeId, true));

    const onMove = (e: PointerEvent) => {
      const distScreen = Math.hypot(
        e.clientX - draggingBubble.startClientX,
        e.clientY - draggingBubble.startClientY,
      );
      if (!draggingBubble.moved && distScreen < 5) return;

      const world = clientToWorld(e.clientX, e.clientY);

      let candidateTarget: string | null = null;
      const draggedNode = doc.nodes[draggingBubble.nodeId];
      if (draggedNode && draggedNode.kind !== 'central') {
        for (const b of layout.bubbles) {
          if (forbiddenSubtree.has(b.id) || b.id === draggedNode.parentId) continue;
          const d = Math.hypot(world.x - b.x, world.y - b.y);
          if (d <= b.radius + 14) {
            candidateTarget = b.id;
            break;
          }
        }
      }

      setDraggingBubble({
        ...draggingBubble,
        worldPos: world,
        moved: true,
        dropTargetId: candidateTarget,
      });
    };

    const onUp = () => {
      if (draggingBubble.moved) {
        if (draggingBubble.dropTargetId) {
          editor.reparentNode(draggingBubble.nodeId, draggingBubble.dropTargetId);
          setCaptureTargetId(draggingBubble.dropTargetId);
        } else {
          editor.setNodeCapturePosition(draggingBubble.nodeId, draggingBubble.worldPos);
        }
      }
      setDraggingBubble(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingBubble, doc, editor, layout.bubbles]);

  // Множество активных узлов для режима «Фокус потока» (снижение визуального шума)
  const focusedSet = useMemo(() => {
    if (!focusFlowMode || !captureTargetId || !doc.nodes[captureTargetId]) return null;
    const active = new Set<string>([captureTargetId]);
    for (const cid of doc.nodes[captureTargetId]!.childrenIds) {
      active.add(cid);
    }
    let cur = doc.nodes[captureTargetId]!.parentId
      ? doc.nodes[doc.nodes[captureTargetId]!.parentId!]
      : undefined;
    while (cur) {
      active.add(cur.id);
      cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
    }
    return active;
  }, [focusFlowMode, captureTargetId, doc.nodes]);

  const streamConnectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const rel of doc.relationships ?? []) {
      ids.add(rel.sourceNodeId);
      ids.add(rel.targetNodeId);
    }
    return ids;
  }, [doc.relationships]);

  const cancelSedimentation = useCallback(() => {
    sedimentAbortRef.current?.abort();
    sedimentAbortRef.current = null;
    setSedimentBusy(false);
    setSedimentDraft(null);
    sedimentEditedManuallyRef.current = false;
  }, []);

  const openStreamSedimentation = useCallback(
    (rawText: string) => {
      const cleaned = rawText.trim();
      const targetId = doc.nodes[captureTargetId] ? captureTargetId : (doc.rootIds[0] ?? '');
      if (!cleaned || !targetId) return;

      sedimentAbortRef.current?.abort();
      sedimentEditedManuallyRef.current = false;

      // 1. Мгновенный 0 мс детерминированный разбор — интерфейс никогда не ждёт сеть
      const baseline = sedimentThoughtStreamDeterministic(cleaned, doc, {
        targetParentId: targetId,
      });
      if (baseline.seeds.length === 0) return;
      setSedimentDraft(baseline);

      // 2. Если доступен перцептивный контур System 1 (SystemOneContribution), обогащаем разбор
      const provider = allowedSystemOneProviders.find(
        (p) => typeof p.sedimentThoughtStream === 'function',
      );
      if (!provider?.sedimentThoughtStream) {
        setSedimentBusy(false);
        return;
      }

      const ac = new AbortController();
      sedimentAbortRef.current = ac;
      setSedimentBusy(true);

      void provider
        .sedimentThoughtStream({
          doc,
          rawStream: cleaned,
          targetParentId: targetId,
          language: 'auto',
          signal: ac.signal,
        })
        .then((refined) => {
          if (ac.signal.aborted || sedimentEditedManuallyRef.current) return;
          if (refined.seeds.length > 0) {
            setSedimentDraft(refined);
          }
        })
        .catch(() => {
          // Фолбэк уже показан на экране (baseline)
        })
        .finally(() => {
          if (sedimentAbortRef.current === ac) {
            sedimentAbortRef.current = null;
            setSedimentBusy(false);
          }
        });
    },
    [allowedSystemOneProviders, captureTargetId, doc],
  );

  const commitSedimentDraft = useCallback(() => {
    if (!sedimentDraft || sedimentDraft.seeds.length === 0) return;
    const targetId = doc.nodes[captureTargetId] ? captureTargetId : (doc.rootIds[0] ?? '');
    if (!targetId) return;

    const collabSnap = collabSession?.getSnapshot();
    const localIdentity = collabSnap?.localParticipant;
    const localGlade = localIdentity
      ? collabSnap?.fieldState?.glades[localIdentity.participantId]
      : undefined;
    const isRootTarget = targetId === doc.rootIds[0];
    const useGlade =
      Boolean(localIdentity && collabSession?.upsertPersonalGlade && isRootTarget) &&
      (collabSnap?.fieldState?.phase === 'divergence' || Boolean(localGlade));

    let activeGlade: PersonalGladeState | null = null;
    if (useGlade && localIdentity) {
      const existingGladesCount = Object.keys(collabSnap?.fieldState?.glades ?? {}).length;
      const sectorAngleRad =
        localGlade?.sectorAngleRad ??
        computeParticipantSectorAngleRad(localIdentity.participantId, existingGladesCount);
      const validMembers = (localGlade?.memberNodeIds ?? []).filter((id) => Boolean(doc.nodes[id]));
      activeGlade = {
        participantId: localIdentity.participantId,
        participantName: localIdentity.name,
        color: localIdentity.color,
        sectorAngleRad,
        veiled: localGlade?.veiled ?? collabSnap?.fieldState?.phase === 'divergence',
        memberNodeIds: validMembers,
        updatedAt: new Date().toISOString(),
      };
    }

    const outcome = editor.graftStreamSediment({
      draft: sedimentDraft,
      targetParentId: targetId,
      activeGlade,
    });

    if (activeGlade && outcome.gladeMemberIds.length > 0) {
      collabSession?.upsertPersonalGlade?.({
        participantId: activeGlade.participantId,
        participantName: activeGlade.participantName,
        color: activeGlade.color,
        sectorAngleRad: activeGlade.sectorAngleRad,
        veiled: activeGlade.veiled,
        memberNodeIds: Array.from(new Set([...activeGlade.memberNodeIds, ...outcome.gladeMemberIds])),
      });
    }

    const lastPopped =
      outcome.createdCoreNodeIds[outcome.createdCoreNodeIds.length - 1] ??
      outcome.reinforcedNodeIds[outcome.reinforcedNodeIds.length - 1] ??
      outcome.createdAmbientNodeIds[outcome.createdAmbientNodeIds.length - 1] ??
      null;
    if (lastPopped) {
      setLastCreatedId(lastPopped);
      setRecentPopId(lastPopped);
    }

    cancelSedimentation();
    setDraftIdea('');
    captureInputRef.current?.focus();
  }, [cancelSedimentation, captureTargetId, collabSession, doc, editor, sedimentDraft]);

  const submitCapturedIdea = (diveIntoCreated = false) => {
    const cleaned = draftIdea.trim();
    const targetId = doc.nodes[captureTargetId] ? captureTargetId : (doc.rootIds[0] ?? '');
    if (!cleaned || !targetId) return;

    // Бесшовная седиментация: если введена связная лента с операторами сдвига или длинный поток —
    // вместо одного огромного пузыря открываем Эфирный осадок (`Edit-before-Graft`)
    if (!diveIntoCreated && shouldTreatAsContinuousStream(cleaned)) {
      openStreamSedimentation(cleaned);
      return;
    }

    // В фазе Тихого расхождения (или при активной Личной поляне на корне карты) раскладываем посев в орбитальный сектор участника без столкновения в центре
    const collabSnap = collabSession?.getSnapshot();
    const localIdentity = collabSnap?.localParticipant;
    const localGlade = localIdentity
      ? collabSnap?.fieldState?.glades[localIdentity.participantId]
      : undefined;
    const isRootTarget = targetId === doc.rootIds[0];
    const shouldSeedIntoPersonalGlade =
      Boolean(localIdentity && collabSession?.upsertPersonalGlade && isRootTarget) &&
      (collabSnap?.fieldState?.phase === 'divergence' || Boolean(localGlade));

    if (shouldSeedIntoPersonalGlade && localIdentity) {
      const existingGladesCount = Object.keys(collabSnap?.fieldState?.glades ?? {}).length;
      const sectorAngleRad =
        localGlade?.sectorAngleRad ??
        computeParticipantSectorAngleRad(localIdentity.participantId, existingGladesCount);
      const validMembers = (localGlade?.memberNodeIds ?? []).filter((id) =>
        Boolean(doc.nodes[id]),
      );
      const seedPos = computePersonalGladeSeedPosition(doc, sectorAngleRad, validMembers.length);

      const newSeedId = editor.addFreeNode({
        position: seedPos,
        text: cleaned,
        presentation: 'sticky-note',
        colorTone: 'mint',
        startEdit: false,
      });
      editor.setNodeCapturePosition(newSeedId, seedPos);
      collabSession?.upsertPersonalGlade?.({
        participantId: localIdentity.participantId,
        participantName: localIdentity.name,
        color: localIdentity.color,
        sectorAngleRad,
        veiled: localGlade?.veiled ?? collabSnap?.fieldState?.phase === 'divergence',
        memberNodeIds: [...validMembers, newSeedId],
      });

      setDraftIdea('');
      setLastCreatedId(newSeedId);
      setRecentPopId(newSeedId);
      captureInputRef.current?.focus();
      return;
    }

    const newId = editor.addChildNode(targetId, 'organic', {
      text: cleaned,
      startEdit: false,
    });
    setDraftIdea('');
    if (newId) {
      setLastCreatedId(newId);
      setRecentPopId(newId);
      if (diveIntoCreated) {
        setCaptureTargetId(newId);
      } else {
        editor.selectNode(targetId);
      }
    }
    captureInputRef.current?.focus();
  };

  const targetNode = doc.nodes[captureTargetId];
  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;
  const selectedBubble = selectedNodeId ? layout.byId.get(selectedNodeId) : undefined;

  const getEffectivePos = (b: BubbleNodeLayout): Point => {
    if (draggingBubble?.moved && draggingBubble.nodeId === b.id) {
      return draggingBubble.worldPos;
    }
    return { x: b.x, y: b.y };
  };

  const focusInputCallback = useCallback(() => {
    captureInputRef.current?.focus();
  }, []);

  const addonCtx: FastCaptureAddonContext = useMemo(
    () => ({
      doc,
      editor,
      isDark,
      captureTargetId,
      setCaptureTargetId,
      focusInput: focusInputCallback,
    }),
    [doc, editor, isDark, captureTargetId, focusInputCallback],
  );

  const stageOverlayCtx: FastCaptureStageOverlayContext = useMemo(() => {
    const stageBubbles: FastCaptureBubbleAnchorPoint[] = layout.bubbles.map((b) => {
      const pos =
        draggingBubble?.moved && draggingBubble.nodeId === b.id
          ? draggingBubble.worldPos
          : { x: b.x, y: b.y };
      return {
        id: b.id,
        x: pos.x,
        y: pos.y,
        radius: b.radius,
        depth: b.depth,
        groupRootId: b.groupRootId,
      };
    });
    const bubblesById = new Map<string, FastCaptureBubbleAnchorPoint>(
      stageBubbles.map((item) => [item.id, item]),
    );
    return {
      ...addonCtx,
      bubbles: stageBubbles,
      bubblesById,
    };
  }, [addonCtx, layout.bubbles, draggingBubble]);

  const stageCenterX =
    (svgRef.current?.clientWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280)) /
      2 +
    pan.x;
  const stageCenterY =
    (svgRef.current?.clientHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 800)) /
      2 +
    pan.y;

  return (
    <div className="fast-capture-wrapper">
      <svg
        ref={svgRef}
        className={`canvas-stage fast-capture-stage ${
          panning || threeFingerPanning ? 'panning' : forceCapturePanMode ? 'pan-ready' : ''
        }`}
        style={{ backgroundColor: effectiveBg }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
          }
        }}
        onPointerDownCapture={(e) => {
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            return;
          }
          if (e.button === 1 || (e.button === 0 && forceCapturePanMode)) {
            e.preventDefault();
            e.stopPropagation();
            blurActiveExternalTextControl(e.target);
            panningRef.current = { lastX: e.clientX, lastY: e.clientY };
            setPanning(true);
          }
        }}
        onPointerDown={(e) => {
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            return;
          }
          blurActiveExternalTextControl(e.target);
          if (e.button === 0 && e.target === svgRef.current) {
            panningRef.current = { lastX: e.clientX, lastY: e.clientY };
            setPanning(true);
          }
        }}
      >
        <g transform={`translate(${stageCenterX}, ${stageCenterY}) scale(${zoom})`}>
          {/* 1. Ореолы цветовых групп (Bubble Groups) */}
          {layout.halos.map((halo) => {
            const dimmed = focusedSet && !focusedSet.has(halo.groupId);
            const maskFactor = attentionMask ? attentionMask.getNodeOpacity(halo.groupId) : 1;
            return (
              <circle
                key={`halo-${halo.groupId}`}
                className="bubble-group-halo"
                cx={halo.cx}
                cy={halo.cy}
                r={halo.radius}
                fill={halo.color}
                fillOpacity={(dimmed ? 0.04 : isDark ? 0.12 : 0.14) * maskFactor}
                stroke={halo.color}
                strokeOpacity={(dimmed ? 0.08 : 0.32) * maskFactor}
                strokeWidth={1.6}
                strokeDasharray="6 6"
                pointerEvents="none"
              />
            );
          })}

          {/* 1b. Опциональный SVG-слой плагинов (например, ореолы и дуги Эфирных созвездий без авто-перемещения пузырей) */}
          {fastCaptureAddons.map((addon) =>
            addon.renderStageSvgOverlay ? (
              <React.Fragment key={`stage-svg-${addon.id}`}>
                {addon.renderStageSvgOverlay(stageOverlayCtx)}
              </React.Fragment>
            ) : null,
          )}

          {/* 2. Упругие нити паутины между пузырями */}
          {layout.bubbles.map((b) => {
            if (!b.node.parentId) return null;
            const parentBubble = layout.byId.get(b.node.parentId);
            if (!parentBubble) return null;
            const p0 = getEffectivePos(parentBubble);
            const p1 = getEffectivePos(b);
            const dimmed = focusedSet && (!focusedSet.has(b.id) || !focusedSet.has(parentBubble.id));
            const maskFactor = attentionMask ? attentionMask.getBranchOpacity(b.id) : 1;

            return (
              <line
                key={`thread-${b.id}`}
                x1={p0.x}
                y1={p0.y}
                x2={p1.x}
                y2={p1.y}
                stroke={b.node.style.branchColor}
                strokeWidth={b.depth === 1 ? 3 : 2}
                strokeOpacity={(dimmed ? 0.14 : 0.55) * maskFactor}
                pointerEvents="none"
              />
            );
          })}

          {/* 2b. Полевые связки потока (⚡ но, питает →, ⇒ вывод) и перекрёстные дуги между пузырями */}
          {(doc.relationships ?? []).map((rel) => {
            const srcBubble = layout.byId.get(rel.sourceNodeId);
            const dstBubble = layout.byId.get(rel.targetNodeId);
            if (!srcBubble || !dstBubble) return null;
            const p0 = getEffectivePos(srcBubble);
            const p1 = getEffectivePos(dstBubble);
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const dist = Math.max(1, Math.hypot(dx, dy));
            const nx = -dy / dist;
            const ny = dx / dist;
            const bend = Math.min(54, dist * 0.2);
            const mx = (p0.x + p1.x) * 0.5 + nx * bend;
            const my = (p0.y + p1.y) * 0.5 + ny * bend;
            const relColor = rel.color || '#d97706';
            const maskFactor = attentionMask ? attentionMask.getRelationshipOpacity(rel) : 1;
            const label = rel.label?.trim();

            return (
              <g
                key={`capture-rel-${rel.id}`}
                data-testid={`capture-shift-link-${rel.id}`}
                pointerEvents="none"
                opacity={maskFactor}
              >
                <path
                  d={`M ${p0.x} ${p0.y} Q ${mx} ${my} ${p1.x} ${p1.y}`}
                  fill="none"
                  stroke={relColor}
                  strokeWidth={rel.style?.strokeWidth ?? 2.2}
                  strokeDasharray={rel.style?.lineStyle === 'dashed' ? '6 4' : undefined}
                  strokeOpacity={0.82}
                />
                {label && (
                  <g transform={`translate(${(p0.x + 2 * mx + p1.x) * 0.25}, ${(p0.y + 2 * my + p1.y) * 0.25})`}>
                    <rect
                      x={-Math.max(26, label.length * 4 + 10)}
                      y={-10}
                      width={Math.max(52, label.length * 8 + 20)}
                      height={20}
                      rx={10}
                      fill={isDark ? '#141b29' : '#ffffff'}
                      stroke={relColor}
                      strokeWidth={1.3}
                    />
                    <text
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill={relColor}
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* 3. Сами пузыри идей (Idea Bubbles) */}
          {layout.bubbles.map((b) => {
            const pos = getEffectivePos(b);
            const isSelected = selectedSet.has(b.id);
            const isTarget = captureTargetId === b.id;
            const isDropTarget = draggingBubble?.dropTargetId === b.id;
            const isPopped = recentPopId === b.id;
            const streamMeta = getNodeStreamOriginMeta(b.node);
            const mass = streamMeta?.mass ?? 1;
            const isAmbientSeed = streamMeta?.tier === 'ambient';
            const isCoreOrTension =
              b.depth === 0 ||
              mass >= 2 ||
              streamConnectedNodeIds.has(b.id) ||
              Boolean(b.node.attachments.icons?.includes('❓'));
            const dimmedByCoresFilter = coresAndTensionsOnly && !isCoreOrTension;
            const dimmed = (focusedSet && !focusedSet.has(b.id)) || dimmedByCoresFilter;
            const baseAmbientFactor = isAmbientSeed && !isSelected && !isTarget ? 0.78 : 1;
            const bubbleOpacity =
              (dimmed ? 0.18 : baseAmbientFactor) *
              (attentionMask ? attentionMask.getNodeOpacity(b.id) : 1);
            const effectiveRadius = b.radius + (mass >= 2 ? Math.min(8, (mass - 1) * 3.5) : 0);

            const strokeColor = adaptBranchColorForDark(b.node.style.branchColor, isDark);
            const fill =
              b.depth === 0
                ? isDark
                  ? '#1a2334'
                  : '#ffffff'
                : b.depth === 1
                  ? tintForTheme(strokeColor, isDark)
                  : isDark
                    ? '#141b29'
                    : lightenHex(strokeColor, 0.91);

            const { fontSize, lines, lineH } = b;
            const startY = pos.y - ((lines.length - 1) * lineH) / 2;

            return (
              <g
                key={b.id}
                className={`capture-bubble-node ${isPopped ? 'bubble-pop-in' : ''}`}
                opacity={bubbleOpacity}
                style={{ cursor: b.node.locked ? 'default' : 'grab' }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const isMod = e.metaKey || e.ctrlKey;
                  if (e.shiftKey) {
                    e.preventDefault();
                    editor.selectSiblingRange(b.id, { orderMode: 'tree', additive: isMod });
                    setCaptureTargetId(b.id);
                    return;
                  }
                  if (isMod) {
                    e.preventDefault();
                    editor.toggleNodeSelection(b.id);
                    setCaptureTargetId(b.id);
                    return;
                  }
                  editor.selectNode(b.id);
                  setCaptureTargetId(b.id);
                  if (b.node.locked) return;
                  setDraggingBubble({
                    nodeId: b.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    worldPos: pos,
                    moved: false,
                    dropTargetId: null,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (b.node.content?.type === 'link') {
                    requestWebResource(editor, b.id);
                    return;
                  }
                  if (b.node.locked) return;
                  setEditingBubble({ nodeId: b.id, text: b.node.text });
                }}
              >
                {/* Ореол активного прицела потока ввода */}
                {isTarget && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={b.radius + 7}
                    fill="none"
                    stroke={b.node.style.branchColor}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    opacity={0.85}
                  />
                )}

                {/* Кольцо захвата при перетаскивании другого пузыря внутрь этой группы */}
                {isDropTarget && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={b.radius + 12}
                    fill={b.node.style.branchColor}
                    fillOpacity={0.22}
                    stroke="#10b981"
                    strokeWidth={3.5}
                  />
                )}

                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={effectiveRadius}
                  fill={fill}
                  stroke={isSelected ? '#38bdf8' : strokeColor}
                  strokeWidth={
                    b.depth === 0 ? 5.5 : isSelected ? 3.8 : mass >= 2 ? 3.8 : 2.8
                  }
                  strokeDasharray={isAmbientSeed ? '5 4' : undefined}
                />

                {mass >= 2 && (
                  <g
                    data-testid={`bubble-mass-badge-${b.id}`}
                    transform={`translate(${pos.x + effectiveRadius * 0.72}, ${pos.y - effectiveRadius * 0.72})`}
                    pointerEvents="none"
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={12}
                      fill={strokeColor}
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={2}
                    />
                    <text
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={800}
                      fill="#ffffff"
                    >
                      ×{mass}
                    </text>
                  </g>
                )}

                {b.depth === 0 && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={b.radius - 6}
                    fill="none"
                    stroke={strokeColor}
                    strokeOpacity={0.35}
                    strokeWidth={1.8}
                  />
                )}

                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={fontSize}
                  fontWeight={b.depth <= 1 ? 650 : 500}
                  fill={isDark ? '#e6edf7' : '#0f172a'}
                  pointerEvents="none"
                >
                  {lines.map((ln, idx) => (
                    <tspan key={idx} x={pos.x} y={startY + idx * lineH}>
                      {ln}
                    </tspan>
                  ))}
                </text>

                <title>
                  {format(
                    '{text} (клик — выбрать целью потока, двойной клик — изменить, перетащить на другой пузырь — сменить группу)',
                    { text: b.node.text },
                  )}
                </title>
              </g>
            );
          })}

          {/* 4. Плавающие быстрые кнопки над выбранным пузырём */}
          {selectedNode && selectedBubble && !draggingBubble?.moved && !editingBubble && (
            <g
              transform={`translate(${selectedBubble.x}, ${
                selectedBubble.y - selectedBubble.radius - 22
              })`}
            >
              {/* Переименовать */}
              <g
                transform="translate(-34, 0)"
                style={{ cursor: 'pointer' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingBubble({ nodeId: selectedNode.id, text: selectedNode.text });
                }}
              >
                <circle
                  cx={0}
                  cy={0}
                  r={12}
                  fill={isDark ? '#1e2738' : '#ffffff'}
                  stroke={isDark ? '#334155' : '#cbd5e1'}
                  strokeWidth={1.5}
                />
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fontSize={11}
                  fill={isDark ? '#e6edf7' : '#0f172a'}
                >
                  ✎
                </text>
                <title>{t('Редактировать текст пузыря')}</title>
              </g>

              {/* Отметить звездой */}
              <g
                transform="translate(0, 0)"
                style={{ cursor: 'pointer' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  editor.toggleNodeIcon(selectedNode.id, '⭐');
                }}
              >
                <circle
                  cx={0}
                  cy={0}
                  r={12}
                  fill={isDark ? '#1e2738' : '#ffffff'}
                  stroke={isDark ? '#334155' : '#cbd5e1'}
                  strokeWidth={1.5}
                />
                <text x={0} y={4} textAnchor="middle" fontSize={11}>
                  ⭐
                </text>
                <title>{t('Пометить ключевую идею (⭐)')}</title>
              </g>

              {/* Удалить пузырь */}
              {(selectedNode.kind !== 'central' || doc.rootIds.length > 1) && (
                <g
                  transform="translate(34, 0)"
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    const fallbackTarget = selectedNode.parentId ?? doc.rootIds[0] ?? '';
                    editor.deleteNode(selectedNode.id);
                    setCaptureTargetId(fallbackTarget);
                    captureInputRef.current?.focus();
                  }}
                >
                  <circle
                    cx={0}
                    cy={0}
                    r={12}
                    fill={isDark ? '#3a1b22' : '#fef2f2'}
                    stroke={isDark ? '#b91c1c' : '#fca5a5'}
                    strokeWidth={1.5}
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    fontSize={12}
                    fill={isDark ? '#f87171' : '#dc2626'}
                    fontWeight={700}
                  >
                    ×
                  </text>
                  <title>{t('Удалить пузырь')}</title>
                </g>
              )}
            </g>
          )}
        </g>
      </svg>

      {/* Подсказка при перетаскивании пузыря поверх другой группы */}
      {draggingBubble?.dropTargetId && doc.nodes[draggingBubble.dropTargetId] && (
        <div className="connecting-banner" style={{ bottom: 108, background: '#059669' }}>
          <span>
            {format('Отпустите, чтобы перенести в группу «{text}»', {
              text: doc.nodes[draggingBubble.dropTargetId]!.text,
            })}
          </span>
        </div>
      )}

      {/* Инлайн-редактирование текста существующего пузыря */}
      {editingBubble && (
        <div
          className="inline-editor-overlay"
          style={{ left: '50%', top: '46%' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            ref={bubbleEditCardRef}
            className="floating-panel"
            style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 260 }}
            onBlur={(e) => {
              if (e.relatedTarget instanceof Node && bubbleEditCardRef.current?.contains(e.relatedTarget)) {
                return;
              }
              commitEditingBubble(false);
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--text-secondary)' }}>
              {t('Редактирование пузыря')}
            </div>
            <input
              type="text"
              className="input-control"
              autoFocus
              value={editingBubble.text}
              onChange={(e) => {
                const next = { ...editingBubble, text: e.target.value };
                editingBubbleRef.current = next;
                setEditingBubble(next);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitEditingBubble(true);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  bubbleEditHandledRef.current = true;
                  editingBubbleRef.current = null;
                  setEditingBubble(null);
                  captureInputRef.current?.focus();
                }
              }}
            />
            <div style={{ display: 'flex', gap: 5, justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 4 }}>
                {palette.slice(0, 6).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className="color-swatch"
                    style={{ width: 18, height: 18, backgroundColor: hex }}
                    onClick={() => editor.setBranchColor(editingBubble.nodeId, hex)}
                  />
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => commitEditingBubble(true)}
              >
                {t('Готово')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Эфирный осадок потока (`Edit-before-Graft` для связной ленты мысли, Волна I) */}
      {sedimentDraft && (
        <div
          data-testid="stream-sediment-hud"
          className="floating-panel"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: 118,
            transform: 'translateX(-50%)',
            width: 'min(760px, calc(100vw - 28px))',
            maxHeight: '42vh',
            overflowY: 'auto',
            padding: '12px 14px',
            zIndex: 42,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            border: '1.5px solid rgba(56, 189, 248, 0.45)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Waves size={14} color="var(--accent)" />
              <strong style={{ fontSize: 12.5 }}>{t('Осадок потока')}</strong>
              <span className="badge" style={{ fontSize: 10.5 }}>
                {sedimentBusy
                  ? t('System 1 уточняет…')
                  : sedimentDraft.assistedBy === 'system1'
                    ? 'System 1'
                    : t('Локальный разбор')}
              </span>
              {sedimentDraft.links.length > 0 && (
                <span className="badge" style={{ fontSize: 10.5 }}>
                  {format('Связок: {count}', { count: sedimentDraft.links.length })}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                data-testid="stream-sediment-commit-btn"
                className="btn btn-primary"
                style={{ height: 28, fontSize: 12, padding: '0 10px' }}
                disabled={sedimentDraft.seeds.length === 0}
                onClick={commitSedimentDraft}
              >
                <Check size={13} />
                <span>{format('Укоренить ({count})', { count: sedimentDraft.seeds.length })}</span>
              </button>
              <button
                type="button"
                data-testid="stream-sediment-cancel-btn"
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                title={t('Отменить осадок')}
                onClick={cancelSedimentation}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {sedimentDraft.seeds.map((seed, idx) => (
              <div
                key={seed.tempId}
                data-testid={`sediment-seed-row-${seed.tempId}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 6px',
                  borderRadius: 8,
                  background:
                    seed.tier === 'ambient'
                      ? 'rgba(148, 163, 184, 0.1)'
                      : 'rgba(56, 189, 248, 0.08)',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.65, minWidth: 18 }}>
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  className="input-control"
                  style={{ height: 28, fontSize: 12.5, flex: 1 }}
                  value={seed.text}
                  onChange={(e) => {
                    sedimentEditedManuallyRef.current = true;
                    const nextVal = e.target.value;
                    setSedimentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            seeds: prev.seeds.map((s) =>
                              s.tempId === seed.tempId ? { ...s, text: nextVal } : s,
                            ),
                          }
                        : null,
                    );
                  }}
                />
                {seed.matchedExistingNodeId && (
                  <span
                    className="badge"
                    style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}
                    title={format('Усилит существующий узел «{text}»', {
                      text: seed.matchedExistingNodeText ?? '',
                    })}
                  >
                    {t('×+ повтор')}
                  </span>
                )}
                {seed.mergedFacets && seed.mergedFacets.length > 0 && (
                  <span className="badge" style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}>
                    ×{1 + seed.mergedFacets.length}
                  </span>
                )}
                <button
                  type="button"
                  data-testid={`sediment-tier-toggle-${seed.tempId}`}
                  className={`popup-chip ${seed.tier === 'core' ? 'active' : ''}`}
                  style={{ fontSize: 10.5, padding: '2px 7px', whiteSpace: 'nowrap' }}
                  title={t('Переключить слой укоренения: в крону дерева или свободным семенем в почву')}
                  onClick={() => {
                    sedimentEditedManuallyRef.current = true;
                    setSedimentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            seeds: prev.seeds.map((s) =>
                              s.tempId === seed.tempId
                                ? { ...s, tier: s.tier === 'core' ? 'ambient' : 'core' }
                                : s,
                            ),
                          }
                        : null,
                    );
                  }}
                >
                  {seed.tier === 'core' ? t('В крону') : t('В почву')}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  title={t('Убрать из осадка')}
                  onClick={() => {
                    sedimentEditedManuallyRef.current = true;
                    setSedimentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            seeds: prev.seeds.filter((s) => s.tempId !== seed.tempId),
                            links: prev.links.filter(
                              (l) => l.fromTempId !== seed.tempId && l.toTempId !== seed.tempId,
                            ),
                          }
                        : null,
                    );
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>

          {sedimentDraft.links.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, paddingTop: 2 }}>
              {sedimentDraft.links.map((lk, i) => {
                const fromSeed = sedimentDraft.seeds.find((s) => s.tempId === lk.fromTempId);
                const toSeed = sedimentDraft.seeds.find((s) => s.tempId === lk.toTempId);
                if (!fromSeed || !toSeed) return null;
                return (
                  <span
                    key={`${lk.fromTempId}-${lk.toTempId}-${i}`}
                    className="badge"
                    style={{
                      fontSize: 10.5,
                      borderColor:
                        lk.kind === 'tension'
                          ? '#d97706'
                          : lk.kind === 'cause'
                            ? '#0284c7'
                            : '#059669',
                    }}
                  >
                    {fromSeed.text.slice(0, 22)} <strong>{lk.operatorLabel || lk.kind}</strong>{' '}
                    {toSeed.text.slice(0, 22)}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Плавающие HUD-панели расширений потока (предпросмотр Эфирных созвездий, живая строка голосового посева) */}
      {fastCaptureAddons.map((addon) =>
        addon.renderFloatingHud ? (
          <React.Fragment key={`floating-hud-${addon.id}`}>
            {addon.renderFloatingHud(addonCtx)}
          </React.Fragment>
        ) : null,
      )}

      {/* Нижний пульт скоростного ввода идей (Fast Capture Bar) */}
      <div
        className="floating-panel fast-capture-dock"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {fastCaptureAddons.map((addon) => addon.renderDockPanel && (
          <React.Fragment key={addon.id}>{addon.renderDockPanel(addonCtx)}</React.Fragment>
        ))}
        <div className="fast-capture-input-row">
          <input
            ref={captureInputRef}
            type="text"
            className="fast-capture-input"
            placeholder={t('Быстрая мысль…')}
            aria-label={t('Быстрая мысль')}
            aria-describedby="capture-destination"
            value={draftIdea}
            onChange={(e) => setDraftIdea(e.target.value)}
            onKeyDown={(e) => {
              if (e.altKey) return;
              e.stopPropagation();
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitCapturedIdea(false);
                return;
              }
              if (e.key === 'Tab' && !e.shiftKey) {
                if (draftIdea.trim()) {
                  e.preventDefault();
                  submitCapturedIdea(true);
                } else if (lastCreatedId && lastCreatedId !== captureTargetId && doc.nodes[lastCreatedId]) {
                  e.preventDefault();
                  setCaptureTargetId(lastCreatedId);
                  editor.selectNode(lastCreatedId);
                }
                return;
              }
              if (e.key === 'Tab' && e.shiftKey) {
                if (targetNode?.parentId && doc.nodes[targetNode.parentId]) {
                  e.preventDefault();
                  setCaptureTargetId(targetNode.parentId);
                  editor.selectNode(targetNode.parentId);
                }
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                if (doc.rootIds[0]) {
                  setCaptureTargetId(doc.rootIds[0]);
                  editor.selectNode(doc.rootIds[0]);
                }
              }
            }}
          />

          {draftIdea.trim() && (
            <button
              type="button"
              data-testid="fast-capture-sediment-btn"
              className="capture-action capture-split"
              aria-label={t('Разобрать мысль на части')}
              title={t('Разобрать текст на отдельные мысли перед добавлением')}
              onClick={() => openStreamSedimentation(draftIdea)}
            >
              <Waves size={17} />
              <span>{t('Разобрать')}</span>
            </button>
          )}
          {fastCaptureAddons.map((addon) => addon.renderInputControl && (
            <React.Fragment key={addon.id}>{addon.renderInputControl(addonCtx)}</React.Fragment>
          ))}
          <button
            type="button"
            className="fast-capture-send-btn"
            aria-label={t('Добавить мысль')}
            title={t('Добавить мысль (Enter)')}
            disabled={!draftIdea.trim()}
            onClick={() => submitCapturedIdea(false)}
          >
            <ArrowUp size={22} />
          </button>
        </div>

        <div className="capture-context">
          <div className="capture-target-pill" id="capture-destination" aria-live="polite">
            <span className="outline-dot" style={{ backgroundColor: targetNode?.style.branchColor }} />
            <span className="capture-destination-name" title={targetNode?.text || t('Центр')}>
              <span className="capture-destination-prefix">{t('В ветку ')}</span>«
              {targetNode?.text || t('Центр')}»
            </span>
            {targetNode?.parentId && (
              <button
                type="button"
                className="capture-action capture-up-btn"
                title={t('На уровень выше (Shift + Tab)')}
                aria-label={t('На уровень выше')}
                onClick={() => {
                  setCaptureTargetId(targetNode.parentId!);
                  editor.selectNode(targetNode.parentId!);
                  captureInputRef.current?.focus();
                }}
              >
                <ArrowUpLeft size={16} />
              </button>
            )}
          </div>
          <div
            ref={toolsRef}
            className="capture-tools"
            onKeyDown={(event) => {
              if (event.altKey) return;
              event.stopPropagation();
              if (event.key === 'Escape' && toolsOpen) {
                event.preventDefault();
                setToolsOpen(false);
                toolsTrigger.current?.focus();
              }
            }}
          >
            <button
              ref={toolsTrigger}
              type="button"
              className="capture-action capture-tools-trigger"
              aria-expanded={toolsOpen}
              aria-controls="capture-tools-panel"
              aria-label={t('Инструменты потока')}
              title={t('Инструменты потока и горячие клавиши')}
              onClick={() => setToolsOpen((open) => !open)}
            >
              <SlidersHorizontal size={16} />
              <span>{t('Инструменты')}</span>
              {(focusFlowMode || coresAndTensionsOnly) && (
                <strong>{Number(focusFlowMode) + Number(coresAndTensionsOnly)}</strong>
              )}
            </button>
            {/* Скрываем без размонтирования, чтобы работали горячие клавиши расширений. */}
            <div className="floating-panel capture-tools-panel" id="capture-tools-panel" hidden={!toolsOpen}>
              <div className="capture-tools-list">
                <button
                  type="button"
                  data-testid="fast-capture-cores-filter-btn"
                  className="popup-chip"
                  aria-pressed={coresAndTensionsOnly}
                  onClick={() => setCoresAndTensionsOnly((v) => !v)}
                  title={t('Показать только повторяющиеся мысли, вопросы и противоречия')}
                >
                  <Filter size={16} /> {t('Ядра и трения')}
                </button>
                <button
                  type="button"
                  className="popup-chip"
                  aria-pressed={focusFlowMode}
                  onClick={() => setFocusFlowMode((v) => !v)}
                  title={t('Приглушить соседние ветки')}
                >
                  <Eye size={16} /> {t('Фокус потока')}
                </button>
                <button
                  type="button"
                  className="popup-chip"
                  onClick={() => {
                    editor.resetCapturePositions();
                    window.setTimeout(() => fitBubbleConstellation(), 0);
                    captureInputRef.current?.focus();
                  }}
                  title={t('Автоматически расположить мысли на холсте')}
                >
                  <RefreshCw size={16} /> {t('Упорядочить')}
                </button>
                {fastCaptureAddons.map((addon) => (
                  <React.Fragment key={addon.id}>{addon.renderDockControl(addonCtx)}</React.Fragment>
                ))}
              </div>
              <div className="capture-shortcuts">
                <span>{t('Добавить мысль')}</span><kbd>Enter</kbd>
                <span>{t('Перейти внутрь')}</span><kbd>Tab</kbd>
                <span>{t('На уровень выше')}</span><kbd>Shift + Tab</kbd>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="capture-action capture-to-map"
            onClick={() => {
              editor.cleanUpLayout();
              editor.setViewMode('organic');
            }}
            title={t('Разложить мысли в органическую карту')}
          >
            {t('В карту')} <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
};
