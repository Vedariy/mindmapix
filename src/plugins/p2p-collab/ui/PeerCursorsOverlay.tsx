// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { EyeOff } from 'lucide-react';
import React from 'react';
import type { MapDocument } from '../../../core/model/types';
import type { CollabSessionManager } from '../collabSession';

interface PeerCursorsOverlayProps {
  collab: CollabSessionManager;
  doc: MapDocument;
}

export const PeerCursorsOverlay: React.FC<PeerCursorsOverlayProps> = ({ collab, doc }) => {
  const status = useStore(collab.store, (s) => s.status);
  const peers = useStore(collab.store, (s) => s.peers);
  const followingUserId = useStore(collab.store, (s) => s.followingUserId);

  if (status === 'idle') return null;

  const currentViewMode = doc.settings.viewMode ?? 'organic';
  const followedPeer = followingUserId
    ? peers.find((p) => p.userId === followingUserId)
    : undefined;

  return (
    <>
      {/* Плашка режима «Следовать за участником» */}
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

      {/* Слой живых курсоров и бейджей «печатает…» на холсте */}
      {(currentViewMode === 'organic' || currentViewMode === 'speed') && (
        <div className="peer-presence-layer">
          {peers.map((peer) => {
            if (peer.viewMode !== 'organic' && peer.viewMode !== 'speed') {
              return null;
            }

            const cursorScreen = peer.cursorWorld
              ? {
                  x: peer.cursorWorld.x * doc.viewport.zoom + doc.viewport.x,
                  y: peer.cursorWorld.y * doc.viewport.zoom + doc.viewport.y,
                }
              : null;

            const editingNode = peer.editingNodeId ? doc.nodes[peer.editingNodeId] : undefined;
            const editingScreen = editingNode
              ? {
                  x: editingNode.geometry.x * doc.viewport.zoom + doc.viewport.x,
                  y: (editingNode.geometry.y - 34) * doc.viewport.zoom + doc.viewport.y,
                }
              : null;

            return (
              <React.Fragment key={peer.clientId}>
                {cursorScreen && (
                  <div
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
                    <span
                      className="peer-cursor-label"
                      style={{ backgroundColor: peer.color }}
                    >
                      {peer.name}
                    </span>
                  </div>
                )}

                {editingScreen && (
                  <div
                    className="peer-editing-pill"
                    style={{
                      left: `${editingScreen.x.toFixed(1)}px`,
                      top: `${editingScreen.y.toFixed(1)}px`,
                      backgroundColor: peer.color,
                    }}
                  >
                    ✎ {peer.name} печатает…
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </>
  );
};
