// SPDX-License-Identifier: Apache-2.0

import type { FieldGhostProposal, MapDocument } from '../../core/model/types';
import type {
  OnboardingStepCheckContext,
  OnboardingTrackContribution,
} from '../../core/plugins/types';
import { coThinkingStudioStore } from '../../core/store/coThinkingStudioStore';
import { countDocAttachedFiles } from '../../core/store/onboardingStore';
import { getCollabSessionForDocId } from './collabSession';
import { contextualDialogueStore } from './contextualDialogueStore';
import { fastCaptureWave3Store, getVoiceStateForMap } from './fastCaptureWave3Store';

export const COTHINKING_CIRCLE_TRACK_ID = 'cothinking-circle-quest';
export const CENTAUR_DOCUMENTS_VOICE_TRACK_ID = 'centaur-documents-voice-artifacts';
export const STUDIO_LENSES_PRIVACY_TRACK_ID = 'studio-lenses-and-privacy';

function resolveLiveFieldMetrics(ctx: OnboardingStepCheckContext): {
  gladeCount: number;
  phase: 'convergence' | 'divergence';
  proposals: readonly FieldGhostProposal[];
} {
  if (ctx.collabSnapshot) {
    const gladeMap = ctx.collabSnapshot.fieldState?.glades;
    return {
      gladeCount: gladeMap ? Object.keys(gladeMap).length : 0,
      phase: ctx.collabSnapshot.fieldState?.phase ?? 'convergence',
      proposals: ctx.collabSnapshot.proposals ?? [],
    };
  }
  const session = getCollabSessionForDocId(ctx.doc.id);
  if (session) {
    const st = session.store.state;
    return {
      gladeCount: Object.keys(st.fieldState.glades).length,
      phase: st.fieldState.phase,
      proposals: st.proposals,
    };
  }
  return {
    gladeCount: 0,
    phase: 'convergence',
    proposals: [],
  };
}

function hasNodeWithDocumentAnchorOrSubmap(doc: MapDocument): boolean {
  return Object.values(doc.nodes).some((node) => {
    if (node.attachments.linkedMapId) return true;
    const pData = node.pluginData as Record<string, unknown> | undefined;
    return Boolean(pData && pData.sourceAnchor);
  });
}

