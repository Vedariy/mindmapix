// SPDX-License-Identifier: Apache-2.0

import { Target } from 'lucide-react';
import React from 'react';
import { getSubtreeIds } from '../../core/model/document';
import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  ATTENTION_FOCUS_DOC_NAMESPACE,
  COGNITIVE_VISUAL_OPTICS,
  clearIntentionAnchors,
  computeEffectivePeripheralOpacity,
  getAttentionFocusDocData,
  getValidIntentionAnchorIds,
  isNodeIntentionAnchor,
  resolveCognitiveAttentionMask,
  resolveFocusRootIds,
  setIntentionAnchorNodes,
  setMapIntentionNote,
  toggleIntentionAnchorNodes,
} from './attentionOptics';
import { AttentionSoundscapeAudioEngine } from './soundscapeEngine';
import {
  COGNITIVE_ATTENTION_MODES,
  COGNITIVE_MODES_ORDER,
  PULSE_BANDS_ORDER,
  PULSE_BAND_META,
  SOUND_COMPOSITION_PRESETS,
  VIEW_MODE_TO_COGNITIVE_MODE,
  findSoundCompositionPreset,
  generateSpectralNoiseChannel,
  sanitizeLayerMix,
  toneWarmthToCutoffHz,
} from './soundscapePresets';
import {
  ATTENTION_SOUNDSCAPES_PLUGIN_ID,
  attentionSoundscapeStore,
  formatFocusCountdown,
  getActiveSoundscapeEngine,
  getSpotlightLensRevision,
  pauseAttentionSoundscape,
  replaceSoundscapeEngineForTests,
  resetMixToActivePreset,
  selectCognitiveAttentionMode,
  selectSoundCompositionPreset,
  setAttentionMasterVolume,
  setAttentionMixerExpanded,
  setAttentionSpotlightEnabled,
  setAutoAdaptToViewMode,
  setCoupleSpotlightWithAudio,
  setEntrainmentDeliveryMode,
  setFocusTimerDuration,
  setHoverPeekEnabled,
  setSpotlightIntensity,
  setSpotlightScope,
  setSpotlightTargetMode,
  startAttentionSoundscape,
  syncAttentionModeWithWorkspaceView,
  toggleAttentionSoundscape,
  toggleAttentionSpotlight,
  updateAttentionLayerMix,
  useAttentionSoundscapeState,
} from './soundscapeStore';
import type {
  AttentionFocusDocData,
  AttentionSoundscapeState,
  CognitiveAttentionModeId,
  CognitiveModeDescriptor,
  CognitiveVisualOpticsProfile,
  EntrainmentDeliveryMode,
  FocusTimerDurationMinutes,
  PsychoacousticPulseBandId,
  PulseBandDescriptor,
  SoundCompositionCategory,
  SoundCompositionPreset,
  SoundscapeLayerMix,
  SpectralNoiseColor,
  SpotlightSubtreeScope,
  SpotlightTargetMode,
} from './soundscapeTypes';
import {
  AttentionNodeInspectorSection,
  AttentionNodePopupStrip,
  AttentionSpotlightHudOverlay,
  AttentionSpotlightWorldUnderlay,
  SpotlightLensGlyph,
} from './ui/AttentionCanvasLayers';
import {
  AttentionHomeControl,
  AttentionFastCaptureDockChip,
  AttentionToolbarControl,
  AttentionWaveGlyph,
} from './ui/AttentionSoundscapeControl';

const ReactiveAttentionQuickIcon: React.FC<{
  targetMode?: CognitiveAttentionModeId;
}> = ({ targetMode }) => {
  const state = useAttentionSoundscapeState();
  const mode = targetMode ?? state.activeMode;
  const active = targetMode
    ? state.isPlaying && state.activeMode === targetMode
    : state.isPlaying;
  return React.createElement(AttentionWaveGlyph, {
    size: 16,
    active,
    accentColor: COGNITIVE_ATTENTION_MODES[mode].accentColor,
  });
};

const ReactiveSpotlightQuickIcon: React.FC = () => {
  const state = useAttentionSoundscapeState();
  return React.createElement(SpotlightLensGlyph, {
    size: 16,
    active: state.spotlightEnabled,
    accentColor: COGNITIVE_ATTENTION_MODES[state.activeMode].accentColor,
  });
};

