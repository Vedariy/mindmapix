// SPDX-License-Identifier: Apache-2.0

import { Compass, Flame } from 'lucide-react';
import React from 'react';
import { AqalHintArt } from './AqalHintArt';
import type { MindMapixPlugin, OutlineFilterChip } from '../../core/plugins/types';
import {
  AQAL_NAMESPACE,
  AQAL_QUADRANTS_ORDER,
  AQAL_QUADRANT_META,
  type AqalNodeMeta,
  computeAqalBalanceMetrics,
  getAqalDocMeta,
  getAqalNodeMeta,
  isNodeHotSpot,
  isRelHotSpot,
  resolveNodeEffectiveQuadrant,
  toggleAqalWorkspaceMode,
} from './aqalModel';
import {
  createAqalThinkingMapBundle,
  createAqalThinkingMapDocument,
} from './aqalThinkingMap';
import { createAqalWorkspaceTemplateBundle } from './aqalWorkspaceTemplate';
import { buildContextualCentaurPrompt } from './centaurPromptBuilder';
import {
  AQAL_PRACTICE_CATALOG,
  applyPracticeToNode,
  ensurePracticeFileAttached,
  getPracticeById,
  spawnPolaritySynthesisNode,
} from './practiceRegistry';
import { AqalBalanceRadarHud } from './ui/AqalBalanceRadarHud';
import { AqalCompassUnderlay } from './ui/AqalCompassUnderlay';
import {
  AqalFastCaptureDockAddon,
  AqalNodeInspectorSection,
  AqalPopupStrip,
  AqalRelationshipInspectorSection,
  AqalToolbarControl,
} from './ui/AqalControls';

export {
  AQAL_PRACTICE_CATALOG,
  AQAL_QUADRANT_META,
  applyPracticeToNode,
  buildContextualCentaurPrompt,
  computeAqalBalanceMetrics,
  createAqalThinkingMapBundle,
  createAqalThinkingMapDocument,
  createAqalWorkspaceTemplateBundle,
  ensurePracticeFileAttached,
  getPracticeById,
  resolveNodeEffectiveQuadrant,
  spawnPolaritySynthesisNode,
  toggleAqalWorkspaceMode,
};

