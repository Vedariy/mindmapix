import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextualWhisperToast } from '../../components/onboarding/ContextualWhisperToast';
import { InteractiveOnboardingHud } from '../../components/onboarding/InteractiveOnboardingHud';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import type { OnboardingBeaconTarget } from '../../core/plugins/types';
import {
  getRegisteredOnboardingTracks,
  setPluginEnabled,
} from '../../core/plugins/registry';
import {
  resetAppSettings,
  toggleComfortErgonomicMode,
  updateAppSettings,
} from '../../core/store/appSettingsStore';
import {
  closeCoThinkingStudioModal,
  installPlaybookPackIntoStudio,
  OPEN_STARTER_STUDIO_PACK,
  openCoThinkingStudioModal,
  resetCoThinkingStudioPresets,
} from '../../core/store/coThinkingStudioStore';
import { createEditorStore } from '../../core/store/editorStore';
import {
  CORE_BASICS_TRACK_ID,
  SPATIAL_SUPERPOWERS_TRACK_ID,
  onboardingStore,
  resetAllOnboardingProgress,
  startOnboardingTrack,
} from '../../core/store/onboardingStore';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import {
  CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
  COTHINKING_CIRCLE_TRACK_ID,
  CollabSessionManager,
  STUDIO_LENSES_PRIVACY_TRACK_ID,
  closeContextualDialogue,
  compileBranchArtifactToSplitScreen,
  openBranchArtifactComposer,
  setVoiceTranscriptDraft,
  sliceVoiceTranscriptDraftOffline,
} from '../../plugins/p2p-collab';