export {
  ATTENTION_FOCUS_DOC_NAMESPACE,
  ATTENTION_SOUNDSCAPES_PLUGIN_ID,
  AttentionFastCaptureDockChip,
  AttentionNodeInspectorSection,
  AttentionNodePopupStrip,
  AttentionSoundscapeAudioEngine,
  AttentionSpotlightHudOverlay,
  AttentionSpotlightWorldUnderlay,
  AttentionToolbarControl,
  AttentionWaveGlyph,
  COGNITIVE_ATTENTION_MODES,
  COGNITIVE_MODES_ORDER,
  COGNITIVE_VISUAL_OPTICS,
  PULSE_BANDS_ORDER,
  PULSE_BAND_META,
  SOUND_COMPOSITION_PRESETS,
  SpotlightLensGlyph,
  VIEW_MODE_TO_COGNITIVE_MODE,
  attentionSoundscapeStore,
  clearIntentionAnchors,
  computeEffectivePeripheralOpacity,
  findSoundCompositionPreset,
  formatFocusCountdown,
  generateSpectralNoiseChannel,
  getActiveSoundscapeEngine,
  getAttentionFocusDocData,
  getSpotlightLensRevision,
  getValidIntentionAnchorIds,
  isNodeIntentionAnchor,
  pauseAttentionSoundscape,
  replaceSoundscapeEngineForTests,
  resetMixToActivePreset,
  resolveCognitiveAttentionMask,
  resolveFocusRootIds,
  sanitizeLayerMix,
  selectCognitiveAttentionMode,
  selectSoundCompositionPreset,
  setAttentionMasterVolume,
  setAttentionMixerExpanded,
  setAttentionSpotlightEnabled,
  setAutoAdaptToViewMode,
  setCoupleSpotlightWithAudio,
  setEntrainmentDeliveryMode,
  setFocusTimerDuration,
  setHoverPeekEnabled,
  setIntentionAnchorNodes,
  setMapIntentionNote,
  setSpotlightIntensity,
  setSpotlightScope,
  setSpotlightTargetMode,
  startAttentionSoundscape,
  syncAttentionModeWithWorkspaceView,
  toggleAttentionSoundscape,
  toggleAttentionSpotlight,
  toggleIntentionAnchorNodes,
  toneWarmthToCutoffHz,
  updateAttentionLayerMix,
  useAttentionSoundscapeState,
  type AttentionFocusDocData,
  type AttentionSoundscapeState,
  type CognitiveAttentionModeId,
  type CognitiveModeDescriptor,
  type CognitiveVisualOpticsProfile,
  type EntrainmentDeliveryMode,
  type FocusTimerDurationMinutes,
  type PsychoacousticPulseBandId,
  type PulseBandDescriptor,
  type SoundCompositionCategory,
  type SoundCompositionPreset,
  type SoundscapeLayerMix,
  type SpectralNoiseColor,
  type SpotlightSubtreeScope,
  type SpotlightTargetMode,
};