export const aqalMethodologyPlugin: MindMapixPlugin = {
  id: 'aqal-methodology',
  name: 'AQAL 2.0 Integral Methodology & Workspace',
  version: '2.0.0',
  license: 'Apache-2.0',
  description:
    'Интегральный рабочий режим майндмаппинга: 4-квадрантный компас Уилбера, радар слепых пятен, маршрутизатор Cynefin, 63 активных практикума с Кентавр-промптами и диалектический синтез полярностей.',
  enabledByDefault: true,
  templates: [
    {
      id: 'aqal-canvas',
      label: 'Разобрать задачу',
      badge: 'AQAL · «Кентавр» и 4 квадранта',
      guideTitle: 'AQAL · Пять шагов «Кентавра»',
      guideMarkdown: getPracticeById('center-centaur-protocol')?.markdownContent,
      recommendedTrackId: 'aqal-2min',
      accentColor: '#7c3aed',
      icon: 'sparkles',
      emoji: '🧭',
      category: 'problem-and-conflict',
      complexity: 'professional',
      audienceLabel: 'Системный разбор · 15 мин',
      initialViewMode: 'organic',
      preserveTemplateTheme: true,
      createBundle: createAqalWorkspaceTemplateBundle,
    },
    {
      id: 'aqal-organic',
      aliases: ['aqal'],
      label: 'Атлас методик мышления',
      badge: 'AQAL 2.0 · 63 практики и Event Storming',
      accentColor: '#6e2585',
      icon: 'compass',
      emoji: '🏛️',
      category: 'science-and-invention',
      complexity: 'research',
      audienceLabel: 'ВУЗ, R&D и стратегия',
      initialViewMode: 'organic',
      preserveTemplateTheme: true,
      createBundle: createAqalThinkingMapBundle,
    },
    {
      id: 'aqal-radial',
      label: 'Колесо уровней 360°',
      badge: 'AQAL 2.0 Radial · сектора и кольца',
      accentColor: '#0088ce',
      icon: 'disc',
      emoji: '🌐',
      category: 'science-and-invention',
      complexity: 'research',
      audienceLabel: 'Панорама 360° · 63 практики',
      initialViewMode: 'radial',
      preserveTemplateTheme: true,
      createBundle: createAqalThinkingMapBundle,
    },
  ],
  onboardingTracks: [
    {
      id: 'aqal-2min',
      guideTemplateId: 'aqal-canvas',
      title: 'Разбор без слепых пятен (AQAL за 2 минуты)',
      subtitle: '4 квадранта (Я · Мы · Оно · Они), радар баланса и 63 практики',
      emoji: '🧭',
      estimatedDurationLabel: '2 мин',
      order: 40,
      steps: [
        {
          id: 'enable-aqal-optic',
          title: '1. Включите интегральную оптику AQAL',
          instruction:
            'В меню «Оптика» сверху выберите AQAL. На вашей карте появятся четыре сектора и радар. Загружать шаблон не нужно.',
          beacon: 'optics-trigger',
          isCompleted: ({ doc }) => Boolean(getAqalDocMeta(doc).enabled),
        },
        {
          id: 'balance-two-quadrants',
          title: '2. Заполните хотя бы 2 разных квадранта',
          instruction:
            'Кликните по пустому сектору на Радаре баланса слева внизу → «+ Ветка» (или перетащите ветки в разные углы компаса Я / Мы / Оно / Они).',
          isCompleted: ({ doc, editingNodeId }) => {
            if (!getAqalDocMeta(doc).enabled || editingNodeId !== null) return false;
            const metrics = computeAqalBalanceMetrics(doc);
            const populated = AQAL_QUADRANTS_ORDER.filter(
              (q) => (metrics.byQuadrant[q]?.nodeCount ?? 0) > 0,
            ).length;
            return populated >= 2;
          },
        },
        {
          id: 'open-practice-or-guide',
          title: '3. Откройте шпаргалку AQAL',
          instruction:
            'Нажмите Alt+G или «Показать где». В карточке «Разобрать задачу» нажмите «Шпаргалка сбоку». Пять шагов «Кентавра» откроются рядом с вашей картой. Создавать новую карту не нужно.',
          beacon: 'guides-menu',
          isCompleted: ({ splitPreviewFile }) =>
            splitPreviewFile?.assetId === 'virtual-guide-aqal-canvas' ||
            AQAL_PRACTICE_CATALOG.some((practice) => practice.fileName === splitPreviewFile?.name),
        },
      ],
    },
  ],
  toolbarControls: [
    {
      id: 'aqal-toolbar-toggle',
      placement: 'epistemic-optic',
      opticMeta: {
        shortLabel: 'AQAL',
        hint: {
          question: 'Что мы упустили?',
          explanation: 'Сетка и радар помогают посмотреть на тему с четырёх сторон. Например, вы уже изучили цены и правила въезда. А куда хотят поехать дети?',
          art: React.createElement(AqalHintArt),
        },
        title: 'AQAL 2.0 · Интегральный компас и Cynefin',
        description:
          'Сверьте личные желания, факты, общие планы и внешние условия.',
        accentColor: '#7c3aed',
        isActive: (doc) => Boolean(getAqalDocMeta(doc).enabled),
        onToggle: ({ editor }) => toggleAqalWorkspaceMode(editor),
      },
      render: ({ doc, editor }) => React.createElement(AqalToolbarControl, { doc, editor }),
    },
  ],
  canvasOverlays: [
    {
      id: 'aqal-compass-and-radar',
      renderWorldUnderlay: ({ doc, isDark, zoom }) =>
        React.createElement(AqalCompassUnderlay, { doc, isDark, zoom }),
      renderHudOverlay: ({ doc, editor, isDark, onOpenAttachedFiles }) =>
        React.createElement(AqalBalanceRadarHud, {
          doc,
          editor,
          isDark,
          onOpenAttachedFiles,
        }),
    },
  ],
  inspectorSections: [
    {
      id: 'aqal-inspector-controls',
      nodeTab: 'thinking',
      renderNodeSection: ({
        doc,
        editor,
        isDark,
        node,
        selectedNodeIds,
        onOpenAttachedFiles,
      }) =>
        React.createElement(AqalNodeInspectorSection, {
          doc,
          editor,
          isDark,
          node,
          selectedNodeIds,
          onOpenAttachedFiles,
        }),
      renderRelationshipSection: ({ doc, editor, isDark, relationship, selectedRelIds }) =>
        React.createElement(AqalRelationshipInspectorSection, {
          doc,
          editor,
          isDark,
          relationship,
          selectedRelIds,
        }),
      renderNodePopupStrip: ({
        doc,
        editor,
        isDark,
        node,
        onClosePopup,
        onOpenAttachedFiles,
      }) =>
        React.createElement(AqalPopupStrip, {
          doc,
          editor,
          isDark,
          node,
          onClosePopup,
          onOpenAttachedFiles,
        }),
    },
  ],
  outlineFilters: [
    {
      id: 'aqal-outline-filters',
      getFilterChips: (doc) => {
        const meta = getAqalDocMeta(doc);
        const report = computeAqalBalanceMetrics(doc);
        if (!meta.enabled && report.totalHotSpots === 0) return [];

        const chips: OutlineFilterChip[] = [];
        if (meta.enabled || report.totalHotSpots > 0) {
          chips.push({
            id: 'aqal-hotspots',
            label: `🔥 Hot Spots (${report.totalHotSpots})`,
            activeColor: '#dc2626',
            matchesNode: (_d, n) => isNodeHotSpot(n),
            matchesRelationship: (_d, r) => isRelHotSpot(r),
          });
        }
        if (meta.enabled) {
          for (const q of AQAL_QUADRANTS_ORDER) {
            const qm = AQAL_QUADRANT_META[q];
            chips.push({
              id: `aqal-q-${q}`,
              label: `${q.toUpperCase()} (${report.byQuadrant[q].nodeCount})`,
              activeColor: qm.color,
              matchesNode: (d, n) => resolveNodeEffectiveQuadrant(d, n.id) === q,
              matchesRelationship: (d, r) =>
                resolveNodeEffectiveQuadrant(d, r.sourceNodeId) === q ||
                resolveNodeEffectiveQuadrant(d, r.targetNodeId) === q,
            });
          }
        }
        return chips;
      },
    },
  ],
  fastCaptureAddons: [
    {
      id: 'aqal-fast-capture-quadrants',
      renderDockControl: ({
        doc,
        editor,
        captureTargetId,
        setCaptureTargetId,
        focusInput,
      }) =>
        React.createElement(AqalFastCaptureDockAddon, {
          doc,
          editor,
          captureTargetId,
          setCaptureTargetId,
          focusInput,
        }),
    },
  ],
  quickActions: [
    {
      id: 'aqal-toggle',
      label: 'Компас AQAL',
      category: 'Плагины и методологии',
      renderIcon: () => React.createElement(Compass, { size: 16, color: '#7c3aed' }),
      isActive: (doc) => Boolean(getAqalDocMeta(doc).enabled),
      run: ({ editor }) => toggleAqalWorkspaceMode(editor),
    },
    {
      id: 'aqal-hotspot',
      label: 'Hot Spot 🔥',
      category: 'Плагины и методологии',
      whenHint: 'Появляется в режиме AQAL при выборе ветви (или на уже помеченном узле)',
      renderIcon: () => React.createElement(Flame, { size: 16, color: '#dc2626' }),
      isActive: (doc, selectedNodeIds = []) =>
        selectedNodeIds.length > 0 &&
        selectedNodeIds.every((id) => isNodeHotSpot(doc.nodes[id])),
      isApplicable: (doc, selectedNodeIds) => {
        if (selectedNodeIds.length === 0) return false;
        const anyAlreadyHot = selectedNodeIds.some((id) => isNodeHotSpot(doc.nodes[id]));
        if (anyAlreadyHot) return true;
        if (!getAqalDocMeta(doc).enabled) return false;
        return selectedNodeIds.some((id) => {
          const n = doc.nodes[id];
          return Boolean(n && n.kind !== 'central' && !n.locked);
        });
      },
      isDisabled: (_doc, selectedNodeIds) => selectedNodeIds.length === 0,
      run: ({ doc, editor, selectedNodeIds }) => {
        if (selectedNodeIds.length === 0) return;
        const anyNotHot = selectedNodeIds.some((id) => !isNodeHotSpot(doc.nodes[id]));
        editor.applyDocMutation('Маркер Hot Spot (🔥)', (draft) => {
          for (const id of selectedNodeIds) {
            const n = draft.nodes[id];
            if (!n || n.locked) continue;
            const prev = getAqalNodeMeta(n);
            n.pluginData = {
              ...(n.pluginData ?? {}),
              [AQAL_NAMESPACE]: { ...prev, hotSpot: anyNotHot } satisfies AqalNodeMeta,
            };
            const icons = new Set(n.attachments.icons ?? []);
            if (anyNotHot) icons.add('🔥');
            else icons.delete('🔥');
            n.attachments.icons = icons.size > 0 ? Array.from(icons) : undefined;
          }
        });
      },
    },
  ],
};
