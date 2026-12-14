// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  BookOpen,
  Check,
  Compass,
  Download,
  Edit3,
  MessageSquare,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type {
  AgentInitiativeMode,
  CoThinkingAgentArchetype,
  CustomCoThinkerArchetypePreset,
  CustomEpistemicLensPreset,
} from '../../../core/model/types';
import {
  useAllowedCoThinkingProviders,
  useRegisteredCoThinkingPlaybooks,
} from '../../../core/plugins/registry';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import {
  type StudioModalTab,
  closeCoThinkingStudioModal,
  deleteCustomArchetypePreset,
  deleteCustomLensPreset,
  importStudioPresetBundleJson,
  installPlaybookPackIntoStudio,
  serializeStudioPresetBundleJson,
  setCoThinkingStudioTab,
  upsertCustomArchetypePreset,
  upsertCustomLensPreset,
  useCoThinkingStudioState,
} from '../../../core/store/coThinkingStudioStore';
import type { EditorController } from '../../../core/store/editorStore';
import { getCollabSessionForEditor } from '../collabSession';
import { openContextualDialogue } from '../contextualDialogueStore';

const BASE_ARCHETYPE_LABELS: Record<CoThinkingAgentArchetype, string> = {
  'optic-holder': 'Держатель Оптики',
  synthesizer: 'Синтезатор связей',
  'source-scout': 'Скаут источников',
  'horizon-projector': 'Проектор Горизонта',
};

const BUILTIN_OPTIC_OPTIONS: Array<{ id: string; label: string }> = [
  { id: '', label: 'Авто (по активной оптике карты)' },
  { id: 'triz', label: 'ТРИЗ / ИКР' },
  { id: 'aqal', label: 'AQAL × Cynefin' },
  { id: 'liminal', label: 'Лиминальное мышление' },
  { id: 'six-hats', label: '6 шляп де Боно' },
];

export interface LensArchetypeStudioWorkspaceProps {
  editor?: EditorController;
  isDark: boolean;
  initialTab?: StudioModalTab;
  onCloseModal?: () => void;
}

