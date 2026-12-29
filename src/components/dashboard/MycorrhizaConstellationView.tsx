// SPDX-License-Identifier: MIT

import { MapStorage } from './MapStorage';
import React, { useMemo, useState } from 'react';
import { rollupSubmapPulse } from '../../core/model/gardenPulseAndLod';
import {
  DEFAULT_WORKSPACE_ID,
  type MapSummary,
  type Workspace,
} from '../../core/model/types';
import { useActiveUiLexicon } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useAppSettings } from '../../core/store/appSettingsStore';
import { HorizonCompassGlyph, MycorrhizaGlyph } from '../common/IntentionGlyphs';

export interface MycorrhizaConstellationViewProps {
  maps: readonly MapSummary[];
  allMaps: readonly MapSummary[];
  workspaces: readonly Workspace[];
  activeWorkspaceId: string;
  isDark: boolean;
  onOpenMap: (
    mapId: string,
    options?: { openRootGuideInSplit?: boolean; openHorizonOnEntry?: boolean },
  ) => void;
}

interface LayoutNode {
  map: MapSummary;
  x: number;
  y: number;
  rx: number;
  ry: number;
  wsColor: string;
  wsName: string;
  isSubmap: boolean;
  isExternalGhost: boolean;
}

interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: 'mycorrhiza' | 'submap';
  path: string;
}

