// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Check, Eye, EyeOff, Pencil, Sparkles, Sprout, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { computePersonalGladeOrbitCenter } from '../../../core/model/horizon';
import type { FieldGhostProposal, MapDocument, Point } from '../../../core/model/types';
import { setHorizonSpotlightNodeIds } from '../../../core/plugins/registry';
import type { CollabSessionManager } from '../collabSession';

interface PeerCursorsOverlayProps {
  collab: CollabSessionManager;
  doc: MapDocument;
}

function worldToScreen(pt: Point, viewport: { x: number; y: number; zoom: number }): Point {
  return {
    x: pt.x * viewport.zoom + viewport.x,
    y: pt.y * viewport.zoom + viewport.y,
  };
}

function buildSmoothStemPath(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const c1x = from.x + dx * 0.45;
  const c2x = from.x + dx * 0.65;
  return `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} C ${c1x.toFixed(1)} ${from.y.toFixed(1)}, ${c2x.toFixed(1)} ${to.y.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
}

function buildBridgeArcPath(from: Point, to: Point): { path: string; mid: Point } {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const lift = Math.min(110, Math.max(38, dist * 0.22));
  const nx = -dy / dist;
  const ny = dx / dist;
  const sign = ny > 0 ? -1 : 1;
  const cx = mx + nx * lift * sign;
  const cy = my + ny * lift * sign;
  const apexX = 0.25 * from.x + 0.5 * cx + 0.25 * to.x;
  const apexY = 0.25 * from.y + 0.5 * cy + 0.25 * to.y;
  return {
    path: `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`,
    mid: { x: apexX, y: apexY },
  };
}

export const PeerCursorsOverlay: React.FC<PeerCursorsOverlayProps> = ({ collab, doc }) => {
  const status = useStore(collab.store, (s) => s.status);
  const peers = useStore(collab.store, (s) => s.peers);
  const localProfile = useStore(collab.store, (s) => s.localProfile);
  const followingUserId = useStore(collab.store, (s) => s.followingUserId);
  const presenceDisplayMode = useStore(collab.store, (s) => s.presenceDisplayMode);
  const localBeacon = useStore(collab.store, (s) => s.localBeacon);
  const subscribedSpotlightUserId = useStore(collab.store, (s) => s.subscribedSpotlightUserId);
  const activeAgents = useStore(collab.store, (s) => s.activeAgents);
  const proposals = useStore(collab.store, (s) => s.proposals);
  const fieldState = useStore(collab.store, (s) => s.fieldState);
  const spatialSynthesisBusyNodeId = useStore(
    collab.store,
    (s) => s.spatialSynthesisBusyNodeId,
  );
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState<string>('');
  const [editingSelectedSeeds, setEditingSelectedSeeds] = useState<string[]>([]);
  const [, setBeaconTick] = useState(0);
  // Храним локальное время приёма удалённых маяков внимания, чтобы рассинхрон часов >5с между ПК не скрывал маяк
  const remoteBeaconReceivedAtRef = useRef<
    Map<string, { emittedAtMs: number; receivedAtMs: number }>
  >(new Map());

  useEffect(() => {
    if (!subscribedSpotlightUserId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        collab.setSubscribedSpotlightUser(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subscribedSpotlightUserId, collab]);

  useEffect(() => {
    const now = Date.now();
    const seen = remoteBeaconReceivedAtRef.current;
    const activeIds = new Set<string>();
    let earliestExpiryMs = Number.POSITIVE_INFINITY;

    if (localBeacon) {
      const exp = localBeacon.emittedAtMs + 5000;
      if (exp > now) earliestExpiryMs = Math.min(earliestExpiryMs, exp);
    }

    for (const peer of peers) {
      if (!peer.activeBeacon) continue;
      activeIds.add(peer.userId);
      const prev = seen.get(peer.userId);
      if (!prev || prev.emittedAtMs !== peer.activeBeacon.emittedAtMs) {
        const entry = { emittedAtMs: peer.activeBeacon.emittedAtMs, receivedAtMs: now };
        seen.set(peer.userId, entry);
        earliestExpiryMs = Math.min(earliestExpiryMs, now + 5000);
      } else {
        const exp = prev.receivedAtMs + 5000;
        if (exp > now) earliestExpiryMs = Math.min(earliestExpiryMs, exp);
      }
    }

    for (const userId of Array.from(seen.keys())) {
      if (!activeIds.has(userId)) {
        seen.delete(userId);
      }
    }

    if (Number.isFinite(earliestExpiryMs)) {
      const delay = Math.max(50, earliestExpiryMs - now + 30);
      const timer = window.setTimeout(() => setBeaconTick((n) => n + 1), delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [peers, localBeacon]);

  const gladeList = Object.values(fieldState.glades);
  const hasLocalCentaurActivity =
    proposals.length > 0 ||
    activeAgents.length > 0 ||
    gladeList.length > 0 ||
    localBeacon !== null ||
    spatialSynthesisBusyNodeId !== null;

  if (status === 'idle' && !hasLocalCentaurActivity) return null;

  const currentViewMode = doc.settings.viewMode ?? 'organic';
  const followedPeer = followingUserId
    ? peers.find((p) => p.userId === followingUserId)
    : undefined;
  const subscribedSpotlightPeer = subscribedSpotlightUserId
    ? peers.find((p) => p.userId === subscribedSpotlightUserId)
    : undefined;
  const invitingSpotlightPeer = !subscribedSpotlightUserId
    ? peers.find((p) => Boolean(p.sharedSpotlightRootIds && p.sharedSpotlightRootIds.length > 0))
    : undefined;

  const horizonWhispers = proposals.filter((p) => p.morphology === 'horizon-whisper');
  const spatialProposals = proposals.filter((p) => p.morphology !== 'horizon-whisper');

  // Считаем смещения для нескольких эфирных побегов на одном опорном узле
  const anchorSlotCounts = new Map<string, number>();
  const resolvedSpatialProposals: Array<{
    proposal: FieldGhostProposal;
    anchorScreen: Point | null;
    cardScreen: Point;
    bridgePath?: string;
  }> = [];

  const rootCenterNode = doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined;
  const rootCenterX = rootCenterNode?.geometry.x ?? 0;

  for (const prop of spatialProposals) {
    if (prop.morphology === 'cross-bridge') {
      const src = prop.anchorNodeId ? doc.nodes[prop.anchorNodeId] : undefined;
      const dst = prop.secondaryNodeId ? doc.nodes[prop.secondaryNodeId] : undefined;
      if (!src || !dst) continue;
      const srcScreen = worldToScreen(src.geometry, doc.viewport);
      const dstScreen = worldToScreen(dst.geometry, doc.viewport);
      const arc = buildBridgeArcPath(srcScreen, dstScreen);
      resolvedSpatialProposals.push({
        proposal: prop,
        anchorScreen: srcScreen,
        cardScreen: arc.mid,
        bridgePath: arc.path,
      });
      continue;
    }

    const anchorNode =
      (prop.anchorNodeId && doc.nodes[prop.anchorNodeId]) || rootCenterNode;
    if (!anchorNode) continue;

    const slotKey = anchorNode.id;
    const slotIdx = anchorSlotCounts.get(slotKey) ?? 0;
    anchorSlotCounts.set(slotKey, slotIdx + 1);

    const side =
      anchorNode.kind === 'central'
        ? slotIdx % 2 === 0
          ? 1
          : -1
        : anchorNode.geometry.x < rootCenterX
          ? -1
          : 1;
    const dxWorld = prop.morphology === 'soil-seed' ? side * 165 : side * 205;
    const dyWorld =
      prop.morphology === 'soil-seed'
        ? 78 + slotIdx * 62
        : (slotIdx - 0.3) * 66;

    const anchorScreen = worldToScreen(anchorNode.geometry, doc.viewport);
    const cardScreen = worldToScreen(
      {
        x: anchorNode.geometry.x + dxWorld,
        y: anchorNode.geometry.y + dyWorld,
      },
      doc.viewport,
    );

    resolvedSpatialProposals.push({
      proposal: prop,
      anchorScreen,
      cardScreen,
    });
  }

  // Активные биоморфные локусы (удалённые люди + активные агенты круга)
  const locusSubjects: Array<{
    id: string;
    name: string;
    color: string;
    isAgent: boolean;
    nodeId: string;
    isEditing: boolean;
  }> = [];

  for (const peer of peers) {
    const targetNodeId = peer.editingNodeId ?? peer.selectedNodeId;
    if (targetNodeId && doc.nodes[targetNodeId]) {
      locusSubjects.push({
        id: peer.userId,
        name: peer.name,
        color: peer.color,
        isAgent: false,
        nodeId: targetNodeId,
        isEditing: peer.editingNodeId === targetNodeId,
      });
    }
  }
  for (const agent of activeAgents) {
    if (agent.locusNodeId && doc.nodes[agent.locusNodeId]) {
      locusSubjects.push({
        id: agent.agentId,
        name: agent.name,
        color: agent.color,
        isAgent: true,
        nodeId: agent.locusNodeId,
        isEditing: agent.busy,
      });
    }
  }
  if (
    spatialSynthesisBusyNodeId &&
    doc.nodes[spatialSynthesisBusyNodeId] &&
    !locusSubjects.some((s) => s.isAgent && s.nodeId === spatialSynthesisBusyNodeId)
  ) {
    locusSubjects.push({
      id: 'spatial-ai-synthesis',
      name: 'Сомыслитель',
      color: '#8b5cf6',
      isAgent: true,
      nodeId: spatialSynthesisBusyNodeId,
      isEditing: true,
    });
  }

  // Активные маяки внимания (собственный + удалённые, не старше 5 с)
  const nowMs = Date.now();
  const activeBeacons: Array<{
    userId: string;
    name: string;
    color: string;
    screenPt: Point;
  }> = [];

  if (localBeacon && nowMs - localBeacon.emittedAtMs < 5000) {
    const worldPt =
      (localBeacon.nodeId && doc.nodes[localBeacon.nodeId]?.geometry) ||
      localBeacon.worldPoint;
    if (worldPt) {
      activeBeacons.push({
        userId: localProfile.userId,
        name: localProfile.name,
        color: localProfile.color,
        screenPt: worldToScreen(worldPt, doc.viewport),
      });
    }
  }

  for (const peer of peers) {
    if (!peer.activeBeacon) continue;
    const tracked = remoteBeaconReceivedAtRef.current.get(peer.userId);
    const localAnchorMs =
      tracked && tracked.emittedAtMs === peer.activeBeacon.emittedAtMs
        ? tracked.receivedAtMs
        : nowMs;
    if (nowMs - localAnchorMs >= 5000) continue;
    const worldPt =
      (peer.activeBeacon.nodeId && doc.nodes[peer.activeBeacon.nodeId]?.geometry) ||
      peer.activeBeacon.worldPoint;
    if (worldPt) {
      activeBeacons.push({
        userId: peer.userId,
        name: peer.name,
        color: peer.color,
        screenPt: worldToScreen(worldPt, doc.viewport),
      });
    }
  }

  return (
    <>
      {/* 1. Плашка режима «Следовать за камерой» */}
      {followedPeer && (
        <div
          className="connecting-banner"
          style={{
            top: 66,
            bottom: 'auto',
            backgroundColor: followedPeer.color,
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.22)',
          }}
        >
          <span>Вы следуете за камерой: {followedPeer.name}</span>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => collab.setFollowingUser(null)}
          >
            <EyeOff size={12} /> Отключить
          </button>
        </div>
      )}

      {/* 2. Плашка добровольного семантического Со-фокуса Spotlight */}
      {subscribedSpotlightPeer && (
        <div
          className="connecting-banner"
          data-testid="shared-spotlight-active-banner"
          style={{
            top: followedPeer ? 108 : 66,
            bottom: 'auto',
            backgroundColor: subscribedSpotlightPeer.color,
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.2)',
          }}
        >
          <span>👁 Со-фокус с лучом: {subscribedSpotlightPeer.name}</span>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => collab.setSubscribedSpotlightUser(null)}
          >
            <EyeOff size={12} /> Свой луч
          </button>
        </div>
      )}

      {!subscribedSpotlightPeer && invitingSpotlightPeer && (
        <div
          className="connecting-banner"
          data-testid="shared-spotlight-invite-banner"
          style={{
            top: followedPeer ? 108 : 66,
            bottom: 'auto',
            background: 'var(--surface-elevated, #1e293b)',
            color: 'var(--text-primary)',
            border: `1.5px solid ${invitingSpotlightPeer.color}`,
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.16)',
          }}
        >
          <span>
            <b style={{ color: invitingSpotlightPeer.color }}>{invitingSpotlightPeer.name}</b>{' '}
            приглашает в луч фокуса
          </span>
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => collab.setSubscribedSpotlightUser(invitingSpotlightPeer.userId)}
          >
            <Eye size={12} /> Войти в луч
          </button>
        </div>
      )}

      {/* 3. Эфирные отблески Горизонта (horizon-whisper) */}
      {horizonWhispers.length > 0 && (
        <div
          className="horizon-whisper-hud-stack"
          style={{
            position: 'absolute',
            top: 72,
            right: 20,
            zIndex: 36,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            maxWidth: 320,
          }}
        >
          {horizonWhispers.map((hw) => (
            <div
              key={hw.id}
              data-ghost-proposal-id={hw.id}
              className="floating-panel ghost-proposal-card"
              style={{ padding: '8px 10px', fontSize: 12 }}
            >
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 3 }}>
                <Sparkles size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                {hw.authorName} · Отблеск Горизонта
              </div>
              <div style={{ fontWeight: 650, lineHeight: 1.3 }}>{hw.title}</div>
              <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
                <button
                  type="button"
                  data-proposal-action="graft"
                  className="popup-chip active"
                  style={{ fontSize: 11 }}
                  onClick={() => collab.graftFieldProposal(hw.id)}
                >
                  <Check size={11} /> Принять
                </button>
                <button
                  type="button"
                  data-proposal-action="dissolve"
                  className="popup-chip"
                  style={{ fontSize: 11 }}
                  onClick={() => collab.dissolveFieldProposal(hw.id)}
                >
                  <X size={11} /> Растворить
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Пространственный слой холста (Поляны, Биоморфный локус, Маяки, Эфирные побеги и opt-in курсоры) */}
      {(currentViewMode === 'organic' || currentViewMode === 'speed') && (
        <div className="peer-presence-layer">
          {/* Векторная подложка органических свечений веток и эфирных стеблей */}
          <svg
            className="peer-biomorphic-svg-layer"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              overflow: 'visible',
            }}
          >
            {/* Тепловое свечение вдоль активных веток участников (Calm Locus) */}
            {locusSubjects.map((sub) => {
              const targetNode = doc.nodes[sub.nodeId];
              if (!targetNode) return null;
              const nodeScreen = worldToScreen(targetNode.geometry, doc.viewport);
              const parentNode = targetNode.parentId ? doc.nodes[targetNode.parentId] : undefined;
              const parentScreen = parentNode
                ? worldToScreen(parentNode.geometry, doc.viewport)
                : null;
              const haloRx = Math.max(38, 64 * doc.viewport.zoom);
              const haloRy = Math.max(20, 28 * doc.viewport.zoom);

              return (
                <g
                  key={`${sub.id}-${sub.nodeId}`}
                  className="peer-biomorphic-locus"
                  data-locus-node-id={sub.nodeId}
                  data-locus-participant-id={sub.id}
                >
                  {parentScreen && (
                    <path
                      d={buildSmoothStemPath(parentScreen, nodeScreen)}
                      fill="none"
                      stroke={sub.color}
                      strokeWidth={Math.max(8, 13 * doc.viewport.zoom)}
                      strokeOpacity={0.22}
                      strokeLinecap="round"
                    />
                  )}
                  <ellipse
                    cx={nodeScreen.x}
                    cy={nodeScreen.y}
                    rx={haloRx}
                    ry={haloRy}
                    fill={sub.color}
                    fillOpacity={sub.isEditing ? 0.14 : 0.09}
                    stroke={sub.color}
                    strokeOpacity={sub.isEditing ? 0.62 : 0.34}
                    strokeWidth={sub.isEditing ? 1.8 : 1.2}
                    strokeDasharray={sub.isEditing ? '5 3.5' : undefined}
                    className={sub.isEditing ? 'peer-editing-membrane' : undefined}
                  />
                </g>
              );
            })}

            {/* Эфирные пунктирные стебли и дуги перекрёстных мостов (Ghost Proposals) */}
            {resolvedSpatialProposals.map(({ proposal, anchorScreen, cardScreen, bridgePath }) => {
              const strokeColor =
                proposal.authorColor ||
                (proposal.authorKind === 'agent' ? '#8b5cf6' : '#0ea5e9');
              if (bridgePath) {
                return (
                  <path
                    key={`stem-${proposal.id}`}
                    d={bridgePath}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={2}
                    strokeOpacity={0.72}
                    strokeDasharray="6 4"
                  />
                );
              }
              if (anchorScreen && proposal.morphology === 'branch-sprout') {
                return (
                  <path
                    key={`stem-${proposal.id}`}
                    d={buildSmoothStemPath(anchorScreen, cardScreen)}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={2}
                    strokeOpacity={0.68}
                    strokeDasharray="5 4"
                  />
                );
              }
              return null;
            })}
          </svg>

          {/* Орбитальные Личные поляны (завеса черновика для чужих + тихий контур для своей) */}
          {gladeList.map((glade) => {
            const isMine = glade.participantId === localProfile.userId;
            const orbit = computePersonalGladeOrbitCenter(doc, glade.sectorAngleRad);
            const centerScreen = worldToScreen({ x: orbit.x, y: orbit.y }, doc.viewport);
            const rScreen = Math.max(76, orbit.radius * doc.viewport.zoom);
            const seedCount = glade.memberNodeIds.filter((id) => Boolean(doc.nodes[id])).length;

            if (!isMine && glade.veiled) {
              return (
                <div
                  key={`glade-${glade.participantId}`}
                  data-glade-owner={glade.participantId}
                  className="personal-glade-veil-silhouette"
                  style={{
                    position: 'absolute',
                    left: `${(centerScreen.x - rScreen).toFixed(1)}px`,
                    top: `${(centerScreen.y - rScreen * 0.78).toFixed(1)}px`,
                    width: `${(rScreen * 2).toFixed(1)}px`,
                    height: `${(rScreen * 1.56).toFixed(1)}px`,
                    borderRadius: '50%',
                    border: `1.5px dashed ${glade.color}88`,
                    background: `radial-gradient(circle, ${glade.color}24 0%, ${glade.color}0d 68%, transparent 100%)`,
                    backdropFilter: 'blur(6px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 600,
                      background: 'var(--surface-elevated, rgba(255,255,255,0.9))',
                      color: 'var(--text-primary)',
                      border: `1px solid ${glade.color}55`,
                      boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                    }}
                  >
                    🌱 {glade.participantName} выращивает гипотезу ({seedCount})
                  </span>
                </div>
              );
            }

            return (
              <div
                key={`glade-${glade.participantId}`}
                data-glade-owner={glade.participantId}
                className="personal-glade-open-ring"
                style={{
                  position: 'absolute',
                  left: `${(centerScreen.x - rScreen).toFixed(1)}px`,
                  top: `${(centerScreen.y - rScreen * 0.78).toFixed(1)}px`,
                  width: `${(rScreen * 2).toFixed(1)}px`,
                  height: `${(rScreen * 1.56).toFixed(1)}px`,
                  borderRadius: '50%',
                  border: `1.2px dashed ${glade.color}55`,
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: -12,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '2px 9px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 600,
                    background: 'var(--surface-elevated, rgba(255,255,255,0.92))',
                    border: `1px solid ${glade.color}55`,
                    pointerEvents: isMine ? 'auto' : 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>
                    🌱 {isMine ? 'Моя поляна' : `Поляна: ${glade.participantName}`}
                    {glade.veiled ? ' · Под завесой' : ''}
                  </span>
                  {isMine && (
                    <button
                      type="button"
                      className="horizon-text-link"
                      style={{ fontSize: 10.5 }}
                      onClick={() => collab.setPersonalGladeVeiled(!glade.veiled)}
                    >
                      {glade.veiled ? 'Открыть кругу' : 'Завеса'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Спокойные мини-орбиты субъектов у активных узлов (без текстовых баннеров «печатает…») */}
          {locusSubjects.map((sub, idx) => {
            const targetNode = doc.nodes[sub.nodeId];
            if (!targetNode) return null;
            const nodeScreen = worldToScreen(targetNode.geometry, doc.viewport);
            return (
              <div
                key={`orbit-${sub.id}-${sub.nodeId}`}
                className="peer-locus-micro-orbit"
                data-orbit-subject-id={sub.id}
                title={
                  sub.isEditing
                    ? `${sub.name} работает с этим узлом`
                    : `Фокус внимания: ${sub.name}`
                }
                style={{
                  position: 'absolute',
                  left: `${(nodeScreen.x + 28 + (idx % 3) * 14).toFixed(1)}px`,
                  top: `${(nodeScreen.y - 24).toFixed(1)}px`,
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  backgroundColor: sub.color,
                  color: '#ffffff',
                  fontSize: 10,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.22)',
                  border: '1.5px solid #ffffff',
                  pointerEvents: 'auto',
                  userSelect: 'none',
                }}
              >
                {sub.isAgent ? '✦' : sub.name.trim().slice(0, 1).toUpperCase()}
              </div>
            );
          })}

          {/* Волны осознанного жеста «Маяк внимания / Показать сюда» */}
          {activeBeacons.map((b) => (
            <div
              key={`beacon-${b.userId}`}
              className="peer-attention-beacon"
              data-beacon-user-id={b.userId}
              style={{
                position: 'absolute',
                left: `${b.screenPt.x.toFixed(1)}px`,
                top: `${b.screenPt.y.toFixed(1)}px`,
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'none',
              }}
            >
              <div
                className="peer-attention-beacon-ring"
                style={{ borderColor: b.color }}
              />
              <span
                className="peer-attention-beacon-label"
                style={{ backgroundColor: b.color }}
              >
                ◎ {b.name}
              </span>
            </div>
          ))}

          {/* Интерактивные карточки «Эфирных побегов» (Ghost Proposals) с режимом Edit-before-Graft */}
          {resolvedSpatialProposals.map(({ proposal, cardScreen }) => {
            const accent =
              proposal.authorColor ||
              (proposal.authorKind === 'agent' ? '#8b5cf6' : '#0284c7');
            const highlightTargets =
              proposal.sourceNodeIds && proposal.sourceNodeIds.length > 0
                ? proposal.sourceNodeIds
                : [proposal.anchorNodeId, proposal.secondaryNodeId].filter(
                    (id): id is string => Boolean(id),
                  );
            const isEditingThis = editingProposalId === proposal.id;

            const startEditingProposal = () => {
              setEditingProposalId(proposal.id);
              setEditingTitleDraft(proposal.title);
              setEditingSelectedSeeds([...(proposal.childSeeds ?? [])]);
            };

            const commitEditingProposal = () => {
              const clean = editingTitleDraft.trim();
              if (clean) {
                collab.updateFieldProposalDraft(proposal.id, {
                  title: clean,
                  ...(proposal.childSeeds
                    ? { childSeeds: editingSelectedSeeds }
                    : {}),
                });
              }
              setEditingProposalId(null);
            };

            return (
              <div
                key={proposal.id}
                data-ghost-proposal-id={proposal.id}
                className={`ghost-proposal-card morphology-${proposal.morphology}`}
                style={{
                  position: 'absolute',
                  left: `${cardScreen.x.toFixed(1)}px`,
                  top: `${cardScreen.y.toFixed(1)}px`,
                  transform: 'translate(-50%, -50%)',
                  maxWidth: 256,
                  padding: '7px 10px',
                  borderRadius: 12,
                  border: `1.4px dashed ${accent}`,
                  background: 'var(--surface-elevated, rgba(255, 255, 255, 0.92))',
                  backdropFilter: 'blur(8px)',
                  boxShadow: '0 8px 22px rgba(15, 23, 42, 0.12)',
                  pointerEvents: 'auto',
                  zIndex: 28,
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseEnter={() => {
                  if (highlightTargets.length > 0) {
                    setHorizonSpotlightNodeIds(highlightTargets);
                  }
                }}
                onMouseLeave={() => {
                  setHorizonSpotlightNodeIds(null);
                }}
              >
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 650,
                    color: accent,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    marginBottom: 2,
                  }}
                >
                  <span>{proposal.authorKind === 'agent' ? '✦' : '⚭'}</span>
                  <span style={{ flex: 1 }}>{proposal.authorName}</span>
                  {!isEditingThis && (
                    <button
                      type="button"
                      data-proposal-action="edit"
                      aria-label="Редактировать формулировку побега перед прививкой"
                      onClick={startEditingProposal}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: 2,
                        display: 'inline-flex',
                      }}
                      title="Подправить формулировку и под-семена до прививки (Edit-before-Graft)"
                    >
                      <Pencil size={10} />
                    </button>
                  )}
                </div>

                {isEditingThis ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 3 }}>
                    <input
                      type="text"
                      data-testid="ghost-proposal-edit-input"
                      autoFocus
                      className="input-control"
                      style={{ height: 26, fontSize: 11.5, padding: '0 7px' }}
                      value={editingTitleDraft}
                      onChange={(e) => setEditingTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitEditingProposal();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingProposalId(null);
                        }
                      }}
                    />
                    {proposal.childSeeds && proposal.childSeeds.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {proposal.childSeeds.map((seed) => {
                          const checked = editingSelectedSeeds.includes(seed);
                          return (
                            <label
                              key={seed}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 10.5,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setEditingSelectedSeeds((prev) =>
                                    e.target.checked
                                      ? [...prev, seed]
                                      : prev.filter((item) => item !== seed),
                                  );
                                }}
                              />
                              <span>{seed}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        data-proposal-action="save-edit"
                        className="popup-chip active"
                        style={{ fontSize: 10.5, padding: '2px 7px' }}
                        onClick={commitEditingProposal}
                      >
                        Сохранить
                      </button>
                      <button
                        type="button"
                        className="popup-chip"
                        style={{ fontSize: 10.5, padding: '2px 7px' }}
                        onClick={() => setEditingProposalId(null)}
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      style={{ fontSize: 12, fontWeight: 650, lineHeight: 1.28, cursor: 'text' }}
                      onDoubleClick={startEditingProposal}
                      title="Двойной клик — подправить формулировку до прививки"
                    >
                      {proposal.title}
                    </div>
                    {proposal.rationale && (
                      <div
                        style={{
                          fontSize: 10.5,
                          color: 'var(--text-secondary)',
                          marginTop: 2,
                          lineHeight: 1.3,
                        }}
                      >
                        {proposal.rationale}
                      </div>
                    )}
                    {proposal.childSeeds && proposal.childSeeds.length > 0 && (
                      <div
                        style={{
                          fontSize: 10,
                          color: 'var(--text-muted)',
                          marginTop: 3,
                        }}
                      >
                        + {proposal.childSeeds.length} под-сем.
                      </div>
                    )}
                    {proposal.sourceAnchor && (
                      <div
                        data-proposal-source-file={proposal.sourceAnchor.fileName}
                        title={
                          proposal.sourceAnchor.quoteExcerpt
                            ? `Цитата из «${proposal.sourceAnchor.fileName}»: ${proposal.sourceAnchor.quoteExcerpt}`
                            : `Источник: ${proposal.sourceAnchor.fileName}`
                        }
                        style={{
                          fontSize: 10,
                          color: 'var(--text-muted)',
                          marginTop: 3,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        📄 {proposal.sourceAnchor.fileName}
                      </div>
                    )}
                  </>
                )}

                {!isEditingThis && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6 }}>
                    <button
                      type="button"
                      data-proposal-action="graft"
                      className="popup-chip active"
                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                      onClick={() => {
                        setHorizonSpotlightNodeIds(null);
                        collab.graftFieldProposal(proposal.id);
                      }}
                      title="Привить в живой граф с сохранением идентификатора"
                    >
                      <Check size={10} />{' '}
                      {proposal.morphology === 'cross-bridge'
                        ? 'Связать'
                        : proposal.morphology === 'soil-seed'
                          ? 'В почву'
                          : 'Привить'}
                    </button>
                    {proposal.morphology === 'branch-sprout' && (
                      <button
                        type="button"
                        data-proposal-action="plant-seed"
                        className="popup-chip"
                        style={{ fontSize: 10.5, padding: '2px 6px' }}
                        onClick={() => {
                          setHorizonSpotlightNodeIds(null);
                          collab.graftFieldProposal(proposal.id, { mode: 'plant-as-seed' });
                        }}
                        title="Высадить свободным семенем-листком в почву холста"
                      >
                        <Sprout size={10} /> В почву
                      </button>
                    )}
                    <button
                      type="button"
                      data-proposal-action="dissolve"
                      className="popup-chip"
                      style={{ fontSize: 10.5, padding: '2px 6px', marginLeft: 'auto' }}
                      onClick={() => {
                        setHorizonSpotlightNodeIds(null);
                        collab.dissolveFieldProposal(proposal.id);
                      }}
                      title="Растворить эфирный побег без следа"
                    >
                      <X size={10} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Opt-in классические живые курсоры (выключены по умолчанию для сохранения потока) */}
          {presenceDisplayMode === 'live-cursors' &&
            peers.map((peer) => {
              if (peer.viewMode !== 'organic' && peer.viewMode !== 'speed') {
                return null;
              }
              const cursorScreen = peer.cursorWorld
                ? worldToScreen(peer.cursorWorld, doc.viewport)
                : null;
              if (!cursorScreen) return null;

              return (
                <div
                  key={`cursor-${peer.clientId}`}
                  className="peer-remote-cursor"
                  style={{
                    transform: `translate(${cursorScreen.x.toFixed(1)}px, ${cursorScreen.y.toFixed(1)}px)`,
                  }}
                >
                  <svg width="18" height="20" viewBox="0 0 18 20" fill="none">
                    <path
                      d="M1.5 1.5 L15.5 8.5 L9.2 10.6 L6.8 17.5 L1.5 1.5 Z"
                      fill={peer.color}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="peer-cursor-label" style={{ backgroundColor: peer.color }}>
                    {peer.name}
                  </span>
                </div>
              );
            })}
        </div>
      )}
    </>
  );
};
