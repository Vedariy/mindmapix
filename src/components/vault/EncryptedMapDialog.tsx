// SPDX-License-Identifier: MIT
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, X } from 'lucide-react';
import {
  type Bytes,
  type EncryptedOmxHeader,
  MIN_PASSWORD_LENGTH,
  addPasskeyEnvelopeWithPassword,
  decryptOmxWithPasskeyPrf,
  decryptOmxWithPassword,
  encryptOmxPayload,
  inspectEncryptedOmxHeader,
  rotateEncryptedOmxKeys,
  toOwnBytes,
} from '../../io/omx/encryptedOmx';
import {
  authenticateOmxPasskey,
  describePasskeyUnavailable,
  findMatchingPasskeys,
  omxPasskeyAvailability,
  registerOmxPasskey,
} from '../../io/omx/omxPasskey';
import {
  type WritableFileHandleLike,
  saveBytesWithEphemeralHandle,
} from '../../io/storage/localFileSync';
import { useLanguage } from '../../core/model/interfaceLanguage';
import './vault.css';

export interface EncryptedUnlockResult {
  omxZipBytes: Bytes;
  header: EncryptedOmxHeader;
  fileKey: CryptoKey;
  lockedBytes: Bytes;
  fileName: string;
  fileHandle: WritableFileHandleLike | null;
}

export type EncryptedMapDialogProps =
  | {
      mode: 'encrypt';
      dark: boolean;
      suggestedFileName: string;
      getOmxZipBytes: () => Uint8Array;
      canOfferSafeMigration?: boolean;
      onClose: () => void;
      onEncryptedAndSaved?: (result: {
        bytes: Bytes;
        header: EncryptedOmxHeader;
        fileKey: CryptoKey;
        fileName: string;
        fileHandle: WritableFileHandleLike | null;
        omxZipBytes: Uint8Array;
      }) => void;
      onSwitchToSafeAndDeleteLocal?: (result: {
        bytes: Bytes;
        header: EncryptedOmxHeader;
        fileKey: CryptoKey;
        fileName: string;
        fileHandle: WritableFileHandleLike | null;
        omxZipBytes: Uint8Array;
      }) => Promise<void>;
    }
  | {
      mode: 'unlock';
      dark: boolean;
      fileName: string;
      encryptedBytes: Uint8Array;
      fileHandle: WritableFileHandleLike | null;
      onClose: () => void;
      onUnlocked: (result: EncryptedUnlockResult) => void;
    }
  | {
      mode: 'keys';
      dark: boolean;
      fileName: string;
      header: EncryptedOmxHeader;
      getOmxZipBytes: () => Uint8Array | null;
      onClose: () => void;
      onKeysUpdated: (next: {
        bytes: Bytes;
        header: EncryptedOmxHeader;
        fileKey: CryptoKey;
      }) => Promise<void>;
    };

