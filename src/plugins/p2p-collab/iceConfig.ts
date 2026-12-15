// SPDX-License-Identifier: Apache-2.0

import { createId } from '../../core/model/document';
import type { InviteMode } from './crypto';

export type CollabRole = 'owner' | 'editor' | 'viewer';

export interface LocalCollabProfile {
  userId: string;
  name: string;
  color: string;
}

export interface CustomNetworkSettings {
  inviteMode?: InviteMode;
  turnEnabled: boolean;
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
  customSignalingUrl: string;
}

export function resolveInviteMode(net: CustomNetworkSettings): InviteMode {
  // Preserve an existing custom deployment until its owner explicitly chooses the Internet option.
  return net.inviteMode ?? (net.customSignalingUrl.trim() ? 'ws' : 'nostr');
}

const PROFILE_STORAGE_KEY = 'mindmapix-collab-user-profile-v1';
const NETWORK_STORAGE_KEY = 'mindmapix-collab-network-settings-v1';

export const COLLAB_USER_COLORS = [
  '#0284c7',
  '#16a34a',
  '#ea580c',
  '#db2777',
  '#7c3aed',
  '#0d9488',
  '#dc2626',
  '#ca8a04',
];

const DEFAULT_NAMES = [
  'Архитектор',
  'Исследователь',
  'Визионер',
  'Стратег',
  'Навигатор',
  'Дизайнер',
];

export function loadLocalCollabProfile(): LocalCollabProfile {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalCollabProfile>;
        if (parsed.userId && parsed.name && parsed.color) {
          return {
            userId: parsed.userId,
            name: parsed.name,
            color: parsed.color,
          };
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }

  const num = Math.floor(10 + Math.random() * 89);
  const roleWord = DEFAULT_NAMES[num % DEFAULT_NAMES.length]!;
  const color = COLLAB_USER_COLORS[num % COLLAB_USER_COLORS.length]!;
  const created: LocalCollabProfile = {
    userId: createId(),
    name: `${roleWord} ${num}`,
    color,
  };
  saveLocalCollabProfile(created);
  return created;
}

export function saveLocalCollabProfile(profile: LocalCollabProfile): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCustomNetworkSettings(): CustomNetworkSettings {
  const defaults: CustomNetworkSettings = {
    turnEnabled: false,
    turnUrl: '',
    turnUsername: '',
    turnCredential: '',
    customSignalingUrl: '',
  };

  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(NETWORK_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<CustomNetworkSettings>) };
  } catch {
    return defaults;
  }
}

export function saveCustomNetworkSettings(settings: CustomNetworkSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(NETWORK_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function buildRtcConfiguration(net?: CustomNetworkSettings): RTCConfiguration {
  const cfg = net ?? loadCustomNetworkSettings();
  const iceServers: RTCIceServer[] = [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun.cloudflare.com:3478',
      ],
    },
  ];

  if (cfg.turnEnabled && cfg.turnUrl.trim()) {
    const turnEntry: RTCIceServer = {
      urls: cfg.turnUrl
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    if (cfg.turnUsername.trim()) {
      turnEntry.username = cfg.turnUsername.trim();
    }
    if (cfg.turnCredential.trim()) {
      turnEntry.credential = cfg.turnCredential.trim();
    }
    iceServers.push(turnEntry);
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

export function resolveDefaultSignalingWsUrl(net?: CustomNetworkSettings): string {
  const cfg = net ?? loadCustomNetworkSettings();
  if (cfg.customSignalingUrl.trim()) {
    return cfg.customSignalingUrl.trim();
  }
  if (typeof window !== 'undefined' && window.location) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws-signaling`;
  }
  return 'ws://127.0.0.1:5173/ws-signaling';
}