interface TerritoryClusterBox {
  wsId: string;
  name: string;
  color: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

function truncateLabel(text: string, max = 24): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Пространственная оптика «Топология» на домашнем экране:
 * визуализирует топологию пространств (`Workspaces`), горизонтальные связи преемственности `M <-> N`
 * (`rootOrigins` / `sproutedMapIds`) и вертикальные порталы `Sub-maps` без физического дрожания.
 */
export const MycorrhizaConstellationView: React.FC<MycorrhizaConstellationViewProps> = ({
  maps,
  allMaps,
  workspaces,
  activeWorkspaceId,
  isDark,
  onOpenMap,
}) => {
  const appSettings = useAppSettings();
  const lex = useActiveUiLexicon();
  const { t, format } = useLanguage();
  const [hoveredMapId, setHoveredMapId] = useState<string | null>(null);

  const allById = useMemo(() => {
    const m = new Map<string, MapSummary>();
    for (const item of allMaps) m.set(item.id, item);
    return m;
  }, [allMaps]);

  const wsById = useMemo(() => {
    const m = new Map<string, Workspace>();
    for (const ws of workspaces) m.set(ws.id, ws);
    return m;
  }, [workspaces]);

  const scene = useMemo(() => {
    const visibleIds = new Set(maps.map((m) => m.id));
    const externalNeighborIds = new Set<string>();

    for (const m of maps) {
      for (const srcId of m.rootSourceMapIds ?? []) {
        if (!visibleIds.has(srcId) && allById.has(srcId)) {
          externalNeighborIds.add(srcId);
        }
      }
      for (const sprId of m.sproutedMapIds ?? []) {
        if (!visibleIds.has(sprId) && allById.has(sprId)) {
          externalNeighborIds.add(sprId);
        }
      }
    }

    // Группируем видимые карты по территориям
    const byWs = new Map<string, MapSummary[]>();
    for (const m of maps) {
      const wsId = m.workspaceId ?? DEFAULT_WORKSPACE_ID;
      const list = byWs.get(wsId) ?? [];
      list.push(m);
      byWs.set(wsId, list);
    }

    const wsGroups = Array.from(byWs.entries());
    const stageWidth = 1080;
    const cols = wsGroups.length <= 1 ? 1 : wsGroups.length === 2 ? 2 : Math.min(3, wsGroups.length);
    const rows = Math.max(1, Math.ceil(wsGroups.length / cols));
    const cellW = stageWidth / cols;
    const cellH = wsGroups.length <= 1 ? 430 : 340;
    const stageHeight = Math.max(430, rows * cellH + (externalNeighborIds.size > 0 ? 110 : 30));

    const nodes: LayoutNode[] = [];
    const nodePos = new Map<string, LayoutNode>();
    const clusters: TerritoryClusterBox[] = [];

    wsGroups.forEach(([wsId, wsMaps], groupIdx) => {
      const col = groupIdx % cols;
      const row = Math.floor(groupIdx / cols);
      const cx = col * cellW + cellW / 2;
      const cy = row * cellH + cellH / 2 + 12;
      const ws = wsById.get(wsId);
      const wsColor = ws?.color ?? '#0284c7';
      const wsName = ws?.name ?? 'Основное пространство';

      const rootMaps = wsMaps.filter((m) => !m.parentMapId || !visibleIds.has(m.parentMapId));
      const submapsByParent = new Map<string, MapSummary[]>();
      for (const m of wsMaps) {
        if (m.parentMapId && visibleIds.has(m.parentMapId)) {
          const arr = submapsByParent.get(m.parentMapId) ?? [];
          arr.push(m);
          submapsByParent.set(m.parentMapId, arr);
        }
      }

      const count = Math.max(1, rootMaps.length);
      const orbitRx = count === 1 ? 0 : Math.min(cellW * 0.34, 110 + count * 18);
      const orbitRy = count === 1 ? 0 : Math.min(cellH * 0.31, 78 + count * 13);

      clusters.push({
        wsId,
        name: wsName,
        color: wsColor,
        cx,
        cy,
        rx: Math.max(175, orbitRx + 115),
        ry: Math.max(122, orbitRy + 78),
      });

      rootMaps.forEach((m, idx) => {
        const angle = count === 1 ? 0 : -Math.PI / 2 + (idx * 2 * Math.PI) / count;
        const ringFactor = count > 7 && idx % 2 === 1 ? 0.62 : 1;
        const x = Math.round(cx + Math.cos(angle) * orbitRx * ringFactor);
        const y = Math.round(cy + Math.sin(angle) * orbitRy * ringFactor);
        const layoutNode: LayoutNode = {
          map: m,
          x,
          y,
          rx: 82,
          ry: 28,
          wsColor,
          wsName,
          isSubmap: Boolean(m.parentMapId),
          isExternalGhost: false,
        };
        nodes.push(layoutNode);
        nodePos.set(m.id, layoutNode);

        // Орбитальные вложенные подкарты вокруг родителя
        const subs = submapsByParent.get(m.id) ?? [];
        subs.forEach((sub, sIdx) => {
          const subAngle = angle + (sIdx - (subs.length - 1) / 2) * 0.58 + 0.45;
          const sx = Math.round(x + Math.cos(subAngle) * 116);
          const sy = Math.round(y + Math.sin(subAngle) * 76);
          const subNode: LayoutNode = {
            map: sub,
            x: sx,
            y: sy,
            rx: 66,
            ry: 22,
            wsColor,
            wsName,
            isSubmap: true,
            isExternalGhost: false,
          };
          nodes.push(subNode);
          nodePos.set(sub.id, subNode);
        });
      });
    });

    // Внешние связанные карты из соседних пространств (если активен фильтр одного Workspace)
    const extList = Array.from(externalNeighborIds)
      .map((id) => allById.get(id))
      .filter((m): m is MapSummary => Boolean(m));
    extList.forEach((ext, idx) => {
      const ws = wsById.get(ext.workspaceId ?? DEFAULT_WORKSPACE_ID);
      const span = Math.min(860, extList.length * 210);
      const startX = stageWidth / 2 - span / 2 + 105;
      const x = extList.length === 1 ? stageWidth / 2 : startX + idx * (span / Math.max(1, extList.length - 1));
      const y = stageHeight - 54;
      const extNode: LayoutNode = {
        map: ext,
        x: Math.round(x),
        y: Math.round(y),
        rx: 76,
        ry: 24,
        wsColor: ws?.color ?? '#64748b',
        wsName: ws?.name ?? 'Другое пространство',
        isSubmap: Boolean(ext.parentMapId),
        isExternalGhost: true,
      };
      nodes.push(extNode);
      nodePos.set(ext.id, extNode);
    });

    // Собираем рёбра микоризы (M <-> N) и вертикальных подкарт (1 -> N)
    const edges: LayoutEdge[] = [];
    const seenPairs = new Set<string>();

    const addCurveEdge = (fromId: string, toId: string, kind: LayoutEdge['kind']) => {
      if (fromId === toId) return;
      const key = `${kind}:${[fromId, toId].sort().join('::')}`;
      if (seenPairs.has(key)) return;
      const a = nodePos.get(fromId);
      const b = nodePos.get(toId);
      if (!a || !b) return;
      seenPairs.add(key);

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const bend = kind === 'mycorrhiza' ? 0.22 : 0.1;
      const ctrlX = Math.round(midX - dy * bend);
      const ctrlY = Math.round(midY + dx * bend);
      const path = `M ${a.x} ${a.y} Q ${ctrlX} ${ctrlY} ${b.x} ${b.y}`;
      edges.push({
        id: key,
        fromId,
        toId,
        kind,
        path,
      });
    };

    for (const node of nodes) {
      const m = node.map;
      if (m.parentMapId && nodePos.has(m.parentMapId)) {
        addCurveEdge(m.parentMapId, m.id, 'submap');
      }
      for (const linkedSubId of m.linkedSubmapIds ?? []) {
        if (nodePos.has(linkedSubId)) {
          addCurveEdge(m.id, linkedSubId, 'submap');
        }
      }
      for (const srcId of m.rootSourceMapIds ?? []) {
        if (nodePos.has(srcId)) {
          addCurveEdge(srcId, m.id, 'mycorrhiza');
        }
      }
      for (const sprId of m.sproutedMapIds ?? []) {
        if (nodePos.has(sprId)) {
          addCurveEdge(m.id, sprId, 'mycorrhiza');
        }
      }
    }

    return {
      stageWidth,
      stageHeight,
      nodes,
      edges,
      clusters,
      mycorrhizaCount: edges.filter((e) => e.kind === 'mycorrhiza').length,
      submapEdgeCount: edges.filter((e) => e.kind === 'submap').length,
    };
  }, [maps, allById, wsById]);

  const activeNeighborhood = useMemo(() => {
    if (!hoveredMapId) return null;
    const related = new Set<string>([hoveredMapId]);
    for (const e of scene.edges) {
      if (e.fromId === hoveredMapId) related.add(e.toId);
      if (e.toId === hoveredMapId) related.add(e.fromId);
    }
    return related;
  }, [hoveredMapId, scene.edges]);

  const hoveredSummary = hoveredMapId ? allById.get(hoveredMapId) ?? null : null;
  const hoveredPulse = useMemo(
    () => (hoveredSummary ? rollupSubmapPulse(hoveredSummary.id, allById) : null),
    [hoveredSummary, allById],
  );

  return (
    <section
      className="mycorrhiza-constellation-stage"
      data-testid="mycorrhiza-constellation-view"
      aria-label={lex.topologyStageAria}
    >
      <div className="mycorrhiza-stage-header">
        <div className="mycorrhiza-stage-title">
          <MycorrhizaGlyph size={17} family={appSettings.intentionGlyphFamily} />
          <span>{lex.topologyStageTitle}</span>
        </div>
        <div className="mycorrhiza-stage-legend">
          <span className="mycorrhiza-legend-item">
            <span className="mycorrhiza-legend-line is-mycorrhiza" />
            {lex.lineageLegendPair} ({scene.mycorrhizaCount})
          </span>
          <span className="mycorrhiza-legend-item">
            <span className="mycorrhiza-legend-line is-submap" />
            {format('Подкарты ({count})', { count: scene.submapEdgeCount })}
          </span>
          {activeWorkspaceId !== 'all' && (
            <span className="mycorrhiza-legend-hint">
              {lex.topologyExternalHint}
            </span>
          )}
        </div>
      </div>

      <div className="mycorrhiza-svg-wrap">
        <svg
          viewBox={`0 0 ${scene.stageWidth} ${scene.stageHeight}`}
          className="mycorrhiza-svg"
          role="img"
          aria-label={t('Граф связей между интеллектуальными пространствами')}
        >
          <defs>
            <linearGradient id="mmx-mycorrhiza-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.86" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.86" />
            </linearGradient>
          </defs>

          {/* Мембраны территорий (Workspaces) */}
          {scene.clusters.map((cl) => (
            <g key={cl.wsId} className="mycorrhiza-territory-group">
              <ellipse
                cx={cl.cx}
                cy={cl.cy}
                rx={cl.rx}
                ry={cl.ry}
                fill={cl.color}
                fillOpacity={isDark ? 0.06 : 0.045}
                stroke={cl.color}
                strokeOpacity={isDark ? 0.24 : 0.18}
                strokeWidth={1.2}
                strokeDasharray="5 6"
              />
              <text
                x={cl.cx}
                y={cl.cy - cl.ry + 20}
                textAnchor="middle"
                fill={isDark ? 'rgba(226, 232, 240, 0.65)' : 'rgba(51, 65, 85, 0.68)'}
                fontSize={11.5}
                fontWeight={600}
                letterSpacing="0.03em"
              >
                {cl.name}
              </text>
            </g>
          ))}

          {/* Нити микоризы и подкарт */}
          {scene.edges.map((edge) => {
            const highlighted =
              !activeNeighborhood ||
              (activeNeighborhood.has(edge.fromId) && activeNeighborhood.has(edge.toId));
            const isActiveEdge =
              hoveredMapId === edge.fromId || hoveredMapId === edge.toId;
            return (
              <path
                key={edge.id}
                d={edge.path}
                fill="none"
                stroke={
                  edge.kind === 'mycorrhiza'
                    ? 'url(#mmx-mycorrhiza-grad)'
                    : isDark
                      ? 'rgba(148, 163, 184, 0.55)'
                      : 'rgba(100, 116, 139, 0.48)'
                }
                strokeWidth={
                  edge.kind === 'mycorrhiza'
                    ? isActiveEdge
                      ? 2.8
                      : 2
                    : isActiveEdge
                      ? 1.9
                      : 1.35
                }
                strokeDasharray={edge.kind === 'submap' ? '4 4' : undefined}
                opacity={highlighted ? 1 : 0.18}
                style={{ transition: 'opacity 180ms ease, stroke-width 180ms ease' }}
              />
            );
          })}

          {/* Живые узлы карт */}
          {scene.nodes.map((node) => {
            const { map } = node;
            const inFocus = !activeNeighborhood || activeNeighborhood.has(map.id);
            const isHovered = hoveredMapId === map.id;
            const hasGoal = Boolean(map.activeFocusLabel || (map.horizonCount ?? 0) > 0);
            const pulseCount =
              (map.openQuestionCount ?? 0) +
              (map.tensionCount ?? 0) +
              (map.unverifiedAssumptionCount ?? 0);

            return (
              <g
                key={map.id}
                data-constellation-map-id={map.id}
                transform={`translate(${node.x}, ${node.y})`}
                opacity={inFocus ? (node.isExternalGhost ? 0.84 : 1) : 0.24}
                style={{ cursor: 'pointer', transition: 'opacity 180ms ease' }}
                onMouseEnter={() => setHoveredMapId(map.id)}
                onMouseLeave={() => setHoveredMapId((prev) => (prev === map.id ? null : prev))}
                onClick={() => onOpenMap(map.id)}
                role="button"
                tabIndex={0}
                aria-label={format('Открыть карту {title}', { title: map.title })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenMap(map.id);
                  }
                }}
              >
                {hasGoal && (
                  <rect
                    x={-node.rx - 5}
                    y={-node.ry - 5}
                    width={(node.rx + 5) * 2}
                    height={(node.ry + 5) * 2}
                    rx={node.ry + 5}
                    fill="none"
                    stroke="#38bdf8"
                    strokeOpacity={isHovered ? 0.65 : 0.28}
                    strokeWidth={1.3}
                  />
                )}

                <rect
                  x={-node.rx}
                  y={-node.ry}
                  width={node.rx * 2}
                  height={node.ry * 2}
                  rx={node.ry}
                  fill={
                    isDark
                      ? isHovered
                        ? '#1e293b'
                        : '#141c2b'
                      : isHovered
                        ? '#ffffff'
                        : '#f8fafc'
                  }
                  stroke={isHovered ? node.wsColor : isDark ? 'rgba(148,163,184,0.34)' : 'rgba(100,116,139,0.28)'}
                  strokeWidth={isHovered ? 2.1 : 1.3}
                  strokeDasharray={node.isExternalGhost ? '4 3' : undefined}
                />

                <circle
                  cx={-node.rx + 15}
                  cy={0}
                  r={4.2}
                  fill={node.wsColor}
                />

                <text
                  x={-node.rx + 26}
                  y={map.activeFocusLabel ? -3 : 4}
                  fill={isDark ? '#f1f5f9' : '#0f172a'}
                  fontSize={node.isSubmap ? 11.2 : 12.2}
                  fontWeight={650}
                >
                  {truncateLabel(map.title, node.isSubmap ? 17 : 21)}
                </text>

                {map.activeFocusLabel && (
                  <text
                    x={-node.rx + 26}
                    y={12}
                    fill={isDark ? '#7dd3fc' : '#0284c7'}
                    fontSize={9.8}
                    fontWeight={550}
                  >
                    ✧ {truncateLabel(map.activeFocusLabel, 22)}
                  </text>
                )}

                {pulseCount > 0 && (
                  <circle
                    cx={node.rx - 13}
                    cy={0}
                    r={4}
                    fill={(map.tensionCount ?? 0) > 0 ? '#f59e0b' : '#38bdf8'}
                    opacity={0.85}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Спокойная строка живого отклика или подсказки о проращивании микоризы */}
      <div className="mycorrhiza-stage-footer">
        {hoveredSummary ? (
          <div className="mycorrhiza-hover-inspector">
            <div className="mycorrhiza-hover-main">
              <strong>{hoveredSummary.title}</strong>
              <MapStorage map={hoveredSummary} view="path" />
              <span className="dash-quiet-tag">{format('{count} узлов', { count: hoveredSummary.nodeCount })}</span>
              {hoveredSummary.activeFocusLabel && (
                <span className="dash-quiet-tag is-horizon">
                  <HorizonCompassGlyph size={12} family={appSettings.intentionGlyphFamily} />
                  {hoveredSummary.activeFocusLabel}
                </span>
              )}
              {(hoveredSummary.rootSourceMapIds?.length ?? 0) > 0 && (
                <span className="dash-quiet-tag">
                  ↗ {lex.sourcesLabel}: {hoveredSummary.rootSourceMapIds!.length}
                </span>
              )}
              {(hoveredSummary.sproutedMapIds?.length ?? 0) > 0 && (
                <span className="dash-quiet-tag">
                  ✧ {lex.projectionsLabel}: {hoveredSummary.sproutedMapIds!.length}
                </span>
              )}
              {hoveredPulse &&
                (hoveredPulse.openQuestionCount > 0 ||
                  hoveredPulse.tensionCount > 0 ||
                  hoveredPulse.unverifiedAssumptionCount > 0) && (
                  <span className="dash-quiet-tag">
                    {hoveredPulse.openQuestionCount > 0 ? `? ${hoveredPulse.openQuestionCount} ` : ''}
                    {hoveredPulse.tensionCount > 0 ? `⚡ ${hoveredPulse.tensionCount} ` : ''}
                    {hoveredPulse.unverifiedAssumptionCount > 0
                      ? format('Опоры: {count}', { count: hoveredPulse.unverifiedAssumptionCount })
                      : ''}
                  </span>
                )}
            </div>
            <span className="mycorrhiza-hover-cta">{t('Кликните по узлу, чтобы войти в пространство →')}</span>
          </div>
        ) : scene.mycorrhizaCount === 0 ? (
          <div className="mycorrhiza-empty-hint">{lex.topologyEmptyLinksHint}</div>
        ) : (
          <div className="mycorrhiza-empty-hint">{lex.topologyHoverHint}</div>
        )}
      </div>
    </section>
  );
};
