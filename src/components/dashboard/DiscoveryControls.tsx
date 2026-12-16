// SPDX-License-Identifier: MIT
import { useState } from 'react';
import { Star, Trash2, Link2, Undo2 } from 'lucide-react';
import type { FoundMap, StarPreferences } from '../../io/storage/discovery';

export type StarAction = 'primary' | 'hide' | 'trash' | 'symlink';

export function DiscoveryControls({
  file,
  copies,
  primary,
  disabled,
  act,
}: {
  file: FoundMap;
  copies: FoundMap[];
  primary?: FoundMap;
  disabled: boolean;
  act: (action: StarAction, keep?: FoundMap) => void;
}) {
  const [confirm, setConfirm] = useState<'trash' | 'symlink'>();
  const main = primary === file;
  const other = (!main && primary) || copies.find((c) => c !== file);
  const managed = !!file.manageable && !!other?.manageable;
  const removeLabel = other
    ? managed
      ? 'Переместить копию в корзину'
      : 'Для удаления копий запустите поиск по диску'
    : 'Скрыть в «Мусор» без удаления файла';
  const mainLabel = main ? 'Снять отметку основной' : 'Сделать основной';
  const linkLabel = 'Заменить копию символьной ссылкой';
  return (
    <>
      <div className="star-tools" role="group" aria-label="Действия с выбранным файлом">
        <button
          title={mainLabel}
          aria-label={mainLabel}
          aria-pressed={main}
          disabled={disabled}
          onClick={() => {
            setConfirm(undefined);
            act('primary');
          }}
        >
          <Star fill={main ? 'currentColor' : 'none'} />
        </button>
        {managed && primary && !main && (
          <button
            title={linkLabel}
            aria-label={linkLabel}
            disabled={disabled}
            onClick={() => setConfirm('symlink')}
          >
            <Link2 />
          </button>
        )}
        <button
          title={removeLabel}
          aria-label={removeLabel}
          disabled={disabled || (!!other && !managed)}
          onClick={() => (other ? setConfirm('trash') : act('hide'))}
        >
          <Trash2 />
        </button>
      </div>
      {confirm && other && (
        <div className="star-confirm" role="group" aria-label="Подтверждение операции">
          <strong>
            {confirm === 'trash'
              ? 'Переместить файл в системную корзину?'
              : 'Заменить файл символьной ссылкой?'}
          </strong>
          <small>{file.path}</small>
          {confirm === 'symlink'
            ? 'Копия отправится в корзину. Изменения по ссылке затронут основной файл. Смена отметки основной не перенаправит ссылку.'
            : 'Останется идентичная копия. Ссылки вне области поиска могут перестать работать.'}
          <small>{other.path}</small>
          <div className="discover-actions">
            <button disabled={disabled} onClick={() => setConfirm(undefined)}>
              Отмена
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                setConfirm(undefined);
                act(confirm, other);
              }}
            >
              {confirm === 'trash' ? 'В корзину' : 'Заменить ссылкой'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function HiddenStars({
  items,
  restore,
  disabled,
}: {
  items: StarPreferences['hidden'];
  restore: (entry: StarPreferences['hidden'][number]) => void;
  disabled: boolean;
}) {
  if (!items.length) return null;
  return (
    <details className="hidden-stars">
      <summary>Мусор · {items.length}</summary>
      <small>
        Файлы остались на диске. После восстановления они появятся в результатах поиска.
      </small>
      {items.map((item) => (
        <button
          key={JSON.stringify([item.path, item.hash])}
          disabled={disabled}
          title="Восстановить"
          onClick={() => restore(item)}
        >
          <Undo2 />
          <span>
            {item.title}
            <small>{item.path}</small>
          </span>
        </button>
      ))}
    </details>
  );
}
