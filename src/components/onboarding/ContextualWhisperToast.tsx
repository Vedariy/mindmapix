// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Lightbulb, X } from 'lucide-react';
import React, { useMemo } from 'react';
import { usePluginCatalog } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { OnboardingBeaconTarget } from '../../core/plugins/types';
import { useAppSettings } from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import {
  markWhisperSeen,
  resolveNextContextualWhisper,
  useOnboardingState,
} from '../../core/store/onboardingStore';

export interface ContextualWhisperToastProps {
  editor: EditorController;
  hasOpenedSplitPreview: boolean;
  onPulseBeacon?: (beacon: OnboardingBeaconTarget) => void;
}

export const ContextualWhisperToast: React.FC<ContextualWhisperToastProps> = ({
  editor,
  hasOpenedSplitPreview,
  onPulseBeacon,
}) => {
  const { t } = useLanguage();
  const appSettings = useAppSettings();
  const onboarding = useOnboardingState();
  const pluginCatalog = usePluginCatalog();

  const docId = useStore(editor.store, (s) => s.doc.id);
  const revision = useStore(editor.store, (s) => s.revision);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);

  const enabledPluginIds = useMemo(() => {
    const set = new Set<string>();
    for (const entry of pluginCatalog) {
      if (entry.enabled) set.add(entry.plugin.id);
    }
    return set;
  }, [pluginCatalog]);

  const activeWhisper = useMemo(() => {
    if (!appSettings.onboardingWhispersEnabled) return null;
    if (onboarding.activeTrackId !== null) return null;
    if (editingNodeId !== null) return null;
    return resolveNextContextualWhisper({
      doc: editor.store.state.doc,
      seenWhisperIds: onboarding.seenWhisperIds,
      hasOpenedSplitPreview,
      enabledPluginIds,
    });
  }, [
    appSettings.onboardingWhispersEnabled,
    docId,
    revision,
    editor,
    editingNodeId,
    enabledPluginIds,
    hasOpenedSplitPreview,
    onboarding.activeTrackId,
    onboarding.seenWhisperIds,
  ]);

  if (!activeWhisper) return null;

  return (
    <div
      className="floating-panel contextual-whisper-toast"
      data-testid={`contextual-whisper-${activeWhisper.id}`}
      role="status"
      aria-live="polite"
    >
      <div className="contextual-whisper-icon">
        <Lightbulb size={15} />
      </div>
      <div className="contextual-whisper-copy">
        <div className="contextual-whisper-title">{t(activeWhisper.title)}</div>
        <div className="contextual-whisper-msg">{t(activeWhisper.message)}</div>
      </div>
      <div className="contextual-whisper-actions">
        {activeWhisper.beacon && onPulseBeacon && (
          <button
            type="button"
            className="btn"
            style={{ height: 26, fontSize: 11.5, padding: '0 9px' }}
            onClick={() => {
              onPulseBeacon(activeWhisper.beacon!);
              markWhisperSeen(activeWhisper.id);
            }}
          >
            {t('Показать')}
          </button>
        )}
        <button
          type="button"
          data-testid="contextual-whisper-dismiss"
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          onClick={() => markWhisperSeen(activeWhisper.id)}
          title={t('Понятно, больше не показывать')}
          aria-label={t('Скрыть подсказку')}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};
