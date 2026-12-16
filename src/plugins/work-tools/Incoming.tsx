// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from 'react';
import { createSoilSeed } from '../../core/model/soilAndValences';
import { mapRepository } from '../../io/storage/mapRepository';

const incoming = new URLSearchParams(location.hash.slice(1)).get('shared')?.slice(0, 16000);
export function Incoming() {
  const modal = useRef<HTMLDialogElement>(null);
  const [text, set] = useState(incoming || '');
  const [busy, wait] = useState(false);
  const [error, notify] = useState('');
  useEffect(() => {
    if (incoming && location.hash.startsWith('#shared=')) {
      history.replaceState(history.state, '', location.pathname + location.search);
      modal.current?.showModal();
    }
  }, []);
  if (!incoming) return null;
  return (
    <dialog ref={modal} className="wt-incoming">
      <h3>Поделились с MindMapix</h3>
      <textarea
        rows={8}
        aria-label="Материал для Импульсов"
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      <div className="wt-row">
        <button disabled={busy} onClick={() => modal.current?.close()}>
          Отмена
        </button>
        <button
          disabled={!text.trim() || busy}
          onClick={async () => {
            wait(true);
            try {
              await mapRepository.saveSoilSeed(createSoilSeed({ text }));
              location.reload();
            } catch {
              notify('Не удалось записать. Скопируйте текст или повторите.');
              wait(false);
            }
          }}
        >
          В Импульсы
        </button>
      </div>
    </dialog>
  );
}
