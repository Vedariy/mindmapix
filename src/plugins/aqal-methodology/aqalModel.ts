// SPDX-License-Identifier: Apache-2.0

import { resolveCartesianQuadrant } from '../../core/layout/smartLayout';
import type {
  MapDocument,
  MindNode,
  QuadrantSlot,
  Relationship,
  RelationshipArrowEnds,
  RelationshipLineStyle,
} from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';

export const AQAL_NAMESPACE = 'aqal';

export type AqalQuadrantId = 'ul' | 'ur' | 'lr' | 'll';

export type CynefinDomainId = 'clear' | 'complicated' | 'complex' | 'chaotic' | 'aporetic';

export type AqalSemanticRelKind =
  | 'reinforcing'
  | 'balancing'
  | 'polarity'
  | 'bridge'
  | 'hotspot';

export interface AqalDocMeta {
  enabled?: boolean;
  showCompass?: boolean;
  showRadar?: boolean;
  cynefinDomain?: CynefinDomainId;
}

export interface AqalNodeMeta {
  quadrant?: AqalQuadrantId;
  hotSpot?: boolean;
  appliedPracticeIds?: string[];
}

export interface AqalRelMeta {
  semanticKind?: AqalSemanticRelKind;
  hotSpot?: boolean;
}

export interface QuadrantDescriptor {
  id: AqalQuadrantId;
  code: string;
  shortTitle: string;
  fullTitle: string;
  axesLabel: string;
  color: string;
  cartesianSlot: QuadrantSlot;
  guidingQuestions: [string, string, string];
  featuredPracticeIds: string[];
}

export const AQAL_QUADRANTS_ORDER: AqalQuadrantId[] = ['ul', 'ur', 'lr', 'll'];

export const AQAL_QUADRANT_META: Record<AqalQuadrantId, QuadrantDescriptor> = {
  ul: {
    id: 'ul',
    code: 'UL «Я»',
    shortTitle: 'Сознание и состояние',
    fullTitle: '1. UL «Я» · Внутреннее Индивидуальное',
    axesLabel: 'Внутреннее × Индивидуальное',
    color: '#6e2585',
    cartesianSlot: 'nw',
    guidingQuestions: [
      'Какое моё истинное намерение, страх или эмоциональная защита («Тень») здесь работает?',
      'Где я путаю сырой факт со своей интерпретацией («Лестница умозаключений»)?',
      'Не застрял ли я в ложной бинарности «или / или» вместо полярности?',
    ],
    featuredPracticeIds: [
      'ul-shadow-321',
      'ul-polarity-thinking',
      'ul-tetralemma',
      'ul-feynman-metacognition',
      'ul-focusing-enactivism',
    ],
  },
  ur: {
    id: 'ur',
    code: 'UR «ОНО»',
    shortTitle: 'Логика и факты',
    fullTitle: '2. UR «ОНО» · Внешнее Индивидуальное',
    axesLabel: 'Внешнее × Индивидуальное',
    color: '#0088ce',
    cartesianSlot: 'ne',
    guidingQuestions: [
      'Какие измеримые факты, базовые частоты и первые принципы подтверждают гипотезу?',
      'Что гарантированно приведёт этот план к провалу (Pre-mortem / Инверсия)?',
      'Какой эксперимент способен быстро опровергнуть моё любимое решение?',
    ],
    featuredPracticeIds: [
      'ur-minto-mece',
      'ur-inversion-premortem',
      'ur-first-principles',
      'ur-bayesian-superforecasting',
      'ur-ach-red-teaming',
    ],
  },
  lr: {
    id: 'lr',
    code: 'LR «ОНИ»',
    shortTitle: 'Системы и среда',
    fullTitle: '3. LR «ОНИ» · Внешнее Коллективное',
    axesLabel: 'Внешнее × Коллективное',
    color: '#00af3f',
    cartesianSlot: 'se',
    guidingQuestions: [
      'Где единственное «узкое горлышко» (TOC) и главные границы контекстов (DDD)?',
      'Какие петли обратной связи и эффекты 2–3 порядка возникнут через полгода?',
      'Какие компоненты нужно строить самим, а какие уже стали коммодити (Wardley)?',
    ],
    featuredPracticeIds: [
      'lr-toc',
      'lr-ddd-context-mapping',
      'lr-systems-cld-meadows',
      'lr-triz-ikr',
      'lr-wardley-mapping',
    ],
  },
  ll: {
    id: 'll',
    code: 'LL «МЫ»',
    shortTitle: 'Культура и смыслы',
    fullTitle: '4. LL «МЫ» · Внутреннее Коллективное',
    axesLabel: 'Внутреннее × Коллективное',
    color: '#ff6e00',
    cartesianSlot: 'sw',
    guidingQuestions: [
      'Кто ключевые акторы и где между ними «горячие точки» конфликта словарей?',
      'На какую реальную «работу» (JTBD) люди нанимают это решение?',
      'Из каких ценностных картин мира говорят стороны и как перевести смысл на их язык?',
    ],
    featuredPracticeIds: [
      'll-event-storming',
      'll-design-thinking-jtbd',
      'll-steelmanning-nvc',
      'll-spiral-dynamics',
      'll-impact-story-example',
    ],
  },
};

