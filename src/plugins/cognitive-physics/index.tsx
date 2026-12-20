// SPDX-License-Identifier: Apache-2.0

import { Activity, Scale, ShieldCheck } from 'lucide-react';
import { computeAssumptionStressTestImpact } from '../../core/model/cognitiveGrounding';
import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  GardenPulseAndNarrativeWorldOverlay,
  GardenPulseHudOverlay,
} from './ui/GardenPulseAndNarrativeOverlays';
import {
  CognitivePhysicsInspectorSection,
  CognitivePhysicsWorldOverlay,
  GroundingHudOverlay,
  getStressLensRevision,
  getStressLensSnapshot,
  subscribeStressLens,
} from './ui/GroundingAndForkOverlays';
import { GroundingHintArt, PulseHintArt, PolesHintArt } from './ui/OpticHintArt';
import { TensionPolesArena } from './ui/TensionPolesArena';

export const cognitivePhysicsPlugin: MindMapixPlugin = {
  id: 'cognitive-physics',
  name: 'Cognitive Physics: Grounding, Decision Forks & Tension Poles',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Оптика «Проверка опор» (Опора vs Допущение + стресс-тест «А если нет?»), капсулы развилок ⑂ [ А | Б | Сравнить ] и силовое поле компромиссов «⚖ Полюса».',
  enabledByDefault: true,
  toolbarControls: [
    {
      id: 'grounding-check-optic',
      placement: 'epistemic-optic',
      opticMeta: {
        shortLabel: 'Опоры',
        hint: {
          question: 'На что можно положиться?',
          explanation: 'Отметьте, что подтверждено, а что вы пока предполагаете. Выберите «А если нет?», чтобы увидеть, какие планы зависят от допущения.',
          art: <GroundingHintArt />,
        },
        title: 'Проверка опор · Факт vs Допущение',
        description:
          'Проверьте, что изменится, если предположение окажется неверным.',
        accentColor: '#10b981',
        icon: <ShieldCheck size={14} />,
        isActive: (_doc, editor) => Boolean(editor?.store.state.groundingOpticActive),
        onToggle: ({ editor }) => {
          const next = !editor.store.state.groundingOpticActive;
          editor.setGroundingOpticActive(next);
          if (next) {
            editor.setGardenPulseOpticActive(false);
            if (editor.store.state.activeProjectionOpticId === 'tension-poles') {
              editor.setActiveProjectionOptic(null);
            }
          }
        },
      },
      render: () => null,
    },
    {
      id: 'garden-pulse-optic',
      placement: 'epistemic-optic',
      opticMeta: {
        shortLabel: 'Пульс сада',
        hint: {
          question: 'Куда заглянуть сначала?',
          explanation: 'Вопросы и противоречия из глубины карты видны на главных ветвях. Здесь знак «?» на ветви поездки подсказывает, что вопрос с ночлегом ещё открыт.',
          art: <PulseHintArt />,
        },
        title: 'Пульс сада · Восходящий тепловизор и дрейф тезиса',
        description:
          'Найдите вопросы и противоречия на свёрнутых ветвях.',
        accentColor: '#f59e0b',
        icon: <Activity size={14} />,
        isActive: (_doc, editor) => Boolean(editor?.store.state.gardenPulseOpticActive),
        onToggle: ({ editor }) => {
          const next = !editor.store.state.gardenPulseOpticActive;
          editor.setGardenPulseOpticActive(next);
          if (next) {
            editor.setGroundingOpticActive(false);
            if (editor.store.state.activeProjectionOpticId === 'tension-poles') {
              editor.setActiveProjectionOptic(null);
            }
          }
        },
      },
      render: () => null,
    },
    {
      id: 'tension-poles-optic',
      placement: 'epistemic-optic',
      opticMeta: {
        shortLabel: '⚖ Полюса',
        hint: {
          question: 'Чем придётся поступиться?',
          explanation: 'Задайте два приоритета и оцените варианты по каждому. Например, поезд дешевле, а самолёт быстрее. Что важнее в этой поездке?',
          art: <PolesHintArt />,
        },
        title: '⚖ Полюса · Силовое поле компромиссов',
        description:
          'Сравните варианты по конкурирующим приоритетам.',
        accentColor: '#d97706',
        icon: <Scale size={14} />,
        isActive: (_doc, editor) =>
          editor?.store.state.activeProjectionOpticId === 'tension-poles',
        onToggle: ({ editor }) => {
          const isOpen = editor.store.state.activeProjectionOpticId === 'tension-poles';
          editor.setActiveProjectionOptic(isOpen ? null : 'tension-poles');
        },
        renderProjectionStage: (ctx) => <TensionPolesArena {...ctx} />,
      },
      render: () => null,
    },
  ],
  attentionLenses: [
    {
      id: 'assumption-stress-test-lens',
      priority: 120,
      subscribe: subscribeStressLens,
      getRevision: getStressLensRevision,
      resolveAttentionMask: ({ doc }) => {
        const snap = getStressLensSnapshot();
        if (!snap.testedNodeId || snap.docId !== doc.id) return null;
        const impact = computeAssumptionStressTestImpact(
          doc,
          snap.testedNodeId,
          snap.localPreviewVariantByNodeId,
        );
        if (!impact) return null;
        const affectedSet = new Set(impact.affectedNodeIds);
        const affectedRelSet = new Set(impact.affectedRelationshipIds);
        const peripheralOpacity = 0.22;
        return {
          profileId: 'assumption-stress-test',
          accentColor: '#ef4444',
          peripheralOpacity,
          anchorNodeIds: new Set([impact.testedNodeId]),
          focusRootIds: affectedSet,
          getNodeOpacity: (nodeId) =>
            nodeId === impact.testedNodeId
              ? 1
              : affectedSet.has(nodeId)
                ? 0.94
                : peripheralOpacity,
          getBranchOpacity: (nodeId) =>
            affectedSet.has(nodeId) ? 0.94 : peripheralOpacity,
          getRelationshipOpacity: (rel) =>
            affectedRelSet.has(rel.id) ? 0.98 : peripheralOpacity * 0.75,
          getBoundaryOpacity: (nodeId) =>
            affectedSet.has(nodeId) ? 0.9 : peripheralOpacity * 0.75,
        };
      },
    },
  ],
  canvasOverlays: [
    {
      id: 'cognitive-physics-canvas-overlay',
      renderWorldOverlay: (ctx) => (
        <>
          <GardenPulseAndNarrativeWorldOverlay {...ctx} />
          <CognitivePhysicsWorldOverlay {...ctx} />
        </>
      ),
      renderHudOverlay: (ctx) => (
        <>
          <GroundingHudOverlay {...ctx} />
          <GardenPulseHudOverlay {...ctx} />
        </>
      ),
    },
  ],
  inspectorSections: [
    {
      id: 'cognitive-physics-inspector',
      nodeTab: 'thinking',
      renderNodeSection: (ctx) => <CognitivePhysicsInspectorSection {...ctx} />,
    },
  ],
};