export const LensArchetypeStudioWorkspace: React.FC<LensArchetypeStudioWorkspaceProps> = ({
  editor,
  isDark,
  onCloseModal,
}) => {
  const studio = useCoThinkingStudioState();
  const playbooks = useRegisteredCoThinkingPlaybooks();
  const settings = useAppSettings();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Форма оптики
  const [editingLensId, setEditingLensId] = useState<string | null>(null);
  const [lensFormOpen, setLensFormOpen] = useState(false);
  const [lensName, setLensName] = useState('');
  const [lensShort, setLensShort] = useState('');
  const [lensEmoji, setLensEmoji] = useState('🔬');
  const [lensColor, setLensColor] = useState('#06b6d4');
  const [lensPrompt, setLensPrompt] = useState('');
  const [lensStartersText, setLensStartersText] = useState('');

  // Форма архетипа
  const [editingArchId, setEditingArchId] = useState<string | null>(null);
  const [archFormOpen, setArchFormOpen] = useState(false);
  const [archName, setArchName] = useState('');
  const [archShort, setArchShort] = useState('');
  const [archEmoji, setArchEmoji] = useState('🛡');
  const [archColor, setArchColor] = useState('#8b5cf6');
  const [archBase, setArchBase] = useState<CoThinkingAgentArchetype>('optic-holder');
  const [archOpticId, setArchOpticId] = useState('');
  const [archInitiative, setArchInitiative] = useState<AgentInitiativeMode>('on-beacon');
  const [archPrompt, setArchPrompt] = useState('');

  // Экспорт / импорт JSON
  const [bundleTitle, setBundleTitle] = useState('Мой плейбук со-мышления');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [jsonBuffer, setJsonBuffer] = useState('');

  const doc = editor?.store.state.doc ?? null;
  const activeCustomOpticId = doc?.settings.activeCustomOpticId ?? null;
  const [, setDocTick] = useState(0);

  useEffect(() => {
    if (!editor) return;
    return editor.store.subscribe(() => {
      setDocTick((n) => n + 1);
    });
  }, [editor]);

  const startCreateLens = () => {
    setEditingLensId(null);
    setLensName('');
    setLensShort('');
    setLensEmoji('🔬');
    setLensColor('#06b6d4');
    setLensPrompt('');
    setLensStartersText('');
    setLensFormOpen(true);
    setErrorMessage(null);
  };

  const startEditLens = (lens: CustomEpistemicLensPreset) => {
    setEditingLensId(lens.id);
    setLensName(lens.name);
    setLensShort(lens.shortLabel);
    setLensEmoji(lens.badgeEmoji ?? '🔬');
    setLensColor(lens.accentColor);
    setLensPrompt(lens.anglePrompt);
    setLensStartersText((lens.starterPrompts ?? []).join('\n'));
    setLensFormOpen(true);
    setErrorMessage(null);
  };

  const handleSaveLens = () => {
    try {
      const starters = lensStartersText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = upsertCustomLensPreset({
        ...(editingLensId ? { id: editingLensId } : {}),
        name: lensName,
        shortLabel: lensShort || lensName,
        badgeEmoji: lensEmoji,
        accentColor: lensColor,
        anglePrompt: lensPrompt,
        ...(starters.length > 0 ? { starterPrompts: starters } : {}),
      });
      setLensFormOpen(false);
      setEditingLensId(null);
      setErrorMessage(null);
      setStatusMessage(`Оптика «${saved.name}» сохранена.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Ошибка сохранения оптики.');
    }
  };

  const startCreateArchetype = () => {
    setEditingArchId(null);
    setArchName('');
    setArchShort('');
    setArchEmoji('🛡');
    setArchColor('#8b5cf6');
    setArchBase('optic-holder');
    setArchOpticId('');
    setArchInitiative('on-beacon');
    setArchPrompt('');
    setArchFormOpen(true);
    setErrorMessage(null);
  };

  const startEditArchetype = (arch: CustomCoThinkerArchetypePreset) => {
    setEditingArchId(arch.id);
    setArchName(arch.name);
    setArchShort(arch.shortLabel);
    setArchEmoji(arch.badgeEmoji ?? '🛡');
    setArchColor(arch.color);
    setArchBase(arch.baseArchetype);
    setArchOpticId(arch.preferredOpticId ?? '');
    setArchInitiative(arch.defaultInitiativeMode ?? 'on-beacon');
    setArchPrompt(arch.personaPrompt);
    setArchFormOpen(true);
    setErrorMessage(null);
  };

  const handleSaveArchetype = () => {
    try {
      const saved = upsertCustomArchetypePreset({
        ...(editingArchId ? { id: editingArchId } : {}),
        name: archName,
        shortLabel: archShort || archName,
        badgeEmoji: archEmoji,
        color: archColor,
        baseArchetype: archBase,
        ...(archOpticId ? { preferredOpticId: archOpticId } : {}),
        defaultInitiativeMode: archInitiative,
        personaPrompt: archPrompt,
      });
      setArchFormOpen(false);
      setEditingArchId(null);
      setErrorMessage(null);
      setStatusMessage(`Архетип «${saved.name}» сохранён.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Ошибка сохранения архетипа.');
    }
  };

  const handleToggleMapLens = (lensId: string) => {
    if (!editor) return;
    const current = editor.store.state.doc.settings.activeCustomOpticId ?? null;
    const next = current === lensId ? null : lensId;
    editor.updateSettings({ activeCustomOpticId: next });
    setStatusMessage(
      next ? 'Кастомная оптика активирована на текущей карте.' : 'Кастомная оптика снята с карты.',
    );
  };

  const handleExportJson = () => {
    const json = serializeStudioPresetBundleJson({ bundleTitle });
    setJsonBuffer(json);
    setErrorMessage(null);
    setStatusMessage(`JSON-пакет готов (${studio.lenses.length} опт., ${studio.archetypes.length} арх.).`);

    if (typeof window !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mindmapix-studio-presets.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        // В тестовом окружении jsdom достаточно заполненного jsonBuffer
      }
    }
  };

  const handleApplyImportJson = (rawText: string) => {
    try {
      const res = importStudioPresetBundleJson(rawText, { mode: importMode });
      setErrorMessage(null);
      setStatusMessage(
        `Импортирован пакет «${res.bundleTitle}»: +${res.importedLenses} оптик, +${res.importedArchetypes} архетипов.`,
      );
    } catch (err) {
      setStatusMessage(null);
      setErrorMessage(err instanceof Error ? err.message : 'Ошибка импорта JSON.');
    }
  };

  const cardBg = isDark ? 'rgba(30, 41, 59, 0.65)' : 'rgba(248, 250, 252, 0.92)';
  const cardBorder = isDark
    ? '1px solid rgba(148, 163, 184, 0.2)'
    : '1px solid rgba(15, 23, 42, 0.1)';

  return (
    <div
      data-testid="lens-archetype-studio"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {/* Заголовок и переключатель вкладок */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Sliders size={15} color="#8b5cf6" />
          <span style={{ fontWeight: 700, fontSize: 13.5 }}>
            Lens &amp; Archetype Studio
          </span>
          <span className="badge" style={{ fontSize: 10.5 }}>
            {studio.lenses.length} опт. · {studio.archetypes.length} арх.
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            data-testid="studio-tab-lenses"
            className={`popup-chip ${studio.activeTab === 'lenses' ? 'active' : ''}`}
            style={{ fontSize: 11.5 }}
            onClick={() => setCoThinkingStudioTab('lenses')}
          >
            <Compass size={11} /> Оптики ({studio.lenses.length})
          </button>
          <button
            type="button"
            data-testid="studio-tab-archetypes"
            className={`popup-chip ${studio.activeTab === 'archetypes' ? 'active' : ''}`}
            style={{ fontSize: 11.5 }}
            onClick={() => setCoThinkingStudioTab('archetypes')}
          >
            <Sparkles size={11} /> Архетипы ({studio.archetypes.length})
          </button>
          <button
            type="button"
            data-testid="studio-tab-playbooks"
            className={`popup-chip ${studio.activeTab === 'playbooks' ? 'active' : ''}`}
            style={{ fontSize: 11.5 }}
            onClick={() => setCoThinkingStudioTab('playbooks')}
          >
            <BookOpen size={11} /> Плейбуки и JSON ({playbooks.length})
          </button>
          {onCloseModal && (
            <button
              type="button"
              data-testid="studio-close-modal-btn"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={onCloseModal}
              title="Закрыть Студию"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {(statusMessage || errorMessage) && (
        <div
          data-testid="studio-status-banner"
          style={{
            fontSize: 11.5,
            padding: '6px 9px',
            borderRadius: 8,
            background: errorMessage
              ? 'rgba(239, 68, 68, 0.14)'
              : 'rgba(16, 185, 129, 0.14)',
            color: errorMessage ? '#ef4444' : '#10b981',
          }}
        >
          {errorMessage ?? statusMessage}
        </div>
      )}

      {/* ВКЛАДКА 1: КАСТОМНЫЕ ОПТИКИ */}
      {studio.activeTab === 'lenses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Собственные эпистемические линзы для поиска слепых пятен, диалога и сборки RFC/ADR.
            </span>
            <button
              type="button"
              data-testid="studio-new-lens-btn"
              className="popup-chip active"
              style={{ fontSize: 11.5 }}
              onClick={startCreateLens}
            >
              <Plus size={12} /> Новая оптика
            </button>
          </div>

          {lensFormOpen && (
            <div
              data-testid="studio-lens-form"
              style={{
                padding: 10,
                borderRadius: 10,
                background: cardBg,
                border: cardBorder,
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 54px 44px', gap: 6 }}>
                <input
                  data-testid="studio-lens-name-input"
                  className="input-control"
                  placeholder="Название оптики (напр. Первые принципы)"
                  value={lensName}
                  onChange={(e) => setLensName(e.target.value)}
                />
                <input
                  data-testid="studio-lens-short-input"
                  className="input-control"
                  placeholder="Кратко (чип)"
                  value={lensShort}
                  onChange={(e) => setLensShort(e.target.value)}
                />
                <input
                  data-testid="studio-lens-emoji-input"
                  className="input-control"
                  placeholder="🔬"
                  value={lensEmoji}
                  onChange={(e) => setLensEmoji(e.target.value)}
                />
                <input
                  type="color"
                  data-testid="studio-lens-color-input"
                  aria-label="Цвет оптики"
                  value={lensColor}
                  onChange={(e) => setLensColor(e.target.value)}
                  style={{ width: '100%', height: 32 }}
                />
              </div>
              <textarea
                data-testid="studio-lens-prompt-input"
                className="input-control"
                rows={3}
                placeholder="Методологическая рамка (anglePrompt): под каким углом разбирать ветвь, какие противоречия и слепые пятна вскрывать…"
                value={lensPrompt}
                onChange={(e) => setLensPrompt(e.target.value)}
                style={{ resize: 'vertical', fontSize: 12 }}
              />
              <textarea
                data-testid="studio-lens-starters-input"
                className="input-control"
                rows={2}
                placeholder="Стартовые вопросы для «✦ Диалог у ветви» (по одному на строке, опционально)"
                value={lensStartersText}
                onChange={(e) => setLensStartersText(e.target.value)}
                style={{ resize: 'vertical', fontSize: 11.5 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button
                  type="button"
                  className="popup-chip"
                  onClick={() => setLensFormOpen(false)}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  data-testid="studio-save-lens-btn"
                  className="popup-chip active"
                  onClick={handleSaveLens}
                >
                  <Check size={12} /> Сохранить оптику
                </button>
              </div>
            </div>
          )}

          {studio.lenses.length === 0 ? (
            <div
              style={{
                padding: '12px 10px',
                borderRadius: 10,
                border: cardBorder,
                fontSize: 12,
                color: 'var(--text-secondary)',
              }}
            >
              Пока нет сохранённых кастомных оптик. Создайте свою или установите готовый набор во вкладке «Плейбуки и JSON».
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {studio.lenses.map((lens) => {
                const isActiveOnMap = activeCustomOpticId === lens.id;
                return (
                  <div
                    key={lens.id}
                    data-studio-lens-card={lens.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: cardBg,
                      border: isActiveOnMap
                        ? `1.5px solid ${lens.accentColor}`
                        : cardBorder,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          backgroundColor: lens.accentColor,
                        }}
                      />
                      <span style={{ fontWeight: 650, fontSize: 12.5, flex: 1 }}>
                        {lens.badgeEmoji ? `${lens.badgeEmoji} ` : ''}
                        {lens.name}
                      </span>
                      {editor && (
                        <button
                          type="button"
                          data-activate-map-lens={lens.id}
                          className={`popup-chip ${isActiveOnMap ? 'active' : ''}`}
                          style={{ fontSize: 11 }}
                          onClick={() => handleToggleMapLens(lens.id)}
                        >
                          {isActiveOnMap ? '✓ Активна на карте' : 'На эту карту'}
                        </button>
                      )}
                      <button
                        type="button"
                        data-edit-lens={lens.id}
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        title="Редактировать оптику"
                        onClick={() => startEditLens(lens)}
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        data-delete-lens={lens.id}
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        title="Удалить оптику"
                        onClick={() => {
                          if (editor && activeCustomOpticId === lens.id) {
                            editor.updateSettings({ activeCustomOpticId: null });
                          }
                          deleteCustomLensPreset(lens.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      {lens.anglePrompt}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ВКЛАДКА 2: КАСТОМНЫЕ АРХЕТИПЫ СОМЫСЛИТЕЛЕЙ */}
      {studio.activeTab === 'archetypes' && (
        <StudioArchetypesTab
          editor={editor}
          lenses={studio.lenses}
          archetypes={studio.archetypes}
          preferredProviderId={settings.preferredAiProviderId}
          aiContextualChatEnabled={settings.aiContextualChatEnabled}
          cardBg={cardBg}
          cardBorder={cardBorder}
          archFormOpen={archFormOpen}
          archName={archName}
          archShort={archShort}
          archEmoji={archEmoji}
          archColor={archColor}
          archBase={archBase}
          archOpticId={archOpticId}
          archInitiative={archInitiative}
          archPrompt={archPrompt}
          setArchFormOpen={setArchFormOpen}
          setArchName={setArchName}
          setArchShort={setArchShort}
          setArchEmoji={setArchEmoji}
          setArchColor={setArchColor}
          setArchBase={setArchBase}
          setArchOpticId={setArchOpticId}
          setArchInitiative={setArchInitiative}
          setArchPrompt={setArchPrompt}
          onStartCreate={startCreateArchetype}
          onStartEdit={startEditArchetype}
          onSave={handleSaveArchetype}
          onStatus={setStatusMessage}
          onCloseModal={onCloseModal}
        />
      )}

      {/* ВКЛАДКА 3: БИБЛИОТЕЧНЫЕ ПЛЕЙБУКИ И ЭКСПОРТ/ИМПОРТ JSON */}
      {studio.activeTab === 'playbooks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="field-label" style={{ margin: 0 }}>
              Библиотека методологических плейбуков
            </span>
            {playbooks.map((pack) => (
              <div
                key={pack.id}
                data-playbook-pack-card={pack.id}
                style={{
                  padding: '9px 10px',
                  borderRadius: 10,
                  background: cardBg,
                  border: cardBorder,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 12.5, flex: 1 }}>
                    {pack.title}
                  </span>
                  {pack.categoryLabel && (
                    <span className="badge" style={{ fontSize: 10.5 }}>
                      {pack.categoryLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    data-install-playbook={pack.id}
                    className="popup-chip active"
                    style={{ fontSize: 11 }}
                    onClick={() => {
                      const res = installPlaybookPackIntoStudio(pack);
                      setErrorMessage(null);
                      setStatusMessage(
                        `Плейбук «${pack.title}» установлен (+${res.installedLenses} опт., +${res.installedArchetypes} арх.).`,
                      );
                    }}
                  >
                    <Download size={11} /> Установить ({pack.lenses.length} опт. · {pack.archetypes.length} арх.)
                  </button>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {pack.subtitle}
                </div>
              </div>
            ))}
          </div>

          {/* Портативный обмен пресетами в JSON */}
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: cardBg,
              border: cardBorder,
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <span className="field-label" style={{ margin: 0 }}>
              Обмен пресетами в JSON (Экспорт / Импорт)
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                data-testid="studio-bundle-title-input"
                className="input-control"
                style={{ flex: 1, minWidth: 160 }}
                placeholder="Название JSON-пакета"
                value={bundleTitle}
                onChange={(e) => setBundleTitle(e.target.value)}
              />
              <button
                type="button"
                data-testid="studio-export-json-btn"
                className="popup-chip active"
                style={{ fontSize: 11.5 }}
                onClick={handleExportJson}
              >
                <Download size={12} /> Экспорт JSON
              </button>
              <select
                data-testid="studio-import-mode-select"
                aria-label="Режим импорта пресетов"
                className="input-control"
                style={{ width: 'auto', height: 28, fontSize: 11.5 }}
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
              >
                <option value="merge">Дополнить (Merge)</option>
                <option value="replace">Заменить коллекцию</option>
              </select>
              <button
                type="button"
                data-testid="studio-import-file-btn"
                className="popup-chip"
                style={{ fontSize: 11.5 }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} /> Из файла .json
              </button>
              <input
                ref={fileInputRef}
                data-testid="studio-import-file-input"
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  setJsonBuffer(text);
                  handleApplyImportJson(text);
                  e.target.value = '';
                }}
              />
            </div>

            <textarea
              data-testid="studio-import-json-textarea"
              className="input-control"
              rows={4}
              placeholder='Вставьте JSON пакета CoThinkingStudioPresetBundle ({"schemaVersion": 1, ...}) или нажмите «Экспорт JSON» для просмотра'
              value={jsonBuffer}
              onChange={(e) => setJsonBuffer(e.target.value)}
              style={{ fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                data-testid="studio-import-json-apply-btn"
                className="popup-chip active"
                style={{ fontSize: 11.5 }}
                disabled={!jsonBuffer.trim()}
                onClick={() => handleApplyImportJson(jsonBuffer)}
              >
                <Check size={12} /> Применить JSON
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const StudioArchetypesTab: React.FC<{
  editor?: EditorController;
  lenses: CustomEpistemicLensPreset[];
  archetypes: CustomCoThinkerArchetypePreset[];
  preferredProviderId: string;
  aiContextualChatEnabled: boolean;
  cardBg: string;
  cardBorder: string;
  archFormOpen: boolean;
  archName: string;
  archShort: string;
  archEmoji: string;
  archColor: string;
  archBase: CoThinkingAgentArchetype;
  archOpticId: string;
  archInitiative: AgentInitiativeMode;
  archPrompt: string;
  setArchFormOpen: (v: boolean) => void;
  setArchName: (v: string) => void;
  setArchShort: (v: string) => void;
  setArchEmoji: (v: string) => void;
  setArchColor: (v: string) => void;
  setArchBase: (v: CoThinkingAgentArchetype) => void;
  setArchOpticId: (v: string) => void;
  setArchInitiative: (v: AgentInitiativeMode) => void;
  setArchPrompt: (v: string) => void;
  onStartCreate: () => void;
  onStartEdit: (a: CustomCoThinkerArchetypePreset) => void;
  onSave: () => void;
  onStatus: (msg: string) => void;
  onCloseModal?: () => void;
}> = (props) => {
  const doc = props.editor?.store.state.doc;
  const fallbackEmptyDoc = useRef({
    schemaVersion: 1 as const,
    id: 'studio-preview',
    meta: { title: '', createdAt: '', updatedAt: '' },
    settings: {
      backgroundColor: '#ffffff',
      palette: [],
      branchThickness: [4, 3, 2] as [number, number, number],
      levelFontSizes: [18, 15, 13],
      gridVisible: false,
      controlPointsVisible: false,
      organicness: 0,
    },
    viewport: { x: 0, y: 0, zoom: 1 },
    rootIds: [],
    nodes: {},
    assets: {},
  });
  const allowedProviders = useAllowedCoThinkingProviders(
    doc ?? fallbackEmptyDoc.current,
    props.preferredProviderId,
  );
  const primaryProvider = allowedProviders[0];
  const collab = props.editor ? getCollabSessionForEditor(props.editor) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Персональные и командные роли сомыслителей для Круга (⚭) и шторки «✦ Диалог у ветви».
        </span>
        <button
          type="button"
          data-testid="studio-new-archetype-btn"
          className="popup-chip active"
          style={{ fontSize: 11.5 }}
          onClick={props.onStartCreate}
        >
          <Plus size={12} /> Новый архетип
        </button>
      </div>

      {props.archFormOpen && (
        <div
          data-testid="studio-archetype-form"
          style={{
            padding: 10,
            borderRadius: 10,
            background: props.cardBg,
            border: props.cardBorder,
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 54px 44px', gap: 6 }}>
            <input
              data-testid="studio-arch-name-input"
              className="input-control"
              placeholder="Имя роли (напр. Red-Team Архитектор)"
              value={props.archName}
              onChange={(e) => props.setArchName(e.target.value)}
            />
            <input
              data-testid="studio-arch-short-input"
              className="input-control"
              placeholder="Кратко (чип)"
              value={props.archShort}
              onChange={(e) => props.setArchShort(e.target.value)}
            />
            <input
              data-testid="studio-arch-emoji-input"
              className="input-control"
              placeholder="🛡"
              value={props.archEmoji}
              onChange={(e) => props.setArchEmoji(e.target.value)}
            />
            <input
              type="color"
              data-testid="studio-arch-color-input"
              aria-label="Цвет архетипа"
              value={props.archColor}
              onChange={(e) => props.setArchColor(e.target.value)}
              style={{ width: '100%', height: 32 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 140px', gap: 6 }}>
            <select
              data-testid="studio-arch-base-select"
              aria-label="Базовый класс архетипа"
              className="input-control"
              value={props.archBase}
              onChange={(e) => props.setArchBase(e.target.value as CoThinkingAgentArchetype)}
            >
              {(Object.keys(BASE_ARCHETYPE_LABELS) as CoThinkingAgentArchetype[]).map((b) => (
                <option key={b} value={b}>
                  {BASE_ARCHETYPE_LABELS[b]}
                </option>
              ))}
            </select>

            <select
              data-testid="studio-arch-optic-select"
              aria-label="Сцепленная оптика архетипа"
              className="input-control"
              value={props.archOpticId}
              onChange={(e) => props.setArchOpticId(e.target.value)}
            >
              {BUILTIN_OPTIC_OPTIONS.map((opt) => (
                <option key={opt.id || 'auto'} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              {props.lenses.map((lens) => (
                <option key={lens.id} value={lens.id}>
                  {lens.badgeEmoji ? `${lens.badgeEmoji} ` : ''}
                  {lens.name}
                </option>
              ))}
            </select>

            <select
              data-testid="studio-arch-initiative-select"
              aria-label="Темперамент архетипа"
              className="input-control"
              value={props.archInitiative}
              onChange={(e) => props.setArchInitiative(e.target.value as AgentInitiativeMode)}
            >
              <option value="on-beacon">По маяку</option>
              <option value="reflective">На паузах</option>
              <option value="sparring">Спарринг</option>
            </select>
          </div>

          <textarea
            data-testid="studio-arch-prompt-input"
            className="input-control"
            rows={3}
            placeholder="Системный характер роли (personaPrompt): критерии анализа, стиль вопросов и требования к формулировке побегов…"
            value={props.archPrompt}
            onChange={(e) => props.setArchPrompt(e.target.value)}
            style={{ resize: 'vertical', fontSize: 12 }}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="popup-chip"
              onClick={() => props.setArchFormOpen(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              data-testid="studio-save-archetype-btn"
              className="popup-chip active"
              onClick={props.onSave}
            >
              <Check size={12} /> Сохранить архетип
            </button>
          </div>
        </div>
      )}

      {props.archetypes.length === 0 ? (
        <div
          style={{
            padding: '12px 10px',
            borderRadius: 10,
            border: props.cardBorder,
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          Пока нет пользовательских архетипов. Создайте роль под свою задачу или установите библиотечный плейбук.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {props.archetypes.map((arch) => (
            <div
              key={arch.id}
              data-studio-archetype-card={arch.id}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                background: props.cardBg,
                border: props.cardBorder,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    backgroundColor: arch.color,
                  }}
                />
                <span style={{ fontWeight: 650, fontSize: 12.5, flex: 1 }}>
                  {arch.badgeEmoji ? `${arch.badgeEmoji} ` : ''}
                  {arch.name}
                </span>
                <span className="badge" style={{ fontSize: 10 }}>
                  {BASE_ARCHETYPE_LABELS[arch.baseArchetype]}
                </span>

                {collab && primaryProvider && (
                  <button
                    type="button"
                    data-invite-studio-archetype={arch.id}
                    className="popup-chip active"
                    style={{ fontSize: 11 }}
                    onClick={() => {
                      collab.inviteAgentToCircle({
                        provider: primaryProvider,
                        customArchetypeId: arch.id,
                      });
                      props.onStatus(`«${arch.name}» приглашён в Круг со-мышления.`);
                    }}
                  >
                    + В Круг
                  </button>
                )}

                {doc && props.aiContextualChatEnabled && primaryProvider && (
                  <button
                    type="button"
                    data-dialogue-studio-archetype={arch.id}
                    className="popup-chip"
                    style={{ fontSize: 11 }}
                    onClick={() => {
                      openContextualDialogue({
                        mapId: doc.id,
                        customArchetypeId: arch.id,
                      });
                      props.onCloseModal?.();
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('mindmapix:close-settings-modal'));
                      }
                    }}
                  >
                    <MessageSquare size={10} /> В диалог
                  </button>
                )}

                <button
                  type="button"
                  data-edit-archetype={arch.id}
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  title="Редактировать архетип"
                  onClick={() => props.onStartEdit(arch)}
                >
                  <Edit3 size={12} />
                </button>
                <button
                  type="button"
                  data-delete-archetype={arch.id}
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  title="Удалить архетип"
                  onClick={() => deleteCustomArchetypePreset(arch.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {arch.personaPrompt}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Карточка Студии для секции «Интеллект и приватность» окна `AppSettingsModal` (19-й порт `SettingsSectionContribution`).
 */
export const LensArchetypeStudioSettingsSection: React.FC<{
  editor?: EditorController;
  isDark: boolean;
}> = ({ editor, isDark }) => {
  return (
    <div
      style={{
        padding: 12,
        borderRadius: 12,
        border: isDark
          ? '1px solid rgba(139, 92, 246, 0.28)'
          : '1px solid rgba(139, 92, 246, 0.22)',
        background: isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(245, 243, 255, 0.45)',
      }}
    >
      <LensArchetypeStudioWorkspace editor={editor} isDark={isDark} />
    </div>
  );
};

/**
 * Плавающее модальное окно `Lens & Archetype Studio` (`0 px` в закрытом состоянии),
 * вызываемое по кнопке «🎛 Студия» из `⚭ Круга` или шторки «✦ Диалог у ветви».
 */
export const LensArchetypeStudioModal: React.FC<{
  editor: EditorController;
  isDark: boolean;
}> = ({ editor, isDark }) => {
  const modalOpen = useStore(
    useCoThinkingStudioStateHookStore(),
    (s) => s.modalOpen,
  );

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeCoThinkingStudioModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  if (!modalOpen) return null;

  return (
    <div
      data-testid="lens-archetype-studio-modal"
      role="dialog"
      aria-label="Lens & Archetype Studio"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          closeCoThinkingStudioModal();
        }
      }}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 88,
        pointerEvents: 'auto',
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: 'min(680px, calc(100vw - 32px))',
          maxHeight: 'min(82vh, 760px)',
          overflowY: 'auto',
          borderRadius: 16,
          padding: 16,
          background: isDark ? '#0f172a' : '#ffffff',
          color: isDark ? '#e2e8f0' : '#0f172a',
          border: isDark
            ? '1px solid rgba(148, 163, 184, 0.25)'
            : '1px solid rgba(15, 23, 42, 0.12)',
          boxShadow: '0 24px 56px rgba(0, 0, 0, 0.36)',
        }}
      >
        <LensArchetypeStudioWorkspace
          editor={editor}
          isDark={isDark}
          onCloseModal={() => closeCoThinkingStudioModal()}
        />
      </div>
    </div>
  );
};

function useCoThinkingStudioStateHookStore() {
  return coThinkingStudioStoreRef;
}

import { coThinkingStudioStore as coThinkingStudioStoreRef } from '../../../core/store/coThinkingStudioStore';