export interface CynefinDescriptor {
  id: CynefinDomainId;
  label: string;
  shortBadge: string;
  color: string;
  primaryRisk: string;
  actionProtocol: string;
  recommendedPracticeIds: string[];
}

export const CYNEFIN_DOMAINS_ORDER: CynefinDomainId[] = [
  'clear',
  'complicated',
  'complex',
  'chaotic',
  'aporetic',
];

export const CYNEFIN_DOMAIN_META: Record<CynefinDomainId, CynefinDescriptor> = {
  clear: {
    id: 'clear',
    label: 'Явная (Clear)',
    shortBadge: 'Явная',
    color: '#0284c7',
    primaryRisk: 'Переусложнение очевидного и бюрократический паралич.',
    actionProtocol: 'Ощути → Классифицируй → Ответь (проверенный стандарт и чеклист).',
    recommendedPracticeIds: ['ur-minto-mece', 'ur-first-principles', 'ur-computational-thinking'],
  },
  complicated: {
    id: 'complicated',
    label: 'Запутанная (Complicated)',
    shortBadge: 'Запутанная',
    color: '#2563eb',
    primaryRisk: 'Слепое пятно узкого эксперта и групповое подтверждение любимой версии.',
    actionProtocol: 'Ощути → Проанализируй → Ответь (экспертный расчёт и фальсификация).',
    recommendedPracticeIds: [
      'ur-bayesian-superforecasting',
      'ur-ach-red-teaming',
      'lr-triz-ikr',
      'lr-toc',
      'lr-ddd-context-mapping',
      'lr-wardley-mapping',
    ],
  },
  complex: {
    id: 'complex',
    label: 'Сложная (Complex)',
    shortBadge: 'Сложная',
    color: '#7c3aed',
    primaryRisk: 'Иллюзия предсказуемости и жёсткий план вместо безопасных экспериментов.',
    actionProtocol: 'Зондируй (safe-to-fail) → Ощути → Ответь (эмерджентная практика).',
    recommendedPracticeIds: [
      'll-event-storming',
      'lr-systems-cld-meadows',
      'll-theory-u',
      'll-bohm-dialogue',
      'ur-inversion-premortem',
    ],
  },
  chaotic: {
    id: 'chaotic',
    label: 'Хаотичная (Chaotic)',
    shortBadge: 'Хаотичная',
    color: '#dc2626',
    primaryRisk: 'Паралич анализа или паника в момент пожара.',
    actionProtocol: 'Действуй (останови кровотечение) → Ощути → Переведи в Сложный домен.',
    recommendedPracticeIds: ['lr-ooda-loop', 'lr-antifragility', 'ul-epoche-mindfulness'],
  },
  aporetic: {
    id: 'aporetic',
    label: 'Тупик / Парадокс',
    shortBadge: 'Парадокс',
    color: '#c026d3',
    primaryRisk: 'Попытка «победить» один полюс неустранимой полярности или чужую ценность.',
    actionProtocol: 'Смени рамку: отдели Тень от фактов и удержи оба полюса до синтеза.',
    recommendedPracticeIds: [
      'ul-polarity-thinking',
      'ul-tetralemma',
      'ul-dialectics',
      'ul-shadow-321',
      'll-steelmanning-nvc',
      'll-spiral-dynamics',
    ],
  },
};

