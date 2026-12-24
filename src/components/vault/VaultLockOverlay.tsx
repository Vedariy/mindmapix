// SPDX-License-Identifier: MIT
import React, { useRef, useState } from 'react';
import { Download, KeyRound, LockKeyhole, LogOut, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  decryptOmxWithPasskeyPrf,
  decryptOmxWithPassword,
} from '../../io/omx/encryptedOmx';
import {
  authenticateOmxPasskey,
  findMatchingPasskeys,
} from '../../io/omx/omxPasskey';
import {
  type EphemeralVaultSnapshot,
  getEphemeralLockedBytes,
  unlockEphemeralSession,
} from '../../io/storage/ephemeralVaultSession';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import './vault.css';

interface VaultLockOverlayProps {
  session: EphemeralVaultSnapshot;
  dark: boolean;
  onUnlocked: () => void;
  onCloseVault: () => void;
}

export const VaultLockOverlay: React.FC<VaultLockOverlayProps> = ({
  session,
  dark,
  onUnlocked,
  onCloseVault,
}) => {
  const { t, format } = useLanguage();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controllerRef = useRef(new AbortController());

  const matchingPasskeys = findMatchingPasskeys(session.header);
  const lockedBytes = getEphemeralLockedBytes(session.sessionId);

  async function unlockByPassword(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !lockedBytes) return;
    if (!password.length) {
      setError(t('Введите пароль.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const unlocked = await decryptOmxWithPassword(lockedBytes, password);
      unlockEphemeralSession(session.sessionId, unlocked);
      setPassword('');
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Неверный пароль.'));
    } finally {
      setBusy(false);
    }
  }

  async function unlockByPasskey() {
    const pk = matchingPasskeys[0];
    if (busy || !lockedBytes || !pk) return;
    controllerRef.current.abort();
    const ctrl = (controllerRef.current = new AbortController());
    setBusy(true);
    setError('');
    try {
      const prf = await authenticateOmxPasskey(pk.binding, ctrl.signal);
      const unlocked = await decryptOmxWithPasskeyPrf(lockedBytes, pk.binding.id, prf);
      ctrl.signal.throwIfAborted();
      unlockEphemeralSession(session.sessionId, unlocked);
      onUnlocked();
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? t('Запрос Passkey отменён.')
            : t('Не удалось разблокировать через Passkey. Введите пароль.'),
        );
      }
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  function downloadLockedArchive() {
    if (!lockedBytes) return;
    const copy = new Uint8Array(lockedBytes.byteLength);
    copy.set(lockedBytes);
    triggerFileDownload(
      new Blob([copy], { type: 'application/octet-stream' }),
      session.fileName.endsWith('.omx') ? session.fileName : `${session.fileName}.omx`,
    );
  }

  function handleCloseClick() {
    if (
      session.dirty &&
      !window.confirm(
        t('В памяти есть несохранённые на диск правки. Закрыть сейф и очистить их безвозвратно?'),
      )
    ) {
      return;
    }
    controllerRef.current.abort();
    onCloseVault();
  }

  return (
    <div
      className={'mm-vault-lock-screen' + (dark ? ' dark' : '')}
      role="dialog"
      aria-modal="true"
      aria-label={t('Сейф заблокирован')}
    >
      <div className="mm-vault-lock-card">
        <div className="mm-vault-lock-head">
          <LockKeyhole size={22} />
          <h1>{t('Сейф заблокирован')}</h1>
        </div>

        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
          {format('Файл {fileName} скрыт, открытый текст и ключ удалены из памяти.', { fileName: session.fileName })}{' '}
          {session.dirty
            ? t('Несохранённые правки перешифрованы в буфер памяти — после разблокировки вы сможете сохранить их (⌘S).')
            : t('Все изменения записаны на диск.')}
        </p>

        {matchingPasskeys.length > 0 && (
          <button
            type="button"
            className="mm-vault-btn primary"
            disabled={busy || !lockedBytes}
            onClick={() => void unlockByPasskey()}
          >
            <ShieldCheck size={16} />
            {t('Разблокировать с Passkey')}
          </button>
        )}

        <form onSubmit={(e) => void unlockByPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="mm-vault-label">
            {t('Пароль файла')}
            <input
              className="mm-vault-input"
              type="password"
              autoComplete="current-password"
              disabled={busy || !lockedBytes}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus={matchingPasskeys.length === 0}
            />
          </label>
          {error && <p className="mm-vault-alert" role="alert">{error}</p>}
          <div className="mm-vault-actions">
            <button
              type="submit"
              className={'mm-vault-btn' + (matchingPasskeys.length === 0 ? ' primary' : '')}
              disabled={busy || !lockedBytes}
            >
              <KeyRound size={15} />
              {busy ? t('Проверяем…') : t('Разблокировать')}
            </button>
            {lockedBytes && (
              <button type="button" className="mm-vault-btn" disabled={busy} onClick={downloadLockedArchive}>
                <Download size={15} />
                {t('Скачать .omx')}
              </button>
            )}
            <button type="button" className="mm-vault-btn danger" disabled={busy} onClick={handleCloseClick}>
              <LogOut size={15} />
              {t('Закрыть')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