describe('Interactive Onboarding («Руки помнят»): Reactive Quests, Beacons & Just-in-Time Whispers', () => {
  beforeEach(() => {
    registerBuiltinPlugins();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
    resetAppSettings();
    resetAllOnboardingProgress();
  });

  afterEach(() => {
    resetAllOnboardingProgress();
    resetAppSettings();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
  });

  it('реактивно проходит все 5 шагов Трека 1 («Первые 60 секунд») от живых действий на холсте без кнопки «Далее»', () => {
    const editor = createEditorStore();
    const doc = createEmptyMapDocument('Новая карта');
    editor.loadDocument(doc);
    const rootId = doc.rootIds[0]!;

    let latestBeacon: OnboardingBeaconTarget | null = null;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        startOnboardingTrack(CORE_BASICS_TRACK_ID);
        root.render(
          <InteractiveOnboardingHud
            editor={editor}
            hasOpenedSplitPreview={false}
            onActiveBeaconChange={(b) => {
              latestBeacon = b;
            }}
          />,
        );
      });

      // Шаг 1: Назовите зерно мысли
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '1. Назовите зерно мысли',
      );
      expect(latestBeacon).toBe('central-node');

      act(() => {
        editor.updateNodeText(rootId, 'Мой весенний сад');
      });

      // Авто-переход к Шагу 2: Вырастите первую ветку
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '2. Вырастите первую ветку',
      );
      expect(latestBeacon).toBe('gizmo-add-organic');

      let branch1Id = '';
      act(() => {
        branch1Id = editor.addChildNode(rootId, 'organic', {
          text: 'Теплица',
          startEdit: false,
        })!;
      });

      // Авто-переход к Шагу 3: Разветвите рядом и вглубь (+2 новых узла от момента старта шага 3)
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '3. Разветвите рядом и вглубь',
      );

      // В Треке 1 Шаг 3 ждёт >= baseline.initialNodeCount + 3 (т.е. добавим 3 подветки)
      act(() => {
        editor.addChildNode(branch1Id, 'organic', { text: 'Томаты', startEdit: false });
        editor.addChildNode(branch1Id, 'organic', { text: 'Базилик', startEdit: false });
        editor.addChildNode(rootId, 'organic', { text: 'Ягодник', startEdit: false });
      });

      // Авто-переход к Шагу 4: Живые проекции
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '4. Почувствуйте живые проекции',
      );
      expect(latestBeacon).toBe('view-switcher');

      act(() => {
        editor.setViewMode('radial');
        editor.setViewMode('organic');
      });

      // Авто-переход к Шагу 5: Фокус памяти или авто-красота
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '5. Фокус памяти или авто-красота',
      );
      expect(latestBeacon).toBe('gizmo-fold');

      act(() => {
        editor.toggleCollapse(branch1Id);
      });

      // Трек полностью завершён!
      expect(host.querySelector('[data-testid="onboarding-track-completed"]')).not.toBeNull();
      expect(onboardingStore.state.completedTrackIds).toContain(CORE_BASICS_TRACK_ID);
      expect(latestBeacon).toBeNull();

      // В 1 клик запускаем Трек 2 («Суперсилы живого сада»)
      const nextBtn = host.querySelector(
        '[data-testid="onboarding-start-superpowers-btn"]',
      ) as HTMLButtonElement | null;
      expect(nextBtn).not.toBeNull();
      act(() => {
        nextBtn!.click();
      });
      expect(onboardingStore.state.activeTrackId).toBe(SPATIAL_SUPERPOWERS_TRACK_ID);
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('корректно работает по дельте (Baseline Snapshot) на уже заполненной карте и адаптирует текст в Крупном режиме', () => {
    const editor = createEditorStore();
    const doc = createEmptyMapDocument('Существующий проект');
    const rootId = doc.rootIds[0]!;
    doc.nodes[rootId]!.text = 'Существующий проект';
    for (let i = 0; i < 4; i += 1) {
      const child = createChildNode({
        doc,
        parentId: rootId,
        kind: 'organic',
        text: `Ветка ${i + 1}`,
        x: 220,
        y: i * 60,
      });
      doc.nodes[child.id] = child;
      doc.nodes[rootId]!.childrenIds.push(child.id);
    }
    editor.loadDocument(doc);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        toggleComfortErgonomicMode();
        startOnboardingTrack(CORE_BASICS_TRACK_ID);
        root.render(<InteractiveOnboardingHud editor={editor} hasOpenedSplitPreview={false} />);
      });

      // Несмотря на 5 уже существующих узлов, квест честно стартует с Шага 1 и показывает тёплую инструкцию Крупного режима
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '1. Назовите зерно мысли',
      );
      expect(host.querySelector('[data-testid="onboarding-current-step-desc"]')?.textContent).toContain(
        'Дважды щёлкните мышкой по овалу',
      );
      expect(host.querySelector('.onboarding-hud-card.is-comfort')).not.toBeNull();
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('показывает однократную контекстную подсказку (Just-in-Time Whisper) при разрастании веера >= 5 детей и больше не повторяет её', () => {
    const editor = createEditorStore();
    const doc = createEmptyMapDocument('Рабочая карта');
    const rootId = doc.rootIds[0]!;
    editor.loadDocument(doc);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        root.render(<ContextualWhisperToast editor={editor} hasOpenedSplitPreview={false} />);
      });

      expect(host.querySelector('[data-testid="contextual-whisper-whisper-canopy-rotation"]')).toBeNull();

      let busyBranchId = '';
      act(() => {
        busyBranchId = editor.addChildNode(rootId, 'organic', {
          text: 'Большой раздел',
          startEdit: false,
        })!;
        for (let i = 0; i < 5; i += 1) {
          editor.addChildNode(busyBranchId, 'organic', {
            text: `Подпункт ${i + 1}`,
            startEdit: false,
          });
        }
      });

      // Сработал контекстный шёпот про 2D-вращение кроны ↺
      const toast = host.querySelector(
        '[data-testid="contextual-whisper-whisper-canopy-rotation"]',
      );
      expect(toast).not.toBeNull();
      expect(toast?.textContent).toContain('↺');

      // Закрываем — повторно эта подсказка больше никогда не навязывается
      const dismissBtn = host.querySelector(
        '[data-testid="contextual-whisper-dismiss"]',
      ) as HTMLButtonElement;
      act(() => {
        dismissBtn.click();
      });
      expect(
        host.querySelector('[data-testid="contextual-whisper-whisper-canopy-rotation"]'),
      ).toBeNull();
      expect(onboardingStore.state.seenWhisperIds).toContain('whisper-canopy-rotation');

      // Тумблер в настройках отключает все контекстные шёпоты
      act(() => {
        updateAppSettings({ onboardingWhispersEnabled: false });
      });
      expect(host.querySelector('.contextual-whisper-toast')).toBeNull();
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('поддерживает порт OnboardingTrackContribution для плагинов и автоматически скрывает шаги выключенных плагинов', () => {
    expect(getRegisteredOnboardingTracks().some((t) => t.id === 'aqal-2min')).toBe(true);

    setPluginEnabled('aqal-methodology', false);
    expect(getRegisteredOnboardingTracks().some((t) => t.id === 'aqal-2min')).toBe(false);

    // Если выключить плагин branch-rotation, шаг 2D-вращения кроны в Треке 2 автоматически исключается из прогресса
    setPluginEnabled('branch-rotation', false);
    const editor = createEditorStore();
    editor.loadDocument(createEmptyMapDocument('Тест адаптации шагов'));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        startOnboardingTrack(SPATIAL_SUPERPOWERS_TRACK_ID);
        root.render(<InteractiveOnboardingHud editor={editor} hasOpenedSplitPreview={false} />);
      });

      // Из 5 шагов Трека 2 остаётся 4 активных сегмента прогресса (без шага вращения кроны)
      const segments = host.querySelectorAll('.onboarding-progress-segment');
      expect(segments.length).toBe(4);
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('реактивно проходит все 4 шага трека «⚭ Круг со-мышления» (Мы-Намерение → Поляна → Эфирный побег → Прививка) и предлагает следующий Кентавр-трек', () => {
    const editor = createEditorStore();
    const doc = createEmptyMapDocument('Сессия Круга');
    const rootId = doc.rootIds[0]!;
    editor.loadDocument(doc);
    const collab = new CollabSessionManager({ mapId: doc.id, editor });

    let latestBeacon: OnboardingBeaconTarget | null = null;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        startOnboardingTrack(COTHINKING_CIRCLE_TRACK_ID);
        root.render(
          <InteractiveOnboardingHud
            editor={editor}
            hasOpenedSplitPreview={false}
            onActiveBeaconChange={(b) => {
              latestBeacon = b;
            }}
          />,
        );
      });

      // Шаг 1: Грань Мы-Намерения на Горизонте
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '1. Соберите грань Мы-Намерения',
      );
      expect(latestBeacon).toBe('horizon-compass');

      act(() => {
        editor.upsertHorizonFacet({
          participantId: 'u-anna',
          participantName: 'Анна',
          color: '#7c3aed',
          lensNote: 'Сохранить простоту для новичков',
        });
      });

      // Шаг 2: Личная поляна (тихое расхождение)
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '2. Откройте Личную поляну',
      );
      expect(latestBeacon).toBe('presence-orbit');

      act(() => {
        collab.ensurePersonalGlade({ veiled: true });
      });

      // Шаг 3: Бережный Эфирный побег
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '3. Посейте бережный Эфирный побег',
      );
      expect(latestBeacon).toBe('gizmo-menu');

      let sproutId = '';
      act(() => {
        const prop = collab.proposeHumanGhostSprout({
          anchorNodeId: rootId,
          title: 'Добавить режим тихого старта',
          morphology: 'branch-sprout',
        });
        expect(prop).not.toBeNull();
        sproutId = prop!.id;
      });

      // Шаг 4: Огранка и прививка Эфирного побега в карту
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '4. Ограните побег своими руками и привейте',
      );

      act(() => {
        collab.updateFieldProposalDraft(sproutId, {
          title: 'Тихий старт на Личной поляне (5 мин)',
        });
        collab.graftFieldProposal(sproutId);
      });

      // Трек завершён, кнопка предлагает следующий трек «Первоисточники, Голос и Документ из ветви»
      expect(host.querySelector('[data-testid="onboarding-track-completed"]')).not.toBeNull();
      expect(onboardingStore.state.completedTrackIds).toContain(COTHINKING_CIRCLE_TRACK_ID);
      const nextTrackBtn = host.querySelector(
        '[data-testid="onboarding-next-track-btn"]',
      ) as HTMLButtonElement | null;
      expect(nextTrackBtn).not.toBeNull();
      expect(nextTrackBtn?.getAttribute('data-next-track-id')).toBe(
        CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
      );
    } finally {
      collab.stopSession();
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('реактивно проходит треки «📄 Первоисточники, Голос и Документ из ветви» и «🎛 Студия линз и приватность ИИ» в 100% офлайн-режиме', async () => {
    resetCoThinkingStudioPresets();
    closeCoThinkingStudioModal();
    closeContextualDialogue();

    const editor = createEditorStore();
    const doc = createEmptyMapDocument('Аналитический разбор');
    const rootId = doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Архитектура решения',
      startEdit: false,
    })!;
    editor.loadDocument(editor.store.state.doc);
    const collab = new CollabSessionManager({ mapId: editor.store.state.doc.id, editor });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        startOnboardingTrack(CENTAUR_DOCUMENTS_VOICE_TRACK_ID);
        root.render(<InteractiveOnboardingHud editor={editor} hasOpenedSplitPreview={true} />);
      });

      // Шаг 1: Поток и голосовой посев в Пузырях (0-токен нарезка без слов-паразитов)
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '1. Поток и голосовой посев в Пузырях',
      );
      act(() => {
        editor.setViewMode('capture');
        setVoiceTranscriptDraft(
          editor.store.state.doc.id,
          'Короче говоря, проверить граничные условия. Значит, собрать чистый RFC.',
        );
        sliceVoiceTranscriptDraftOffline(editor.store.state.doc.id);
      });

      // Шаг 2: Сборка чистого документа из ветви (0-токен детерминированный компилятор)
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '2. Соберите чистый документ из ветви',
      );
      await act(async () => {
        editor.setViewMode('organic');
        openBranchArtifactComposer({
          mapId: editor.store.state.doc.id,
          focusNodeIds: [branchId],
          format: 'rfc-spec',
        });
        await compileBranchArtifactToSplitScreen({
          editor,
          mode: 'structural',
        });
      });

      // Шаг 3: Подъём цитаты с якорем первоисточника (DocumentSourceAnchor) в Эфирный побег
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '3. Поднимите цитату из документа сбоку в побег',
      );
      act(() => {
        collab.upsertFieldProposal({
          id: 'quote-sprout-1',
          morphology: 'soil-seed',
          authorId: 'u-local',
          authorName: 'Автор',
          authorKind: 'human',
          anchorNodeId: branchId,
          sourceNodeIds: [branchId],
          title: 'Ключевое ограничение протокола [стр. 4]',
          sourceAnchor: {
            assetId: 'asset-rfc-1',
            fileName: 'rfc.md',
            ownerNodeId: branchId,
            quoteExcerpt: 'Ключевое ограничение протокола',
          },
          createdAt: new Date().toISOString(),
        });
      });

      expect(onboardingStore.state.completedTrackIds).toContain(
        CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
      );

      // Переходим к треку 7: «🎛 Студия линз, архетипов и приватность ИИ»
      act(() => {
        startOnboardingTrack(STUDIO_LENSES_PRIVACY_TRACK_ID);
      });
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '1. Откройте Студию линз',
      );

      act(() => {
        openCoThinkingStudioModal();
        installPlaybookPackIntoStudio(OPEN_STARTER_STUDIO_PACK);
      });

      // Шаг 2: Включить авторскую оптику на текущей карте
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '2. Включите авторскую оптику',
      );
      act(() => {
        editor.updateSettings({
          activeCustomOpticId: OPEN_STARTER_STUDIO_PACK.lenses[0]!.id,
        });
      });

      // Шаг 3: Выбрать контур приватности карты («🏠 Только локально»)
      expect(host.querySelector('[data-testid="onboarding-current-step-title"]')?.textContent).toContain(
        '3. Выберите контур приватности',
      );
      act(() => {
        editor.updateSettings({
          aiAccessPolicy: 'local-only',
        });
      });

      expect(onboardingStore.state.completedTrackIds).toContain(STUDIO_LENSES_PRIVACY_TRACK_ID);

      // При отключении p2p-collab все 3 трека Со-мышления аккуратно снимаются с витрины
      setPluginEnabled('p2p-collab', false);
      expect(
        getRegisteredOnboardingTracks().some((t) => t.id === COTHINKING_CIRCLE_TRACK_ID),
      ).toBe(false);
    } finally {
      closeCoThinkingStudioModal();
      resetCoThinkingStudioPresets();
      collab.stopSession();
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