export const EncryptedMapDialog: React.FC<EncryptedMapDialogProps> = (props) => {
  const { t, format } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const controllerRef = useRef(new AbortController());
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [withPasskey, setWithPasskey] = useState(false);
  const [keysTab, setKeysTab] = useState<'add-passkey' | 'rotate'>('add-passkey');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [savedOutcome, setSavedOutcome] = useState<{
    bytes: Bytes;
    header: EncryptedOmxHeader;
    fileKey: CryptoKey;
    fileName: string;
    fileHandle: WritableFileHandleLike | null;
    omxZipBytes: Uint8Array;
  } | null>(null);

  const passkeyAvail = omxPasskeyAvailability();

  const unlockHeader =
    props.mode === 'unlock'
      ? (() => {
          try {
            return inspectEncryptedOmxHeader(props.encryptedBytes);
          } catch {
            return null;
          }
        })()
      : null;

  const matchingUnlockPasskeys = unlockHeader ? findMatchingPasskeys(unlockHeader) : [];

  useEffect(() => {
    const el = dialogRef.current;
    const guard = (controllerRef.current = new AbortController());
    if (el?.showModal) el.showModal();
    else el?.setAttribute('open', '');
    return () => {
      guard.abort();
      el?.close?.();
    };
  }, []);

  function closeSafely() {
    controllerRef.current.abort();
    closeRef.current();
  }

  async function runGuarded(action: (signal: AbortSignal) => Promise<void>, fallbackMsg: string) {
    if (busy) return;
    const signal = controllerRef.current.signal;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await action(signal);
    } catch (err) {
      if (!signal.aborted) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setError(t('Запрос Passkey отменён или ключ не поддерживает ES256 + PRF.'));
        } else {
          setError(err instanceof Error && err.message ? err.message : fallbackMsg);
        }
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        setStatus('');
      }
    }
  }

  async function handleEncryptSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (props.mode !== 'encrypt') return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(format('Минимальная длина пароля — {min} символов.', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('Пароли не совпадают.'));
      return;
    }
    await runGuarded(async (signal) => {
      const passkeys = [];
      if (withPasskey) {
        setStatus(t('Подтвердите Passkey (создание и проверка PRF)…'));
        const registered = await registerOmxPasskey(signal);
        passkeys.push(registered);
      }
      setStatus(t('Шифруем карту (PBKDF2 600 000 + AES-256-GCM)…'));
      const omxZipBytes = props.getOmxZipBytes();
      const encrypted = await encryptOmxPayload(omxZipBytes, {
        password,
        passkeys: passkeys.length > 0 ? passkeys : undefined,
      });
      signal.throwIfAborted();
      setStatus(t('Сохраняем зашифрованный файл…'));
      const outcome = await saveBytesWithEphemeralHandle({
        bytes: encrypted.bytes,
        suggestedFileName: props.suggestedFileName,
        forcePicker: true,
      });
      signal.throwIfAborted();
      if (outcome.mode === 'cancelled') {
        return;
      }
      const saved = {
        bytes: encrypted.bytes,
        header: encrypted.header,
        fileKey: encrypted.fileKey,
        fileName: outcome.fileName,
        fileHandle: outcome.handle,
        omxZipBytes,
      };
      props.onEncryptedAndSaved?.(saved);
      setPassword('');
      setConfirmPassword('');
      if (props.canOfferSafeMigration && props.onSwitchToSafeAndDeleteLocal) {
        setSavedOutcome(saved);
      } else {
        closeSafely();
      }
    }, t('Не удалось зашифровать и сохранить файл карты.'));
  }

  async function handleUnlockPassword(e: React.FormEvent) {
    e.preventDefault();
    if (props.mode !== 'unlock') return;
    if (!password.length) {
      setError(t('Введите пароль.'));
      return;
    }
    await runGuarded(async (signal) => {
      setStatus(t('Проверяем пароль и расшифровываем карту…'));
      const lockedBytes = toOwnBytes(props.encryptedBytes);
      const unlocked = await decryptOmxWithPassword(lockedBytes, password);
      signal.throwIfAborted();
      setPassword('');
      props.onUnlocked({
        ...unlocked,
        lockedBytes,
        fileName: props.fileName,
        fileHandle: props.fileHandle,
      });
      closeSafely();
    }, t('Неверный пароль или повреждённый файл .omx.'));
  }

  async function handleUnlockPasskey(credentialId: string) {
    if (props.mode !== 'unlock' || !unlockHeader) return;
    const envelope = unlockHeader.passkeys?.find((p) => p.binding.id === credentialId);
    if (!envelope) return;
    await runGuarded(async (signal) => {
      setStatus(t('Подтвердите Passkey…'));
      const prf = await authenticateOmxPasskey(envelope.binding, signal);
      setStatus(t('Расшифровываем карту…'));
      const lockedBytes = toOwnBytes(props.encryptedBytes);
      const unlocked = await decryptOmxWithPasskeyPrf(lockedBytes, envelope.binding.id, prf);
      signal.throwIfAborted();
      props.onUnlocked({
        ...unlocked,
        lockedBytes,
        fileName: props.fileName,
        fileHandle: props.fileHandle,
      });
      closeSafely();
    }, t('Не удалось открыть файл с помощью Passkey. Попробуйте пароль.'));
  }

  async function handleAddPasskey(e: React.FormEvent) {
    e.preventDefault();
    if (props.mode !== 'keys') return;
    if (!password.length) {
      setError(t('Введите текущий пароль файла для подтверждения.'));
      return;
    }
    await runGuarded(async (signal) => {
      const omxZip = props.getOmxZipBytes();
      if (!omxZip) throw new Error(t('Карта заблокирована.'));
      setStatus(t('Создаём и проверяем Passkey для этого сайта…'));
      const newPasskey = await registerOmxPasskey(signal);
      setStatus(t('Добавляем конверт Passkey без потери других доменов…'));
      const updated = await addPasskeyEnvelopeWithPassword(
        omxZip,
        props.header,
        password,
        newPasskey,
      );
      signal.throwIfAborted();
      await props.onKeysUpdated(updated);
      setPassword('');
      closeSafely();
    }, t('Не удалось привязать Passkey. Проверьте текущий пароль и поддержку ES256 + PRF.'));
  }

  async function handleRotateKeys(e: React.FormEvent) {
    e.preventDefault();
    if (props.mode !== 'keys') return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(
        format('Минимальная длина нового пароля — {min} символов.', { min: MIN_PASSWORD_LENGTH }),
      );
      return;
    }
    if (password !== confirmPassword) {
      setError(t('Пароли не совпадают.'));
      return;
    }
    await runGuarded(async (signal) => {
      const omxZip = props.getOmxZipBytes();
      if (!omxZip) throw new Error(t('Карта заблокирована.'));
      const passkeys = [];
      if (withPasskey) {
        setStatus(t('Привязываем новый Passkey для этого сайта…'));
        passkeys.push(await registerOmxPasskey(signal));
      }
      setStatus(t('Выполняем ротацию ключа и перешифровываем файл…'));
      const rotated = await rotateEncryptedOmxKeys(omxZip, {
        password,
        passkeys: passkeys.length > 0 ? passkeys : undefined,
      });
      signal.throwIfAborted();
      await props.onKeysUpdated(rotated);
      setPassword('');
      setConfirmPassword('');
      closeSafely();
    }, t('Не удалось сменить ключи файла.'));
  }

  const title =
    props.mode === 'encrypt'
      ? t('Сохранить с шифрованием (.omx)')
      : props.mode === 'unlock'
        ? format('Открыть защищённую карту · {name}', { name: props.fileName })
        : format('Ключи шифрования · {name}', { name: props.fileName });

  const currentOrigin = typeof location !== 'undefined' ? location.origin : '';

  return createPortal(
    <dialog
      ref={dialogRef}
      className={'mm-vault-dialog' + (props.dark ? ' dark' : '')}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) closeSafely();
      }}
    >
      <header className="mm-vault-header">
        <LockKeyhole size={18} />
        <strong>{title}</strong>
        <button
          type="button"
          className="mm-vault-close"
          aria-label={t('Закрыть')}
          disabled={busy}
          onClick={closeSafely}
        >
          <X size={17} />
        </button>
      </header>

      <div className="mm-vault-body">
        {props.mode === 'encrypt' && savedOutcome ? (
          <div className="mm-vault-card">
            <p className="mm-vault-ok">
              {format('Зашифрованный файл {name} сохранён на диск.', {
                name: savedOutcome.fileName,
              })}
            </p>
            <p>
              {t(
                'Открытая рабочая копия карты всё ещё находится в локальной библиотеке этого браузера (IndexedDB). Вы можете перейти в Сейф-режим (только RAM) и удалить открытую копию из браузера.',
              )}
            </p>
            <div className="mm-vault-actions">
              <button
                type="button"
                className="mm-vault-btn primary"
                disabled={busy}
                onClick={() =>
                  void runGuarded(async () => {
                    await props.onSwitchToSafeAndDeleteLocal?.(savedOutcome);
                    closeSafely();
                  }, t('Не удалось переключиться в Сейф-режим.'))
                }
              >
                <ShieldCheck size={16} />
                {t('Перейти в Сейф и удалить открытую копию')}
              </button>
              <button type="button" className="mm-vault-btn" disabled={busy} onClick={closeSafely}>
                {t('Оставить в библиотеке')}
              </button>
            </div>
            {error && <p className="mm-vault-alert" role="alert">{error}</p>}
          </div>
        ) : props.mode === 'encrypt' ? (
          <form onSubmit={(e) => void handleEncryptSubmit(e)}>
            <fieldset disabled={busy}>
              <p>
                {t(
                  'Архив .omx (текст, заметки, структура и все вложения) шифруется целиком алгоритмом AES-256-GCM. Забытый пароль восстановить невозможно.',
                )}
              </p>

              <label className="mm-vault-label">
                {format('Пароль (от {min} символов)', { min: MIN_PASSWORD_LENGTH })}
                <div className="mm-vault-input-row">
                  <input
                    className="mm-vault-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('Надёжная парольная фраза')}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="mm-vault-btn"
                    aria-label={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <label className="mm-vault-label">
                {t('Повторите пароль')}
                <input
                  className="mm-vault-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>

              <div className="mm-vault-card">
                <label className="mm-vault-check">
                  <input
                    type="checkbox"
                    checked={withPasskey}
                    disabled={!passkeyAvail.ok}
                    onChange={(e) => setWithPasskey(e.target.checked)}
                  />
                  <span>
                    <strong>
                      {t('Также привязать Passkey (Touch ID / YubiKey, ES256 + PRF)')}
                    </strong>
                    <br />
                    <span className="mm-vault-note">
                      {passkeyAvail.ok
                        ? format(
                            'Для сайта {origin}. В открытый заголовок файла запишутся origin, ID и открытый ключ Passkey (название и текст карты всегда скрыты). Позже можно добавить Passkey для других доменов.',
                            { origin: currentOrigin },
                          )
                        : describePasskeyUnavailable(passkeyAvail.reason)}
                    </span>
                  </span>
                </label>
              </div>

              {status && <small className="mm-vault-note" role="status">{status}</small>}
              {error && <p className="mm-vault-alert" role="alert">{error}</p>}

              <div className="mm-vault-actions">
                <button type="submit" className="mm-vault-btn primary">
                  <LockKeyhole size={15} />
                  {t('Зашифровать и сохранить')}
                </button>
                <button type="button" className="mm-vault-btn" onClick={closeSafely}>
                  {t('Отмена')}
                </button>
              </div>
            </fieldset>
          </form>
        ) : props.mode === 'unlock' ? (
          !unlockHeader ? (
            <>
              <p className="mm-vault-alert" role="alert">
                {t('Зашифрованный файл .omx повреждён или имеет неподдерживаемую версию формата.')}
              </p>
              <div className="mm-vault-actions">
                <button type="button" className="mm-vault-btn" onClick={closeSafely}>
                  {t('Закрыть')}
                </button>
              </div>
            </>
          ) : (
            <fieldset disabled={busy}>
              <p>
                {t(
                  'Карта откроется в Сейф-режиме (только в RAM): без записи в IndexedDB, без снимков, превью, «Почвы», ИИ и P2P.',
                )}
              </p>

              {matchingUnlockPasskeys.length > 0 && (
                <div className="mm-vault-card">
                  <button
                    type="button"
                    className="mm-vault-btn primary"
                    onClick={() => void handleUnlockPasskey(matchingUnlockPasskeys[0]!.binding.id)}
                  >
                    <ShieldCheck size={16} />
                    {format('Открыть с Passkey ({origin})', { origin: currentOrigin })}
                  </button>
                  <span className="mm-vault-note">
                    {t('Или введите резервный пароль ниже.')}
                  </span>
                </div>
              )}

              {matchingUnlockPasskeys.length === 0 && (unlockHeader.passkeys?.length ?? 0) > 0 && (
                <div className="mm-vault-card">
                  <span className="mm-vault-note">
                    {!passkeyAvail.ok
                      ? describePasskeyUnavailable(passkeyAvail.reason)
                      : format(
                          'Passkey в этом файле привязан к другому адресу ({origins}). Откройте по паролю — после входа можно добавить Passkey для {currentOrigin}.',
                          {
                            origins: unlockHeader.passkeys!.map((p) => p.binding.origin).join(', '),
                            currentOrigin,
                          },
                        )}
                  </span>
                </div>
              )}

              <form onSubmit={(e) => void handleUnlockPassword(e)} style={{ display: 'contents' }}>
                <label className="mm-vault-label">
                  {t('Пароль файла')}
                  <div className="mm-vault-input-row">
                    <input
                      className="mm-vault-input"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoFocus={matchingUnlockPasskeys.length === 0}
                    />
                    <button
                      type="button"
                      className="mm-vault-btn"
                      aria-label={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                {status && <small className="mm-vault-note" role="status">{status}</small>}
                {error && <p className="mm-vault-alert" role="alert">{error}</p>}

                <div className="mm-vault-actions">
                  <button
                    type="submit"
                    className={
                      'mm-vault-btn' + (matchingUnlockPasskeys.length === 0 ? ' primary' : '')
                    }
                  >
                    <KeyRound size={15} />
                    {t('Открыть по паролю')}
                  </button>
                  <button type="button" className="mm-vault-btn" onClick={closeSafely}>
                    {t('Отмена')}
                  </button>
                </div>
              </form>
            </fieldset>
          )
        ) : (
          <fieldset disabled={busy}>
            <div className="mm-vault-card">
              <strong style={{ fontSize: 12.5 }}>
                {format('Привязанные Passkey ({count} из 8)', {
                  count: props.header.passkeys?.length ?? 0,
                })}
              </strong>
              {(props.header.passkeys?.length ?? 0) === 0 ? (
                <span className="mm-vault-note">
                  {t('Сейчас файл защищён только паролем (открывается на любом сайте и устройстве).')}
                </span>
              ) : (
                <div className="mm-vault-origins">
                  {props.header.passkeys!.map((pk) => (
                    <span
                      key={pk.binding.id}
                      className={
                        'mm-vault-origin-pill' +
                        (pk.binding.origin === currentOrigin ? ' current' : '')
                      }
                    >
                      <ShieldCheck size={12} />
                      {pk.binding.origin}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="mm-vault-tabs">
              <button
                type="button"
                className={'mm-vault-tab' + (keysTab === 'add-passkey' ? ' active' : '')}
                onClick={() => {
                  setKeysTab('add-passkey');
                  setError('');
                }}
              >
                {t('Добавить Passkey для этого сайта')}
              </button>
              <button
                type="button"
                className={'mm-vault-tab' + (keysTab === 'rotate' ? ' active' : '')}
                onClick={() => {
                  setKeysTab('rotate');
                  setError('');
                }}
              >
                {t('Сменить пароль / сбросить ключи')}
              </button>
            </div>

            {keysTab === 'add-passkey' ? (
              <form onSubmit={(e) => void handleAddPasskey(e)} style={{ display: 'contents' }}>
                <p>
                  {passkeyAvail.ok
                    ? format(
                        'Привяжет Passkey для {origin} к существующему ключу файла. Привязки других доменов (например localhost или vedariy.github.io) сохранятся.',
                        { origin: currentOrigin },
                      )
                    : describePasskeyUnavailable(passkeyAvail.reason)}
                </p>
                <label className="mm-vault-label">
                  {t('Текущий пароль файла (для подтверждения)')}
                  <input
                    className="mm-vault-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={!passkeyAvail.ok}
                  />
                </label>
                {status && <small className="mm-vault-note" role="status">{status}</small>}
                {error && <p className="mm-vault-alert" role="alert">{error}</p>}
                <div className="mm-vault-actions">
                  <button
                    type="submit"
                    className="mm-vault-btn primary"
                    disabled={!passkeyAvail.ok || !password.length}
                  >
                    <ShieldCheck size={15} />
                    {format('Привязать Passkey для {origin}', { origin: currentOrigin })}
                  </button>
                  <button type="button" className="mm-vault-btn" onClick={closeSafely}>
                    {t('Закрыть')}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(e) => void handleRotateKeys(e)} style={{ display: 'contents' }}>
                <p>
                  {t(
                    'Создаст новый ключ файла (`vaultId` и `fileKey`). Старый пароль и Passkey со всех других доменов перестанут открывать новые сохранения этого файла.',
                  )}
                </p>
                <label className="mm-vault-label">
                  {format('Новый пароль (от {min} символов)', { min: MIN_PASSWORD_LENGTH })}
                  <input
                    className="mm-vault-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <label className="mm-vault-label">
                  {t('Повторите новый пароль')}
                  <input
                    className="mm-vault-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </label>
                <label className="mm-vault-check">
                  <input
                    type="checkbox"
                    checked={withPasskey}
                    disabled={!passkeyAvail.ok}
                    onChange={(e) => setWithPasskey(e.target.checked)}
                  />
                  <span>
                    {format('Привязать новый Passkey для {origin}', { origin: currentOrigin })}
                    {!passkeyAvail.ok ? ` (${describePasskeyUnavailable(passkeyAvail.reason)})` : ''}
                  </span>
                </label>
                {status && <small className="mm-vault-note" role="status">{status}</small>}
                {error && <p className="mm-vault-alert" role="alert">{error}</p>}
                <div className="mm-vault-actions">
                  <button type="submit" className="mm-vault-btn primary">
                    <KeyRound size={15} />
                    {t('Сменить ключи и перешифровать')}
                  </button>
                  <button type="button" className="mm-vault-btn" onClick={closeSafely}>
                    {t('Отмена')}
                  </button>
                </div>
              </form>
            )}
          </fieldset>
        )}
      </div>
    </dialog>,
    document.body,
  );
};
