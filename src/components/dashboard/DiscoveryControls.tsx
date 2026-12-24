// SPDX-License-Identifier: MIT
import { useState } from 'react';
import { Star, Trash2, Link2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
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
  const { t } = useLanguage();
  const [confirm, setConfirm] = useState<'trash' | 'symlink'>();
  const main = primary === file;
  const other = (!main && primary) || copies.find((c) => c !== file);
  const managed = !!file.manageable && !!other?.manageable;
  const removeLabel = other
    ? managed
      ? t('Переместить копию в корзину')
      : t('Для удаления копий запустите поиск по диску')
    : t('Скрыть в «Мусор» без удаления файла');
  const mainLabel = main ? t('Снять отметку основной') : t('Сделать основной');
  const linkLabel = t('Заменить копию символьной ссылкой');
  return (
    <>
      <div className="star-tools" role="group" aria-label={t('Действия с выбранным файлом')}>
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
        <div className="star-confirm" role="group" aria-label={t('Подтверждение операции')}>
          <strong>
            {confirm === 'trash'
              ? t('Переместить файл в системную корзину?')
              : t('Заменить файл символьной ссылкой?')}
          </strong>
          <small>{file.path}</small>
          {confirm === 'symlink'
            ? t('Копия отправится в корзину. Изменения по ссылке затронут основной файл. Смена отметки основной не перенаправит ссылку.')
            : t('Останется идентичная копия. Ссылки вне области поиска могут перестать работать.')}
          <small>{other.path}</small>
          <div className="discover-actions">
            <button disabled={disabled} onClick={() => setConfirm(undefined)}>
              {t('Отмена')}
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                setConfirm(undefined);
                act(confirm, other);
              }}
            >
              {confirm === 'trash' ? t('В корзину') : t('Заменить ссылкой')}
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
  const { t, format } = useLanguage();
  if (!items.length) return null;
  return (
    <details className="hidden-stars">
      <summary>{format('Мусор · {count}', { count: items.length })}</summary>
      <small>
        {t('Файлы остались на диске. После восстановления они появятся в результатах поиска.')}
      </small>
      {items.map((item) => (
        <button
          key={JSON.stringify([item.path, item.hash])}
          disabled={disabled}
          title={t('Восстановить')}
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
