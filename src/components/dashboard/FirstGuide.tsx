// SPDX-License-Identifier: MIT
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useRef, type ReactNode } from 'react';
import { Compass, X, ArrowRight, GitBranch, Lightbulb, Shapes, PenLine } from 'lucide-react';

interface Props {
  formulate: () => void;
  example: () => void;
  practice: () => void;
  lessons: () => void;
  study: ReactNode;
  opened: () => void;
}

export function FirstGuide({ formulate, example, practice, lessons, study, opened }: Props) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const actions = [
    { icon: PenLine, title: t('Сформулировать мысль'), hint: t('Выберите вопрос, на который хочется ответить.'), run: formulate },
    { icon: Lightbulb, title: t('Попробовать на примере'), hint: t('Соедините музыку и море. Что у них общего?'), run: example },
    { icon: GitBranch, title: t('Добавить первую ветку'), hint: t('Назовите тему и добавьте к ней одну деталь.'), run: practice },
    { icon: Shapes, title: t('Как рождаются связи'), hint: t('Три упражнения с мыслями, образами и словами.'), run: lessons },
  ];
  return <>
    <button className="first-guide-toggle" aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal();
      opened();
    }}><Compass />{t('Гид')}</button>
    <dialog ref={dialog} className="first-guide" aria-labelledby="guide-heading"
      onClick={e => {
        if (e.target === dialog.current) dialog.current?.close();
      }}>
      <div>
        <button className="guide-close" aria-label={t('Закрыть гид')} onClick={() => dialog.current?.close()}><X /></button>
        <h2 id="guide-heading">{t('Как начать?')}</h2>
        <p>{t('В MindMapix мысль становится центром карты. Дайте ей имя и нажмите Enter. От центра можно провести ветки к идеям, вопросам и планам.')}</p>
        {actions.map(({icon: Icon, title, hint, run}) => (
          <button key={title} className="guide-option" onClick={() => {
            dialog.current?.close();
            run();
          }}>
            <Icon /><span>{title}<small>{hint}</small></span><ArrowRight />
          </button>
        ))}
        {study}
      </div>
    </dialog>
  </>;
}
