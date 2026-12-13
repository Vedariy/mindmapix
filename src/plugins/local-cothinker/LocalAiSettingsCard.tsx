// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Check, Cpu, RefreshCw } from 'lucide-react';
import React, { useState } from 'react';
import {
  discoverLocalLoopbackModels,
  localCoThinkerConfigStore,
  updateLocalCoThinkerConfig,
} from './localLlmClient';
import { isLoopbackHttpUrl } from './loopbackGuard';

export const LocalAiSettingsCard: React.FC = () => {
  const cfg = useStore(localCoThinkerConfigStore, (s) => s);
  const [urlDraft, setUrlDraft] = useState(cfg.baseUrl);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [probing, setProbing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urlValid = isLoopbackHttpUrl(urlDraft);

  const applyPreset = (preset: 'ollama' | 'lm-studio', url: string) => {
    setUrlDraft(url);
    setErrorMsg(null);
    updateLocalCoThinkerConfig({
      preset,
      baseUrl: url,
      enabled: true,
    });
  };

  const handleProbe = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!isLoopbackHttpUrl(urlDraft)) {
      setErrorMsg(
        'Разрешены только петлевые адреса этой машины (http://127.0.0.1 или http://localhost).',
      );
      return;
    }
    updateLocalCoThinkerConfig({ baseUrl: urlDraft });
    setProbing(true);
    try {
      const models = await discoverLocalLoopbackModels({ baseUrl: urlDraft });
      setDiscoveredModels(models);
      if (models.length > 0 && !models.includes(cfg.model)) {
        updateLocalCoThinkerConfig({ model: models[0]!, enabled: true });
      } else {
        updateLocalCoThinkerConfig({ enabled: true });
      }
      setStatusMsg(
        models.length > 0
          ? `Найдено локальных моделей: ${models.length}`
          : 'Сервер отвечает, но список моделей пуст (выполните ollama pull)',
      );
    } catch (err) {
      setErrorMsg(
        `Не удалось связаться с ${urlDraft} (${err instanceof Error ? err.message : 'ошибка'}). Для Ollama проверьте запуск с OLLAMA_ORIGINS="*".`,
      );
    } finally {
      setProbing(false);
    }
  };

  return (
    <div
      data-testid="local-cothinker-settings-card"
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <label className="app-settings-toggle-row">
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 650 }}>
            <Cpu size={14} style={{ color: '#10b981' }} />
            <span>Локальный контур на этой машине (Ollama / LM Studio)</span>
            <span className="badge">localhost</span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Данные карты обрабатываются строго внутри вашего компьютера (127.0.0.1) с нулевой передачей в интернет.
          </div>
        </div>
        <input
          type="checkbox"
          aria-label="Включить локальный контур сомыслителя"
          checked={cfg.enabled}
          onChange={(e) => updateLocalCoThinkerConfig({ enabled: e.target.checked })}
        />
      </label>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        <button
          type="button"
          className={`popup-chip ${cfg.preset === 'ollama' ? 'active' : ''}`}
          style={{ fontSize: 11.5 }}
          onClick={() => applyPreset('ollama', 'http://127.0.0.1:11434')}
        >
          Ollama (127.0.0.1:11434)
        </button>
        <button
          type="button"
          className={`popup-chip ${cfg.preset === 'lm-studio' ? 'active' : ''}`}
          style={{ fontSize: 11.5 }}
          onClick={() => applyPreset('lm-studio', 'http://127.0.0.1:1234')}
        >
          LM Studio / Local Server (127.0.0.1:1234)
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr auto', gap: 6 }}>
        <input
          type="text"
          aria-label="Локальный URL сервера"
          className="input-control"
          placeholder="http://127.0.0.1:11434"
          value={urlDraft}
          onChange={(e) => {
            const next = e.target.value;
            setUrlDraft(next);
            if (isLoopbackHttpUrl(next)) {
              setErrorMsg(null);
              updateLocalCoThinkerConfig({ baseUrl: next });
            }
          }}
        />

        {discoveredModels.length > 0 ? (
          <select
            aria-label="Локальная модель"
            className="input-control"
            value={cfg.model}
            onChange={(e) => updateLocalCoThinkerConfig({ model: e.target.value })}
          >
            {discoveredModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            aria-label="Имя локальной модели"
            className="input-control"
            placeholder="qwen2.5:7b"
            value={cfg.model}
            onChange={(e) => updateLocalCoThinkerConfig({ model: e.target.value })}
          />
        )}

        <button
          type="button"
          data-testid="local-cothinker-probe-btn"
          className="btn"
          style={{ height: 34, fontSize: 12, padding: '0 10px' }}
          disabled={probing}
          onClick={() => void handleProbe()}
        >
          <RefreshCw size={13} />
          <span>{probing ? 'Поиск…' : 'Проверить'}</span>
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
            Модель System 1 (поток, связки, повторы)
          </span>
          {discoveredModels.length > 0 ? (
            <select
              aria-label="Модель System 1"
              data-testid="local-system-one-model-input"
              className="input-control"
              value={cfg.systemOneModel ?? ''}
              onChange={(e) => updateLocalCoThinkerConfig({ systemOneModel: e.target.value })}
            >
              <option value="">Как основная ({cfg.model})</option>
              {discoveredModels.map((m) => (
                <option key={`s1-${m}`} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              aria-label="Модель System 1"
              data-testid="local-system-one-model-input"
              className="input-control"
              placeholder="По умолч. как основная (напр. qwen2.5:1.5b)"
              value={cfg.systemOneModel ?? ''}
              onChange={(e) => updateLocalCoThinkerConfig({ systemOneModel: e.target.value })}
            />
          )}
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
            Эмбеддинги (опционально)
          </span>
          <input
            type="text"
            aria-label="Локальная модель эмбеддингов"
            data-testid="local-embedding-model-input"
            className="input-control"
            placeholder="напр. bge-m3 / nomic-embed-text"
            value={cfg.embeddingModel ?? ''}
            onChange={(e) => updateLocalCoThinkerConfig({ embeddingModel: e.target.value })}
          />
        </label>
      </div>

      {!urlValid && (
        <div
          data-testid="local-cothinker-loopback-warning"
          style={{ fontSize: 11.5, color: 'var(--danger)' }}
        >
          В открытом локальном контуре разрешены только адреса localhost / 127.0.0.1 / [::1].
        </div>
      )}

      {statusMsg && (
        <div style={{ fontSize: 11.5, color: '#10b981', display: 'flex', alignItems: 'center', gap: 5 }}>
          <Check size={12} /> {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{errorMsg}</div>
      )}
    </div>
  );
};
