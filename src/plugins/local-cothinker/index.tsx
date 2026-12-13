// SPDX-License-Identifier: Apache-2.0

import { splitSpeechTranscriptIntoAtomicSeeds } from '../../core/model/horizon';
import type { MindMapixPlugin } from '../../core/plugins/types';
import { LocalAiSettingsCard } from './LocalAiSettingsCard';
import {
  converseLocalCoThinkerField,
  invokeLocalCoThinkerField,
  isLocalCoThinkerConfigured,
  projectLocalHorizonToContext,
  suggestLocalHorizonContexts,
} from './localLlmClient';

export * from './loopbackGuard';
export * from './localLlmClient';

export const localCoThinkerPlugin: MindMapixPlugin = {
  id: 'local-cothinker',
  name: 'Local Loopback Co-Thinker (Ollama / LM Studio)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Офлайн-контур локального сомыслителя строго на localhost / 127.0.0.1 (Ollama, LM Studio, llama.cpp) без передачи данных карты во внешнюю сеть.',
  enabledByDefault: true,
  coThinkingAgents: [
    {
      id: 'local-loopback-cothinker',
      label: 'Локальный контур (Ollama / LM Studio)',
      locality: 'loopback',
      isConfigured: () => isLocalCoThinkerConfigured(),
      supportedArchetypes: [
        'synthesizer',
        'optic-holder',
        'source-scout',
        'horizon-projector',
      ],
      invokeOnField: (req) => invokeLocalCoThinkerField(req),
      converseOnField: (req) => converseLocalCoThinkerField(req),
    },
  ],
  voiceTranscribers: [
    {
      id: 'local-loopback-voice',
      label: 'Локальная огранка потока речи (localhost)',
      locality: 'loopback',
      isConfigured: () => isLocalCoThinkerConfigured(),
      acceptsAudioBytes: false,
      transcribeAndAtomize: async (req) => {
        const raw = (req.rawTranscript ?? '').trim();
        if (!raw) return { transcript: '', seeds: [] };
        const proposals = await invokeLocalCoThinkerField({
          doc: req.doc,
          archetype: 'synthesizer',
          focusNodeIds: req.targetNodeId ? [req.targetNodeId] : [],
          fieldPhase: 'divergence',
          intent: 'voice-stream-atomize',
          promptNote: raw,
          stylePolicy: {
            language: req.language ?? 'auto',
            density: 'concise',
          },
          signal: req.signal,
        });
        const seeds =
          proposals.length > 0
            ? proposals.map((p) => ({ id: p.id, text: p.title }))
            : splitSpeechTranscriptIntoAtomicSeeds(raw).map((text) => ({ text }));
        return {
          transcript: raw,
          seeds,
        };
      },
    },
  ],
  horizonProjectors: [
    {
      id: 'local-loopback-horizon',
      label: 'Локальный проектор Горизонта (localhost)',
      suggestContextSurfaces: ({ doc, focusNodeIds, signal }) =>
        suggestLocalHorizonContexts(doc, focusNodeIds, signal),
      projectKnowledgeToContext: ({ doc, targetContext, focusNodeIds, signal }) =>
        projectLocalHorizonToContext({ doc, targetContext, focusNodeIds, signal }),
    },
  ],
  settingsSections: [
    {
      id: 'local-cothinker-settings',
      title: 'Локальный контур (localhost)',
      placement: 'intelligence',
      order: 30,
      render: () => <LocalAiSettingsCard />,
    },
  ],
};
