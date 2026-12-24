// SPDX-License-Identifier: MIT

import { Mic, MicOff, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { SoilSeed } from '../../core/model/types';
import { formatLexiconString } from '../../core/model/uiLexicon';
import { getLocaleTag, useLanguage } from '../../core/model/interfaceLanguage';
import { useActiveUiLexicon } from '../../core/plugins/registry';
import { useAppSettings } from '../../core/store/appSettingsStore';
import { useDropSoilSeedMutation } from '../../io/queries/mapQueries';
import { SoilSeedGlyph } from './IntentionGlyphs';

export interface QuickSeedDropOverlayProps {
  open: boolean;
  onClose: () => void;
  workspaceId?: string;
  originMapId?: string;
  originMapTitle?: string;
  onSeedDropped?: (seed: SoilSeed) => void;
}

interface BrowserSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getBrowserSpeechRecognitionCtor(): (new () => BrowserSpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Невесомая капсула мгновенной фиксации мысли в фоновый буфер («Импульсы») по хоткею `⌥⇧S` (`Alt+Shift+S`)
 * без ухода с открытой карты и без принудительного выбора папки.
 */
export const QuickSeedDropOverlay: React.FC<QuickSeedDropOverlayProps> = ({
  open,
  onClose,
  workspaceId,
  originMapId,
  originMapTitle,
  onSeedDropped,
}) => {
  const { t } = useLanguage();
  const appSettings = useAppSettings();
  const lex = useActiveUiLexicon();
  const dropSeedMutation = useDropSoilSeedMutation();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);

  const speechSupported = Boolean(getBrowserSpeechRecognitionCtor());

  useEffect(() => {
    if (!open) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setListening(false);
      return;
    }
    setText('');
    setUsedVoice(false);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const toggleDictation = () => {
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang =
        appSettings.aiResponseLanguage === 'en'
          ? 'en-US'
          : appSettings.aiResponseLanguage === 'ru'
            ? 'ru-RU'
            : getLocaleTag();
      rec.interimResults = true;
      rec.continuous = false;
      const prefix = text.trim() ? `${text.trim()} ` : '';
      rec.onresult = (ev) => {
        let chunk = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i]?.[0];
          if (item?.transcript) chunk += item.transcript;
        }
        if (chunk.trim()) {
          setUsedVoice(true);
          setText(`${prefix}${chunk.trim()}`);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || dropSeedMutation.isPending) return;
    const saved = await dropSeedMutation.mutateAsync({
      text: cleaned,
      workspaceId,
      originMapId,
      originMapTitle,
      sourceKind: usedVoice ? 'voice' : 'typed',
    });
    setText('');
    onSeedDropped?.(saved);
    onClose();
  };

  return (
    <div
      className="quick-seed-drop-backdrop"
      data-testid="quick-seed-drop-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="quick-seed-drop-capsule"
        onSubmit={(e) => void handleSubmit(e)}
        aria-label={lex.quickDropAria}
      >
        <div className="quick-seed-drop-glyph" aria-hidden="true">
          <SoilSeedGlyph size={19} family={appSettings.intentionGlyphFamily} resonating />
        </div>

        <input
          ref={inputRef}
          type="text"
          data-testid="quick-seed-drop-input"
          className="quick-seed-drop-input"
          placeholder={
            originMapTitle
              ? formatLexiconString(lex.quickDropFromMapPlaceholder, { title: originMapTitle })
              : lex.quickDropPlaceholder
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />

        {speechSupported && (
          <button
            type="button"
            className={`dash-icon-btn ${listening ? 'is-recording-voice' : ''}`}
            onClick={toggleDictation}
            title={listening ? t('Остановить запись голоса') : lex.quickDropVoiceAria}
            aria-label={lex.quickDropVoiceAria}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        )}

        <button
          type="submit"
          data-testid="quick-seed-drop-submit"
          className="btn btn-primary quick-seed-drop-btn"
          disabled={!text.trim() || dropSeedMutation.isPending}
        >
          <span>{lex.bufferDropActionShort}</span>
        </button>

        <button
          type="button"
          className="dash-icon-btn"
          onClick={onClose}
          title={t('Закрыть (Esc)')}
          aria-label={lex.quickDropCloseAria}
        >
          <X size={15} />
        </button>
      </form>
    </div>
  );
};
