// SPDX-License-Identifier: MIT

import { ArrowUpRight, Search, Send, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { isCentralRootNode, resolveEffectiveMapTitle } from '../../core/model/document';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { groupSubmapCandidatesByWorkspace } from '../../core/model/submap';
import {
  type SubtreeGraftPlacement,
  extractSubtreePacket,
  graftPacketIntoDocumentInPlace,
} from '../../core/model/subtreeTransfer';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type MapSummary,
  type Workspace,
} from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import { ensurePacketAssetsInTargetMap } from '../../io/storage/transferAssetSync';

export interface SendToMapModalProps {
  editor: EditorController;
  nodeIds: string[];
  availableMaps: MapSummary[];
  workspaces: Workspace[];
  onClose: () => void;
  onSent: (params: {
    targetMapId: string;
    targetMapTitle: string;
    transferMode: 'copy' | 'move';
    graftedCount: number;
    openInSplit?: boolean;
  }) => void;
}

export const SendToMapModal: React.FC<SendToMapModalProps> = ({
  editor,
  nodeIds,
  availableMaps,
  workspaces,
  onClose,
  onSent,
}) => {
  const { t } = useLanguage();
  const sourceDoc = editor.store.state.doc;
  const [query, setQuery] = useState('');
  const [selectedMapId, setSelectedMapId] = useState('');
  const [targetDoc, setTargetDoc] = useState<MapDocument | null>(null);
  const [loadingTarget, setLoadingTarget] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [landingTarget, setLandingTarget] = useState<string>('central');
  const [includeSubtree, setIncludeSubtree] = useState(true);
  const [transferMode, setTransferMode] = useState<'copy' | 'move'>('copy');
  const [leavePortalLink, setLeavePortalLink] = useState(false);

  const groups = useMemo(() => {
    const raw = groupSubmapCandidatesByWorkspace({
      maps: availableMaps,
      currentMapId: sourceDoc.id,
      currentWorkspaceId: sourceDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
      workspaces,
    });
    const q = query.trim().toLowerCase();
    if (!q) return raw;
    return raw
      .map((g) => ({
        ...g,
        maps: g.maps.filter(
          (m) =>
            m.title.toLowerCase().includes(q) ||
            g.workspaceName.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.maps.length > 0);
  }, [availableMaps, query, sourceDoc.id, sourceDoc.meta.workspaceId, workspaces]);

  const flatCandidates = useMemo(() => groups.flatMap((g) => g.maps), [groups]);

  useEffect(() => {
    if (flatCandidates.length === 0) {
      setSelectedMapId('');
      return;
    }
    if (!selectedMapId || !flatCandidates.some((m) => m.id === selectedMapId)) {
      setSelectedMapId(flatCandidates[0]!.id);
    }
  }, [flatCandidates, selectedMapId]);

  useEffect(() => {
    if (!selectedMapId) {
      setTargetDoc(null);
      return;
    }
    let cancelled = false;
    setLoadingTarget(true);
    void mapRepository.loadMapWithAssets(selectedMapId).then((res) => {
      if (cancelled) return;
      setTargetDoc(res?.document ?? null);
      setLandingTarget('central');
      setLoadingTarget(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedMapId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const targetBranches = useMemo(() => {
    if (!targetDoc) return [];
    const out: Array<{ id: string; label: string }> = [];
    for (const rootId of targetDoc.rootIds) {
      const root = targetDoc.nodes[rootId];
      if (!root || !isCentralRootNode(targetDoc, rootId)) continue;
      for (const l1Id of root.childrenIds) {
        const l1 = targetDoc.nodes[l1Id];
        if (!l1 || l1.locked) continue;
        const l1Title =
          resolveContentDisplaySummary(getNodeContent(l1), l1.fallbackRepresentation)
            .replace(/\s+/g, ' ')
            .trim() || t('Ветка');
        out.push({ id: l1.id, label: `↳ ${l1Title}` });
        for (const l2Id of l1.childrenIds) {
          const l2 = targetDoc.nodes[l2Id];
          if (!l2 || l2.locked) continue;
          const l2Title =
            resolveContentDisplaySummary(getNodeContent(l2), l2.fallbackRepresentation)
              .replace(/\s+/g, ' ')
              .trim() || t('Ветка');
          out.push({ id: l2.id, label: `   ↳ ${l2Title}` });
        }
      }
    }
    return out;
  }, [t, targetDoc]);

  const singlePrimaryNode =
    nodeIds.length === 1 ? sourceDoc.nodes[nodeIds[0]!] : undefined;
  const canLeavePortal =
    transferMode === 'move' &&
    Boolean(
      singlePrimaryNode &&
        !singlePrimaryNode.locked &&
        !isCentralRootNode(sourceDoc, singlePrimaryNode.id) &&
        !singlePrimaryNode.attachments.linkedMapId,
    );

  const handleSubmit = async (openInSplit = false) => {
    if (!targetDoc || submitting) return;
    const packet = extractSubtreePacket(sourceDoc, nodeIds, {
      includeSubtree,
      mode: transferMode,
      recordLineage: true,
    });
    if (!packet) return;

    setSubmitting(true);
    try {
      const copiedBlobs = await ensurePacketAssetsInTargetMap({
        packet,
        targetMapId: targetDoc.id,
        persistToStorage: true,
      });
      const nextTarget: MapDocument = JSON.parse(JSON.stringify(targetDoc));

      let placement: SubtreeGraftPlacement;
      if (landingTarget === 'free') {
        placement = { kind: 'free', worldPoint: { x: 280, y: 0 } };
      } else if (landingTarget === 'central') {
        const centralId =
          nextTarget.rootIds.find((id) => isCentralRootNode(nextTarget, id)) ??
          nextTarget.rootIds[0];
        placement =
          centralId && nextTarget.nodes[centralId] && !nextTarget.nodes[centralId]!.locked
            ? { kind: 'child', parentId: centralId }
            : { kind: 'free', worldPoint: { x: 280, y: 0 } };
      } else {
        placement =
          nextTarget.nodes[landingTarget] && !nextTarget.nodes[landingTarget]!.locked
            ? { kind: 'child', parentId: landingTarget }
            : { kind: 'free', worldPoint: { x: 280, y: 0 } };
      }

      const grafted = graftPacketIntoDocumentInPlace(nextTarget, packet, placement, {
        recordLineage: true,
      });
      if (grafted.createdRootIds.length === 0) {
        setSubmitting(false);
        return;
      }

      const targetTitle = resolveEffectiveMapTitle(nextTarget);
      await mapRepository.saveMap(nextTarget, copiedBlobs);

      if (transferMode === 'move') {
        if (canLeavePortal && leavePortalLink && singlePrimaryNode) {
          editor.linkNodeToSubmap(singlePrimaryNode.id, nextTarget.id, targetTitle, {
            clearChildren: includeSubtree,
          });
        } else {
          editor.removeTransferredNodes(packet.rootOriginalIds, { includeSubtree });
        }
        await mapRepository.saveMap(editor.store.state.doc);
      }

      onSent({
        targetMapId: nextTarget.id,
        targetMapTitle: targetTitle,
        transferMode,
        graftedCount: grafted.allCreatedIds.length,
        openInSplit,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Отправить узлы в другую карту')}
      data-testid="send-to-map-modal"
      onClick={onClose}
    >
      <div
        className="modal-sheet"
        style={{ width: 'min(480px, 94vw)', padding: 18, display: 'grid', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Send size={16} />
            <span>{t('Отправить в карту…')}</span>
          </strong>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Отмена')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {availableMaps.filter((m) => m.id !== sourceDoc.id).length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '12px 0' }}>
            {t('Нет других карт для переноса. Создайте вторую карту в библиотеке.')}
          </div>
        ) : (
          <>
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  opacity: 0.55,
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                className="input"
                autoFocus
                placeholder={t('Поиск карты…')}
                aria-label={t('Поиск карты…')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ paddingLeft: 32, width: '100%' }}
              />
            </div>

            <div
              className="send-to-map-list"
              role="listbox"
              aria-label={t('Отправить в карту…')}
            >
              {groups.map((group) => (
                <div key={group.workspaceId} className="send-to-map-group">
                  <div className="dropdown-section-caption">{group.workspaceName}</div>
                  {group.maps.map((m) => {
                    const active = m.id === selectedMapId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        data-testid={`send-target-map-${m.id}`}
                        className={`send-to-map-option ${active ? 'active' : ''}`}
                        onClick={() => setSelectedMapId(m.id)}
                      >
                        <span>{m.title}</span>
                        {active && <span className="badge">✓</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <label className="field-group" style={{ margin: 0 }}>
              <span className="field-label">{t('Куда поместить в целевой карте')}</span>
              <select
                className="input"
                data-testid="send-to-map-landing-select"
                disabled={loadingTarget || !targetDoc}
                value={landingTarget}
                onChange={(e) => setLandingTarget(e.target.value)}
              >
                <option value="central">{t('К центральной идее')}</option>
                <option value="free">{t('Свободным узлом на холст')}</option>
                {targetBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className={`btn fp-mini-btn ${includeSubtree ? 'btn-primary' : ''}`}
                onClick={() => setIncludeSubtree((v) => !v)}
              >
                <span>{includeSubtree ? t('С подветками') : t('Только узел')}</span>
              </button>
              <button
                type="button"
                className={`btn fp-mini-btn ${transferMode === 'copy' ? 'btn-primary' : ''}`}
                data-testid="send-mode-copy"
                onClick={() => setTransferMode('copy')}
              >
                <span>{t('Копировать')}</span>
              </button>
              <button
                type="button"
                className={`btn fp-mini-btn ${transferMode === 'move' ? 'btn-primary' : ''}`}
                data-testid="send-mode-move"
                onClick={() => setTransferMode('move')}
              >
                <span>{t('Переместить')}</span>
              </button>
            </div>

            {canLeavePortal && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  data-testid="send-leave-portal-checkbox"
                  checked={leavePortalLink}
                  onChange={(e) => setLeavePortalLink(e.target.checked)}
                />
                <span>{t('Оставить ссылку-портал на целевую карту')}</span>
              </label>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="btn" onClick={onClose}>
                {t('Отмена')}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!targetDoc || loadingTarget || submitting}
                data-testid="send-and-open-split-btn"
                onClick={() => void handleSubmit(true)}
              >
                <ArrowUpRight size={14} />
                <span>{t('Открыть справа в сплите')}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!targetDoc || loadingTarget || submitting}
                data-testid="confirm-send-to-map-btn"
                onClick={() => void handleSubmit(false)}
              >
                <Send size={14} />
                <span>{t('Отправить')}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