export const attentionSoundscapesPlugin: MindMapixPlugin = {
  id: ATTENTION_SOUNDSCAPES_PLUGIN_ID,
  name: 'Attention & Psychoacoustic Soundscapes',
  version: '1.1.0',
  license: 'Apache-2.0',
  description:
    'Гибкая работа с вниманием: визуальная фокусировка на холсте (Spotlight / приглушение периферии вокруг активного поддерева или Якоря намерения) в связке с 4 когнитивными звуковыми режимами (белый, розовый, коричневый шум и нейро-ритмы).',
  enabledByDefault: true,
  toolbarControls: [
    {
      id: 'attention-soundscapes-header',
      renderHome: ({ shorePhase }) => React.createElement(AttentionHomeControl, { shorePhase }),
      placement: 'header-lens',
      render: ({ doc, editor, isDark }) =>
        React.createElement(AttentionToolbarControl, { doc, editor, isDark }),
    },
  ],
  attentionLenses: [
    {
      id: 'attention-cognitive-spotlight-lens',
      priority: 100,
      subscribe: (listener) => attentionSoundscapeStore.subscribe(listener),
      getRevision: () => getSpotlightLensRevision(),
      resolveAttentionMask: (ctx) => {
        const s = attentionSoundscapeStore.state;
        return resolveCognitiveAttentionMask({
          ...ctx,
          spotlightEnabled: s.spotlightEnabled,
          cognitiveMode: s.activeMode,
          targetMode: s.spotlightTargetMode,
          scope: s.spotlightScope,
          intensity: s.spotlightIntensity,
          hoverPeekEnabled: s.hoverPeekEnabled,
        });
      },
    },
  ],
  canvasOverlays: [
    {
      id: 'attention-spotlight-canvas-layers',
      renderWorldUnderlay: ({ doc, editor, isDark }) =>
        React.createElement(AttentionSpotlightWorldUnderlay, { doc, editor, isDark }),
      renderHudOverlay: ({ doc, editor, isDark }) =>
        React.createElement(AttentionSpotlightHudOverlay, { doc, editor, isDark }),
    },
  ],
  inspectorSections: [
    {
      id: 'attention-focus-inspector-section',
      renderNodePopupStrip: ({ doc, editor, node, onClosePopup }) =>
        React.createElement(AttentionNodePopupStrip, {
          doc,
          editor,
          node,
          onClosePopup,
        }),
      nodeTab: 'thinking',
      renderNodeSection: ({ doc, editor, isDark, node, selectedNodeIds }) =>
        React.createElement(AttentionNodeInspectorSection, {
          doc,
          editor,
          isDark,
          node,
          selectedNodeIds,
        }),
    },
  ],
  outlineFilters: [
    {
      id: 'attention-intention-outline-filter',
      getFilterChips: (doc) => {
        const anchors = getValidIntentionAnchorIds(doc);
        if (anchors.length === 0) return [];
        const subtreeSet = new Set<string>();
        for (const aid of anchors) {
          for (const sid of getSubtreeIds(doc, aid, true)) {
            subtreeSet.add(sid);
          }
        }
        const modeColor =
          COGNITIVE_ATTENTION_MODES[attentionSoundscapeStore.state.activeMode].accentColor;
        return [
          {
            id: 'attention-intention-subtree',
            label: `🎯 Намерение (${anchors.length})`,
            activeColor: modeColor,
            matchesNode: (_d, node) => subtreeSet.has(node.id),
          },
        ];
      },
    },
  ],
  fastCaptureAddons: [
    {
      id: 'attention-soundscapes-fast-capture-chip',
      renderDockControl: () => React.createElement(AttentionFastCaptureDockChip),
    },
  ],
  quickActions: [
    {
      id: 'attention-spotlight-toggle',
      label: 'Визуальный луч (Spotlight)',
      category: 'Внимание и звук',
      shortcut: '⌥F',
      renderIcon: () => React.createElement(ReactiveSpotlightQuickIcon),
      isActive: () => attentionSoundscapeStore.state.spotlightEnabled,
      run: () => {
        toggleAttentionSpotlight();
      },
    },
    {
      id: 'attention-intention-anchor-toggle',
      label: 'Якорь намерения карты',
      category: 'Внимание и звук',
      shortcut: '⌥⇧F',
      whenHint: 'Когда выделена хотя бы одна ветвь',
      renderIcon: () => React.createElement(Target, { size: 16, color: '#0284c7' }),
      isApplicable: (_doc, selectedNodeIds) => selectedNodeIds.length > 0,
      isActive: (doc, selectedNodeIds = []) =>
        selectedNodeIds.length > 0 &&
        selectedNodeIds.every((id) => isNodeIntentionAnchor(doc, id)),
      run: ({ editor, selectedNodeIds }) => {
        if (selectedNodeIds.length === 0) return;
        const added = toggleIntentionAnchorNodes(editor, selectedNodeIds);
        if (added && !attentionSoundscapeStore.state.spotlightEnabled) {
          setAttentionSpotlightEnabled(true);
        }
      },
    },
    {
      id: 'attention-sound-toggle',
      label: 'Звуковая среда (Вкл / Пауза)',
      category: 'Внимание и звук',
      renderIcon: () => React.createElement(ReactiveAttentionQuickIcon),
      isActive: () => attentionSoundscapeStore.state.isPlaying,
      run: () => {
        toggleAttentionSoundscape();
      },
    },
    ...COGNITIVE_MODES_ORDER.map((modeId) => {
      const meta = COGNITIVE_ATTENTION_MODES[modeId];
      return {
        id: `attention-mode-${modeId}`,
        label: `Звук: ${meta.label}`,
        category: 'Внимание и звук',
        renderIcon: () =>
          React.createElement(ReactiveAttentionQuickIcon, { targetMode: modeId }),
        isActive: () =>
          attentionSoundscapeStore.state.isPlaying &&
          attentionSoundscapeStore.state.activeMode === modeId,
        run: () => {
          const cur = attentionSoundscapeStore.state;
          if (cur.isPlaying && cur.activeMode === modeId) {
            pauseAttentionSoundscape();
          } else {
            selectCognitiveAttentionMode(modeId, { autoPlay: true });
          }
        },
      };
    }),
  ],
};