export interface SemanticRelPreset {
  kind: AqalSemanticRelKind;
  buttonLabel: string;
  defaultEdgeLabel: string;
  description: string;
  color: string;
  lineStyle: RelationshipLineStyle;
  arrowEnds: RelationshipArrowEnds;
  strokeWidth: number;
  icon: string;
}

export const SEMANTIC_REL_PRESETS: SemanticRelPreset[] = [
  {
    kind: 'reinforcing',
    buttonLabel: '➕ Петля (R)',
    defaultEdgeLabel: '+ Усиливает (R)',
    description: 'Усиливающая обратная связь: рост A разгоняет рост B.',
    color: '#00af3f',
    lineStyle: 'solid',
    arrowEnds: 'end',
    strokeWidth: 2.8,
    icon: '🔁',
  },
  {
    kind: 'balancing',
    buttonLabel: '➖ Петля (B)',
    defaultEdgeLabel: '− Стабилизирует (B)',
    description: 'Балансирующая обратная связь: рост A тормозит или стабилизирует B.',
    color: '#0088ce',
    lineStyle: 'dashed',
    arrowEnds: 'end',
    strokeWidth: 2.6,
    icon: '⚖️',
  },
  {
    kind: 'polarity',
    buttonLabel: '⚡ Полярность ↔',
    defaultEdgeLabel: '↔ Полярность / Противоречие',
    description: 'Два конфликтующих, но взаимозависимых полюса — точка для диалектического синтеза или ТРИЗ.',
    color: '#c50084',
    lineStyle: 'solid',
    arrowEnds: 'both',
    strokeWidth: 3,
    icon: '⚡',
  },
  {
    kind: 'bridge',
    buttonLabel: '🌉 Мост',
    defaultEdgeLabel: '→ Мост квадрантов',
    description: 'Трассировка смысла или доменного события в системный механизм (например, LL → LR).',
    color: '#ff6e00',
    lineStyle: 'dotted',
    arrowEnds: 'end',
    strokeWidth: 2.6,
    icon: '🌉',
  },
  {
    kind: 'hotspot',
    buttonLabel: '🔥 Hot Spot',
    defaultEdgeLabel: '🔥 Горячая точка / Конфликт',
    description: 'Несогласованный стык, конфликт терминов или зона высокой неопределённости.',
    color: '#dc2626',
    lineStyle: 'dashed',
    arrowEnds: 'both',
    strokeWidth: 3.2,
    icon: '🔥',
  },
];

export function slotToQuadrant(slot: QuadrantSlot): AqalQuadrantId {
  switch (slot) {
    case 'nw':
      return 'ul';
    case 'ne':
      return 'ur';
    case 'se':
      return 'lr';
    case 'sw':
      return 'll';
  }
}

export function quadrantToSlot(q: AqalQuadrantId): QuadrantSlot {
  return AQAL_QUADRANT_META[q]?.cartesianSlot ?? 'ne';
}

export function getAqalDocMeta(doc: MapDocument): AqalDocMeta {
  const raw = doc.pluginData?.[AQAL_NAMESPACE];
  if (!raw || typeof raw !== 'object') return {};
  const meta = raw as AqalDocMeta;
  if (meta.cynefinDomain && !(meta.cynefinDomain in CYNEFIN_DOMAIN_META)) {
    return { ...meta, cynefinDomain: undefined };
  }
  return meta;
}

export function getAqalNodeMeta(node: MindNode | undefined): AqalNodeMeta {
  const raw = node?.pluginData?.[AQAL_NAMESPACE];
  if (!raw || typeof raw !== 'object') return {};
  const meta = raw as AqalNodeMeta;
  if (meta.quadrant && !(meta.quadrant in AQAL_QUADRANT_META)) {
    return { ...meta, quadrant: undefined };
  }
  return meta;
}

