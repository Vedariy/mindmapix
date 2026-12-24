import type { MindNode, Relationship } from '../../core/model/types';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { EditorController } from '../../core/store/editorStore';

interface Props {
  editor: EditorController;
  rel: Relationship;
  source: MindNode;
  target: MindNode;
  dark: boolean;
}

export function RelationshipDirectionControl({ editor, rel, source, target, dark }: Props) {
  const { t, format } = useLanguage();
  // Позиции кнопок привязаны к холсту, поэтому разворот связи не меняет их местами.
  const dx = target.geometry.x - source.geometry.x;
  const dy = target.geometry.y - source.geometry.y;
  const vertical = Math.abs(dy) > Math.abs(dx);
  const forward = (vertical ? dy : dx) >= 0;
  const first = forward ? source : target;
  const last = forward ? target : source;
  const ends = rel.style?.arrowEnds ?? 'end';
  const active = ends === 'end' ? (forward ? 'positive' : 'negative') : ends;
  const options = [
    { id: 'negative', label: format('К узлу «{text}»', { text: first.text }), path: 'M7 0H-7 M-2 -5L-7 0L-2 5' },
    { id: 'positive', label: format('К узлу «{text}»', { text: last.text }), path: 'M-7 0H7 M2 -5L7 0L2 5' },
    { id: 'both', label: t('Двунаправленная связь'), path: 'M-7 0H7 M-3 -4L-7 0L-3 4 M3 -4L7 0L3 4' },
    { id: 'none', label: t('Слабая связь без стрелок'), path: 'M-7 0H7' },
  ] as const;

  return (
    <g role="group" aria-label={t('Направление связи')}>
      <rect x={-48} y={-11} width={96} height={22} rx={8} fill={dark ? '#0e1523' : '#e9eff6'} />
      {options.map(({ id, label, path }, i) => {
        const selected = id === active;
        const apply = () => {
          if (selected) return;
          if (id === 'both' || id === 'none') {
            editor.updateRelationshipsStyle([rel.id], { arrowEnds: id });
          } else if ((id === 'positive') !== forward) {
            editor.reverseRelationshipDirection(rel.id, { makeOneWay: true });
          } else {
            editor.updateRelationshipsStyle([rel.id], { arrowEnds: 'end' });
          }
        };
        return (
          <g
            key={id}
            transform={`translate(${i * 24 - 36},0)`}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={selected}
            data-rel-direction={id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              apply();
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              apply();
            }}
          >
            <title>{label}</title>
            <rect
              x={-12}
              y={-11}
              width={24}
              height={22}
              rx={7}
              fill={selected ? '#0369a1' : 'transparent'}
            />
            <path
              d={path}
              transform={vertical && id !== 'none' ? 'rotate(90)' : undefined}
              fill="none"
              stroke={selected ? '#fff' : dark ? '#cbd5e1' : '#334155'}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </g>
  );
}
