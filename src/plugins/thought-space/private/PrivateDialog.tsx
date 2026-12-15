// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LockKeyhole, ShieldCheck, X, Download } from 'lucide-react';
import { triggerFileDownload } from '../../../io/exporters/pngExporter';
import { available, register, authenticate, type Binding } from './passkey';
import {
  load,
  commit,
  parseArchive,
  maxArchive,
  recover,
  recoveryCode,
  provision,
  unlock,
  type Entry,
  type Session,
  Conflict,
} from './vault';
import { PrivateEntries, type Targets } from './PrivateEntries';
import './private.css';

type Step = 'loading' | 'locked' | 'setup' | 'confirm' | 'recover' | 'verify' | 'open';

export default function PrivateDialog(props: Targets & { close: () => void; dark: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const controller = useRef(new AbortController());
  const [step, setStep] = useState<Step>('loading');
  const [saved, setSaved] = useState<string>();
  const [incoming, setIncoming] = useState<File>();
  const [binding, setBinding] = useState<Binding>();
  const [code, setCode] = useState('');
  const [input, setInput] = useState('');
  const [candidate, setCandidate] = useState('');
  const [restored, setRestored] = useState<Entry[]>([]);
  const [session, setSession] = useState<Session>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const closeRef = useRef(props.close);
  closeRef.current = props.close;
  const capable = available();

  useEffect(() => {
    const el = dialog.current!;
    const guard = (controller.current = new AbortController());
    const lock = () => {
      guard.abort();
      el.close?.();
      closeRef.current();
    };
    const visibility = () => {
      if (document.hidden) lock();
    };
    let timer: number;
    const activity = () => {
      clearTimeout(timer);
      timer = window.setTimeout(lock, 180000);
    };
    activity();
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    el.addEventListener('keydown', activity);
    el.addEventListener('pointerdown', activity);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', lock);
    window.addEventListener('beforeprint', lock);
    window.addEventListener('mindmapix:present', lock);
    load()
      .then((value) => {
        if (guard.signal.aborted) return;
        setSaved(value);
        setStep(value !== undefined ? 'locked' : 'setup');
      })
      .catch(() => setError('Хранилище браузера недоступно. Открытые данные не сохраняются.'));
    return () => {
      guard.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', lock);
      window.removeEventListener('beforeprint', lock);
      window.removeEventListener('mindmapix:present', lock);
      el.removeEventListener('keydown', activity);
      el.removeEventListener('pointerdown', activity);
      el.close?.();
    };
  }, []);

  async function run(action: (signal: AbortSignal) => Promise<void>, message: string) {
    if (busy) return;
    const signal = controller.current.signal;
    setBusy(true);
    setError('');
    try {
      await action(signal);
    } catch (e) {
      if (!signal.aborted)
        setError(
          e instanceof Conflict
            ? 'Хранилище изменилось в другой вкладке. Закройте панель и откройте её заново.'
            : e instanceof DOMException && e.name === 'NotAllowedError'
              ? 'Запрос отменён или ключ недоступен. Проверьте поддержку ML-DSA-65 и PRF.'
              : message,
        );
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function enroll() {
    void run(async (signal) => {
      const created = await register(signal);
      const secret = await recoveryCode();
      signal.throwIfAborted();
      setBinding(created);
      setCode(secret);
      setStep('confirm');
    }, 'Не удалось настроить passkey. Нужен ключ с ML-DSA-65 и PRF. Другие алгоритмы не используются.');
  }

  function prepare() {
    void run(async (signal) => {
      if (input.trim() !== code) {
        setError('Код не совпадает. Проверьте сохранённую копию.');
        return;
      }
      const secret = await authenticate(binding!, signal);
      const next = await provision(binding!, secret, input.trim(), restored);
      signal.throwIfAborted();
      setCandidate(next);
      setCode('');
      setInput('');
      setRestored([]);
      setStep('verify');
    }, 'Проверка подписи, PRF или кода не пройдена. Личное хранилище не изменено.');
  }

  function enter() {
    void run(async (signal) => {
      const source = candidate || saved!;
      const prf = await authenticate(parseArchive(source).header.binding, signal);
      const opened = await unlock(source, prf);
      signal.throwIfAborted();
      if (candidate) await commit(saved, source, signal);
      signal.throwIfAborted();
      setSession(opened);
      setStep('open');
    }, 'Не удалось открыть личное. Проверьте ключ, адрес сайта и целостность архива.');
  }

  function restore() {
    void run(async (signal) => {
      if (incoming && incoming.size > maxArchive) throw Error();
      const source = incoming ? await incoming.text() : saved!;
      const opened = await recover(source, input);
      signal.throwIfAborted();
      setRestored(opened.entries);
      setInput('');
      setIncoming(undefined);
      setStep('setup');
    }, 'Архив или код не прошёл проверку. Существующие данные не изменены.');
  }

  function exit() {
    controller.current.abort();
    props.close();
  }

  return createPortal(
    <dialog
      className={'mm-private' + (props.dark ? ' dark' : '')}
      ref={dialog}
      aria-label="Личное хранилище"
      role="dialog"
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        exit();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if ((e.metaKey || e.ctrlKey) && ['s', 'o', 'p'].includes(e.key.toLowerCase()))
          e.preventDefault();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onDrop={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <header>
        <LockKeyhole size={18} />
        <strong>Только я</strong>
        <button aria-label="Закрыть личное" title="Закрыть личное" onClick={exit}>
          <X size={18} />
        </button>
      </header>
      {step === 'open' && session ? (
        <PrivateEntries {...props} session={session} signal={controller.current.signal} />
      ) : (
        <fieldset disabled={busy} aria-busy={busy}>
          {step === 'loading' && !error && <p>Проверяем хранилище…</p>}
          {step === 'setup' && (
            <>
              <h2>
                {saved !== undefined || restored.length
                  ? 'Привяжите новый passkey'
                  : 'Личное пространство'}
              </h2>
              <p>
                Личные мысли и связи хранятся отдельно в этом браузере. Участники карты и ИИ их не
                увидят. В обычные резервные копии они не входят.
              </p>
              <p>
                Для переноса сохраните личный архив и отдельно код восстановления. Без ключа и кода
                вернуть доступ невозможно.
              </p>
              {(saved !== undefined || restored.length > 0) && (
                <p>
                  Восстановлено записей для переноса — {restored.length}. После проверки нового
                  ключа сохраните новый архив и код.
                </p>
              )}
              <button className="primary" disabled={!capable} onClick={enroll}>
                <ShieldCheck size={17} />
                Создать passkey
              </button>
            </>
          )}
          {step === 'locked' && (
            <>
              <h2>Личное закрыто</h2>
              <p>
                Подтвердите доступ, чтобы увидеть свои записи. В общей карте ничего не изменится.
              </p>
              <button className="primary" disabled={!capable} onClick={enter}>
                Открыть с passkey
              </button>
              <button
                onClick={() => triggerFileDownload(new Blob([saved!]), 'mindmapix-private.json')}
              >
                <Download size={16} />
                Скачать зашифрованную копию
              </button>
            </>
          )}
          {(step === 'locked' || step === 'setup') && (
            <>
              <small>
                Требуется passkey с постквантовой подписью ML-DSA-65 и расширением PRF на сайте{' '}
                {location.host}.
              </small>
              {!capable && (
                <p role="alert">
                  WebAuthn недоступен. Откройте приложение напрямую через HTTPS или localhost.
                </p>
              )}
              <button
                onClick={() => {
                  setError('');
                  setStep('recover');
                }}
              >
                {saved !== undefined ? 'Восстановить доступ по коду' : 'Восстановить из архива'}
              </button>
            </>
          )}
          {step === 'confirm' && (
            <>
              <h2>Сохраните код отдельно</h2>
              <p>
                Любой человек с этим кодом и архивом сможет прочитать записи без вашего passkey. Код
                показывается один раз.
              </p>
              <code>{code}</code>
              <label>
                Введите сохранённый код
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </label>
              <button className="primary" disabled={!input.trim()} onClick={prepare}>
                Проверить код и passkey
              </button>
            </>
          )}
          {step === 'verify' && (
            <>
              <h2>Проверьте повторный вход</h2>
              <p>
                Ещё раз подтвердите доступ. Хранилище будет записано только после успешной
                расшифровки.
              </p>
              <button className="primary" onClick={enter}>
                Подтвердить и открыть
              </button>
            </>
          )}
          {step === 'recover' && (
            <>
              <h2>Восстановить доступ</h2>
              {saved === undefined ? (
                <label>
                  Зашифрованный личный архив
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => setIncoming(e.target.files?.[0])}
                  />
                </label>
              ) : (
                <p>
                  Откроем локальную копию и проверим новый passkey. Для добавления записей из
                  другого архива сначала откройте хранилище.
                </p>
              )}
              <label>
                Код восстановления
                <input
                  type="password"
                  autoComplete="off"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!capable || !input.trim() || (saved === undefined && !incoming)}
                onClick={restore}
              >
                Проверить и продолжить
              </button>
            </>
          )}
          {busy && <small role="status">Проверяем доступ…</small>}
          {error && <p role="alert">{error}</p>}
        </fieldset>
      )}
      <footer>Автоблокировка через 3 минуты бездействия или при скрытии вкладки.</footer>
    </dialog>,
    document.body,
  );
}