export function getAqalRelMeta(rel: Relationship | undefined): AqalRelMeta {
  const raw = rel?.pluginData?.[AQAL_NAMESPACE];
  if (!raw || typeof raw !== 'object') return {};
  return raw as AqalRelMeta;
}

export function isNodeHotSpot(node: MindNode | undefined): boolean {
  if (!node) return false;
  if (getAqalNodeMeta(node).hotSpot) return true;
  return Boolean(node.attachments.icons?.includes('🔥'));
}

export function isRelHotSpot(rel: Relationship | undefined): boolean {
  if (!rel) return false;
  const meta = getAqalRelMeta(rel);
  if (meta.hotSpot || meta.semanticKind === 'hotspot') return true;
  return Boolean(rel.attachments?.icons?.includes('🔥'));
}

/**
 * Определяет эффективный квадрант AQAL для любого узла дерева:
 * 1) явный `pluginData.aqal.quadrant` самого узла или его предка 1-го уровня,
 * 2) декартов `quadrantSlot` ветки 1-го уровня,
 * 3) фактическое геометрическое положение ветки 1-го уровня относительно корня.
 */
export function resolveNodeEffectiveQuadrant(
  doc: MapDocument,
  nodeId: string,
): AqalQuadrantId | null {
  const start = doc.nodes[nodeId];
  if (!start || start.kind === 'central' || !start.parentId) return null;

  const ownExplicit = getAqalNodeMeta(start).quadrant;
  if (ownExplicit) return ownExplicit;

  let topBranch: MindNode = start;
  const visited = new Set<string>([start.id]);
  while (topBranch.parentId) {
    const parent = doc.nodes[topBranch.parentId];
    if (!parent || parent.kind === 'central' || visited.has(parent.id)) {
      break;
    }
    visited.add(parent.id);
    const parentExplicit = getAqalNodeMeta(parent).quadrant;
    if (parentExplicit) return parentExplicit;
    topBranch = parent;
  }

  const topExplicit = getAqalNodeMeta(topBranch).quadrant;
  if (topExplicit) return topExplicit;

  if (topBranch.geometry.quadrantSlot) {
    return slotToQuadrant(topBranch.geometry.quadrantSlot);
  }

  const root = topBranch.parentId ? doc.nodes[topBranch.parentId] : doc.nodes[doc.rootIds[0] ?? ''];
  if (!root) return null;
  return slotToQuadrant(resolveCartesianQuadrant(topBranch.geometry, root.geometry));
}

export interface QuadrantMetric {
  quadrant: AqalQuadrantId;
  nodeCount: number;
  maxDepth: number;
  hotSpotCount: number;
  share: number;
  isBlindSpot: boolean;
}

export interface AqalBalanceReport {
  totalQuadrantNodes: number;
  totalHotSpots: number;
  byQuadrant: Record<AqalQuadrantId, QuadrantMetric>;
  blindSpots: AqalQuadrantId[];
  dominantQuadrant: AqalQuadrantId | null;
}