export const COTHINKING_ONBOARDING_TRACKS: OnboardingTrackContribution[] = [
  {
    id: COTHINKING_CIRCLE_TRACK_ID,
    title: 'Круг со-мышления: Мы-Намерение, Поляна и Ростки',
    subtitle: 'Живой ритуал совместного и бережного мышления без ломки чужих веток',
    emoji: '⚭',
    estimatedDurationLabel: '2 мин',
    order: 50,
    steps: [
      {
        id: 'cothink-we-intention',
        title: '1. Соберите грань Мы-Намерения на Горизонте',
        instruction:
          'Откройте компас «✧ Горизонт» у названия карты, добавьте грань участника в призму «Мы-Намерения» (или обновите общее Намерение / нажмите «✦ Кристаллизовать»).',
        comfortInstruction:
          'Нажмите на значок компаса «✧» рядом с названием карты сверху и запишите свой главный вопрос или общую цель карты.',
        beacon: 'horizon-compass',
        isCompleted: ({ doc, baseline }) => {
          const facetCount = doc.meta.horizon?.facets?.length ?? 0;
          if (facetCount > baseline.initialHorizonFacetCount) return true;
          const curIntention = doc.meta.horizon?.intention?.trim() ?? '';
          return curIntention.length > 0 && curIntention !== baseline.initialHorizonIntention;
        },
      },
      {
        id: 'cothink-personal-glade',
        title: '2. Откройте Личную поляну (тихое расхождение)',
        instruction:
          'Нажмите орбиту «⚭ Круг» в правом верхнем углу и включите «Моя поляна» (или спринт «Поляны · 12м»), чтобы выгружать сырые мысли под мягкой завесой черновика без перебивания.',
        comfortInstruction:
          'Откройте кнопку «⚭ Круг» справа сверху и нажмите «Моя поляна» — появится спокойное место для ваших черновых мыслей.',
        beacon: 'presence-orbit',
        isCompleted: (ctx) => {
          const { gladeCount, phase } = resolveLiveFieldMetrics(ctx);
          return (
            gladeCount > ctx.baseline.initialPersonalGladeCount ||
            (phase === 'divergence' && ctx.baseline.initialFieldPhase !== 'divergence')
          );
        },
      },
      {
        id: 'cothink-ethereal-sprout',
        title: '3. Посейте бережный Эфирный побег',
        instruction:
          'На пульте ветки откройте «••• → 🌱 Предложить побег» (или вызовите «✦ Развернуть» у сомыслителя, либо поднимите цитату из документа «В побег»). Идея прорастёт в эфирном слое, не ломая граф!',
        comfortInstruction:
          'Нажмите серый кружок с тремя точками «•••» на ветке, выберите «Предложить побег», напишите идею и нажмите «Посеять».',
        beacon: 'gizmo-menu',
        isCompleted: (ctx) => {
          const { proposals } = resolveLiveFieldMetrics(ctx);
          return proposals.length > ctx.baseline.initialProposalCount;
        },
      },
      {
        id: 'cothink-edit-and-graft',
        title: '4. Ограните побег своими руками и привейте в карту',
        instruction:
          'На карточке Эфирного побега при желании отредактируйте формулировку карандашом («Edit-before-Graft») и нажмите «Привить» — побег станет полноправной веткой карты!',
        comfortInstruction:
          'На появившейся карточке побега нажмите зелёную кнопку «Привить», чтобы превратить предложенную мысль в настоящую ветку.',
        isCompleted: (ctx) => {
          if (ctx.editingNodeId !== null) return false;
          const { proposals } = resolveLiveFieldMetrics(ctx);
          const nodeGrew = Object.keys(ctx.doc.nodes).length > ctx.baseline.initialNodeCount;
          if (!nodeGrew) return false;
          if (ctx.baseline.initialProposalCount > 0) {
            return proposals.length < ctx.baseline.initialProposalCount;
          }
          return true;
        },
      },
    ],
  },
  {
    id: CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
    title: 'Первоисточники, Голос и Документ из ветви',
    subtitle: 'Голосовой посев без слов-паразитов, сборка RFC/Резюме и цитаты с якорем файла',
    emoji: '📄',
    estimatedDurationLabel: '2 мин',
    order: 60,
    steps: [
      {
        id: 'centaur-voice-or-capture',
        title: '1. Поток и голосовой посев в Пузырях',
        instruction:
          'Переключитесь сверху в режим «Пузыри», откройте «🎙 Голос» (наговорите или вставьте текст → «Нарезать» без слов-паразитов) либо выстрелите 2+ быстрых пузыря через Enter.',
        comfortInstruction:
          'Нажмите сверху по центру кнопку «Пузыри», затем нажмите «🎙 Голос» внизу (или просто введите пару коротких мыслей через Enter).',
        beacon: 'view-switcher',
        isCompleted: ({ doc, baseline, editingNodeId, visitedViewModes }) => {
          const inOrVisitedCapture =
            doc.settings.viewMode === 'capture' || visitedViewModes.has('capture');
          if (!inOrVisitedCapture) return false;
          const voice = getVoiceStateForMap(doc.id);
          const constellations =
            fastCaptureWave3Store.state.constellationsByMapId[doc.id] ?? [];
          if (voice.pendingSeeds.length > 0 || constellations.length > 0) {
            return true;
          }
          return (
            doc.settings.viewMode === 'capture' &&
            editingNodeId === null &&
            Object.keys(doc.nodes).length >= baseline.initialNodeCount + 2
          );
        },
      },
      {
        id: 'centaur-compile-branch-doc',
        title: '2. Соберите чистый документ из ветви',
        instruction:
          'Вернитесь в режим «Органика» или «Капсулы», откройте на ветке «••• → 📄 В документ», выберите формат (Резюме / RFC / ADR / План действий) и соберите его в Split-Screen.',
        comfortInstruction:
          'Вернитесь на карту («Органика»), нажмите серый кружок «•••» на ветке → «В документ» и нажмите кнопку сборки, чтобы получить готовый чистый текст справа.',
        beacon: 'gizmo-menu',
        isCompleted: ({ doc, baseline }) =>
          countDocAttachedFiles(doc) > baseline.initialAttachmentCount,
      },
      {
        id: 'centaur-lift-quote-anchor',
        title: '3. Поднимите цитату из документа сбоку в побег',
        instruction:
          'В открытом справа документе выделите любую фразу мышкой (или нажмите «+ Цитата») и кликните «В побег» — тезис ляжет на холст с точным якорем первоисточника (либо создайте «🗺 В подкарту»).',
        comfortInstruction:
          'Выделите мышкой важную строчку в тексте справа и нажмите кнопку «В побег», чтобы перенести цитату на карту с памятью об источнике.',
        isCompleted: (ctx) => {
          const { proposals } = resolveLiveFieldMetrics(ctx);
          if (
            proposals.length > ctx.baseline.initialProposalCount &&
            proposals.some((p) => Boolean(p.sourceAnchor))
          ) {
            return true;
          }
          if (Object.values(ctx.doc.nodes).some((n) => Boolean(n.attachments.linkedMapId))) {
            return true;
          }
          return (
            Object.keys(ctx.doc.nodes).length > ctx.baseline.initialNodeCount &&
            hasNodeWithDocumentAnchorOrSubmap(ctx.doc)
          );
        },
      },
    ],
  },
  {
    id: STUDIO_LENSES_PRIVACY_TRACK_ID,
    title: 'Студия линз, архетипов и приватность ИИ',
    subtitle: 'Свои методологические оптики, роли наставников и суверенный замок карты',
    emoji: '🎛',
    estimatedDurationLabel: '90 сек',
    order: 70,
    steps: [
      {
        id: 'studio-open-and-presets',
        title: '1. Откройте Студию линз и подключите набор практик',
        instruction:
          'Откройте «⚭ Круг → 🎛 Студия» (или «Настройки → Интеллект и приватность → Студия») и установите стартовый набор линз и архетипов (либо создайте свою линзу).',
        comfortInstruction:
          'Нажмите кнопку «⚭ Круг» справа сверху, затем кнопку «Студия» и установите готовый набор помощников-линз.',
        beacon: 'presence-orbit',
        isCompleted: ({ baseline }) => {
          const studio = coThinkingStudioStore.state;
          return (
            (studio.modalOpen && studio.lenses.length > 0) ||
            studio.lenses.length > baseline.initialStudioLensCount ||
            studio.archetypes.length > baseline.initialStudioArchetypeCount
          );
        },
      },
      {
        id: 'studio-activate-map-optic',
        title: '2. Включите авторскую оптику на текущей карте',
        instruction:
          'Нажмите «Включить на карте» у выбранной линзы в Студии (или выберите чип линзы в меню «⚭ Круг»), например «Первые принципы», «Медленное чтение» или «Бережный медиатор».',
        comfortInstruction:
          'Нажмите кнопку «Включить на карте» рядом с понравившейся линзой, чтобы задать бережный ракурс подсказок.',
        beacon: 'presence-orbit',
        isCompleted: ({ doc, baseline }) => {
          const cur = doc.settings.activeCustomOpticId ?? null;
          return Boolean(cur) && cur !== baseline.initialActiveCustomOpticId;
        },
      },
      {
        id: 'studio-privacy-or-dialogue',
        title: '3. Выберите контур приватности или Диалог у ветви',
        instruction:
          'В «Настройках → Холст текущей карты» переключите паспорт приватности ИИ («🏠 Только локально» на localhost / «🔒 Без AI») либо откройте личный кокон «✦ Диалог у ветви» (⌥⇧Space).',
        comfortInstruction:
          'Откройте Настройки (шестерёнка сверху) и выберите удобный режим приватности для вашей карты — например, «Только локально» или «Без AI».',
        isCompleted: ({ doc, baseline }) => {
          const curPolicy = doc.settings.aiAccessPolicy ?? 'enabled';
          if (curPolicy !== baseline.initialAiAccessPolicy) return true;
          return contextualDialogueStore.state.drawerOpen;
        },
      },
    ],
  },
];