export function computeAqalBalanceMetrics(doc: MapDocument): AqalBalanceReport {
  const counts: Record<AqalQuadrantId, number> = { ul: 0, ur: 0, lr: 0, ll: 0 };
  const depths: Record<AqalQuadrantId, number> = { ul: 0, ur: 0, lr: 0, ll: 0 };
  const hotSpots: Record<AqalQuadrantId, number> = { ul: 0, ur: 0, lr: 0, ll: 0 };

  let extraHotSpots = 0;

  const computeDepth = (node: MindNode): number => {
    let d = 0;
    let cur: MindNode | undefined = node;
    const seen = new Set<string>();
    while (cur?.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      d += 1;
      cur = doc.nodes[cur.parentId];
    }
    return d;
  };

  const mainRootId = doc.rootIds[0];
  const belongsToPrimaryRoot = (node: MindNode): boolean => {
    if (!mainRootId) return true;
    let cur: MindNode | undefined = node;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      if (cur.id === mainRootId) return true;
      seen.add(cur.id);
      cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
    }
    return false;
  };

  for (const node of Object.values(doc.nodes)) {
    const hot = isNodeHotSpot(node);
    if (node.kind === 'central') {
      if (hot) extraHotSpots += 1;
      continue;
    }
    if (!belongsToPrimaryRoot(node)) {
      if (hot) extraHotSpots += 1;
      continue;
    }
    const q = resolveNodeEffectiveQuadrant(doc, node.id);
    if (!q) {
      if (hot) extraHotSpots += 1;
      continue;
    }
    counts[q] += 1;
    const d = computeDepth(node);
    if (d > depths[q]) depths[q] = d;
    if (hot) hotSpots[q] += 1;
  }

  for (const rel of doc.relationships ?? []) {
    if (isRelHotSpot(rel)) {
      extraHotSpots += 1;
    }
  }

  const total = counts.ul + counts.ur + counts.lr + counts.ll;
  const maxCount = Math.max(counts.ul, counts.ur, counts.lr, counts.ll);

  const byQuadrant = {} as Record<AqalQuadrantId, QuadrantMetric>;
  const blindSpots: AqalQuadrantId[] = [];
  let dominantQuadrant: AqalQuadrantId | null = null;

  for (const q of AQAL_QUADRANTS_ORDER) {
    const c = counts[q];
    const share = total > 0 ? c / total : 0;
    const isBlindSpot =
      (total >= 4 && share < 0.12) || (maxCount >= 2 && c === 0);
    if (isBlindSpot) blindSpots.push(q);
    if (maxCount > 0 && c === maxCount && dominantQuadrant === null) {
      dominantQuadrant = q;
    }
    byQuadrant[q] = {
      quadrant: q,
      nodeCount: c,
      maxDepth: depths[q],
      hotSpotCount: hotSpots[q],
      share,
      isBlindSpot,
    };
  }

  const totalHotSpots =
    hotSpots.ul + hotSpots.ur + hotSpots.lr + hotSpots.ll + extraHotSpots;

  return {
    totalQuadrantNodes: total,
    totalHotSpots,
    byQuadrant,
    blindSpots,
    dominantQuadrant,
  };
}

/**
 * Включает или выключает рабочий режим AQAL Workspace на любой карте в одной Undo-транзакции.
 * При первом включении привязывает существующие ветки 1-го уровня к их текущим геометрическим квадрантам.
 */
export function toggleAqalWorkspaceMode(
  editor: EditorController,
  enable?: boolean,
): void {
  const currentMeta = getAqalDocMeta(editor.store.state.doc);
  const nextEnabled = enable ?? !currentMeta.enabled;

  editor.applyDocMutation(
    nextEnabled ? 'Включение режима AQAL-компаса' : 'Выключение режима AQAL-компаса',
    (draft) => {
      const prev = getAqalDocMeta(draft);
      draft.pluginData = {
        ...(draft.pluginData ?? {}),
        [AQAL_NAMESPACE]: {
          ...prev,
          enabled: nextEnabled,
          showCompass: nextEnabled ? (prev.showCompass ?? true) : prev.showCompass,
          showRadar: nextEnabled ? (prev.showRadar ?? true) : prev.showRadar,
          cynefinDomain: prev.cynefinDomain ?? 'complex',
        } satisfies AqalDocMeta,
      };

      if (nextEnabled) {
        const rootId = draft.rootIds[0];
        const root = rootId ? draft.nodes[rootId] : undefined;
        if (root) {
          for (const cid of root.childrenIds) {
            const child = draft.nodes[cid];
            if (!child || child.locked) continue;
            const nodeMeta = getAqalNodeMeta(child);
            const slot =
              child.geometry.quadrantSlot ??
              (nodeMeta.quadrant
                ? quadrantToSlot(nodeMeta.quadrant)
                : resolveCartesianQuadrant(child.geometry, root.geometry));
            child.geometry.quadrantSlot = slot;
            const q = nodeMeta.quadrant ?? slotToQuadrant(slot);
            child.pluginData = {
              ...(child.pluginData ?? {}),
              [AQAL_NAMESPACE]: {
                ...nodeMeta,
                quadrant: q,
              } satisfies AqalNodeMeta,
            };
          }
        }
      }
    },
  );
}
