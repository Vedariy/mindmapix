// SPDX-License-Identifier: Apache-2.0

import type { GuideBookContribution, TemplateContribution } from '../../core/plugins/types';
import { applySmartLayoutInPlace } from '../../core/layout/smartLayout';
import { lightenHex } from '../../core/model/palettes';
import type { MapDocument } from '../../core/model/types';
import { decodeOmxArchive } from '../../io/omx/omxCodec';
import {
  attachMarkdownFilesToRoot,
  buildScenarioGuideBundle,
} from '../scenario-guides/scenarioCatalog';

type Route = {
  id: string;
  label: string;
  badge: string;
  emoji: string;
  question: string;
  minutes: number;
  featuredInCategory?: boolean;
  steps: string[];
  decision: string;
  access: string;
} & (
  | { archive: string; column?: boolean }
  | { branches: [heading: string, first: string, ...more: string[]][] }
);

// Adapt two-level examples to split view without rebuilding nodes referenced by cards and views.
function arrangeColumn(doc: MapDocument) {
  const top = doc.nodes[doc.rootIds[0]].childrenIds;
  top.forEach((id, i) => {
    const branch = doc.nodes[id];
    branch.geometry.quadrantSlot = i < top.length / 2 ? 'ne' : 'se';
    branch.geometry.y = i * 128;
    for (const childId of branch.childrenIds) {
      const child = doc.nodes[childId];
      if (child.kind !== 'organic' || child.childrenIds.length) continue;
      child.kind = 'box';
      child.style.fillColor = lightenHex(child.style.branchColor, 0.85);
    }
  });
  applySmartLayoutInPlace(doc);
}

// Templates carry only local material and instructions. Opening one never invokes a connector.
export function integrationGuides(id: string, title: string, routes: Route[]) {
  const companionBookFile = id + '.md';
  const book: GuideBookContribution = {
    id: 'book-' + id,
    fileName: companionBookFile,
    emoji: '🔗',
    category: 'integrations',
    title,
    subtitle: 'Как выбрать упражнение и перенести его на свою задачу',
    audienceLabel: 'Практикум · без ключей',
    markdown: [
      '# ' + title,
      'Откройте «Шаблоны и гайды» и выберите «Интеграции». Каждая карточка создаёт отдельную карту. Справа откроется инструкция. В редакторе можно открыть только шпаргалку и сохранить текущую карту на экране.',
      '## Как повторить со своими данными',
      '1. Назовите вопрос, от которого зависит решение. Запишите, какой результат заставит вас передумать.',
      '2. Отделите то, что можно показать исполнителю. Перед передачей прочтите весь фрагмент. Проверьте адрес, проект и права получателя.',
      '3. Сохраните ответ вместе с источником. Сопоставьте его с исходным вопросом. Впишите своё решение и дату следующей проверки.',
      'При передаче файла карты получатель может увидеть и исходные данные. Личные материалы оставьте в другой карте. Для тренировки используйте вымышленные примеры ниже.',
      ...routes.flatMap((r) => ['## ' + r.label, r.question, r.decision, r.access]),
    ].join('\n\n'),
  };
  const templates = routes.map((r, i): TemplateContribution => {
    const accentColor = ['#0d9488', '#4f77ce', '#9263ce', '#b46728'][i % 4]!;
    const key = 'guide-integration-' + r.id;
    const guide = [
      '# ' + r.label,
      '**' + r.question + '**',
      'Учебные данные вымышлены. Ключи не нужны. Для выбора ветви откройте структуру карты (`Ctrl+K` или `⌘K`). «Инструменты» открываются по `Alt+Shift+W` (на Mac `⌥⇧W`).',
      '## Попробуйте на карте',
      r.steps.map((s, j) => j + 1 + '. ' + s).join('\n'),
      '## Ваше решение',
      r.decision,
      '## Когда подключать сервис',
      r.access,
    ].join('\n\n');
    const file = r.id + '.md';
    const meta = {
      id: key,
      label: r.label,
      badge: r.badge,
      emoji: r.emoji,
      accentColor,
      category: 'integrations',
      featuredInCategory: r.featuredInCategory,
      audienceLabel: 'Без ключей · ' + r.minutes + ' мин',
      complexity: 'everyday',
      initialViewMode: 'organic',
      companionBookFile,
    } as const;
    return {
      ...meta,
      guideTitle: r.question,
      guideMarkdown: guide,
      autoOpenRootAttachmentInSplit: true,
      preserveTemplateTheme: true,
      createBundle() {
        if ('archive' in r) {
          // Decode on every creation. Keep the example's internal references and give each map its own ID.
          const binary = atob(r.archive.slice(r.archive.indexOf(',') + 1));
          const bundle = decodeOmxArchive(
            Uint8Array.from(binary, (c) => c.charCodeAt(0)),
            true,
          );
          const doc = bundle.document;
          doc.meta.title = r.label;
          doc.meta.titleCustomized = true;
          doc.meta.createdAt = doc.meta.updatedAt;
          if (r.column) arrangeColumn(doc);
          attachMarkdownFilesToRoot({
            doc,
            assetBlobs: bundle.assetBlobs,
            files: [
              { fileName: file, markdown: guide },
              { fileName: companionBookFile, markdown: book.markdown },
            ],
          });
          return bundle;
        }
        const bundle = buildScenarioGuideBundle(
          {
            ...meta,
            mapTitle: r.label,
            rootText: r.question,
            rootNotesHtml: '<p>Учебный пример. ' + r.decision + '</p>',
            quickSheetTitle: r.label,
            quickSheetFileName: file,
            quickSheetMarkdown: guide,
            branches: r.branches.map(([text, ...leaves], j) => ({
              key: 'step' + j,
              text,
              // Keep the sequence top-to-bottom in the narrow pane beside the instructions.
              side: 'right',
              quadrantSlot: j < r.branches.length / 2 ? 'ne' : 'se',
              children: leaves.map((t) => ({ kind: 'box', text: t })),
            })),
            relationships: [
              {
                fromKey: 'step' + (r.branches.length - 2),
                toKey: 'step' + (r.branches.length - 1),
                label: 'основание',
                color: accentColor,
                curvatureOffset: 0,
              },
            ],
          },
          book.markdown,
        );
        bundle.document.meta.titleCustomized = true;
        return bundle;
      },
    };
  });
  return { templates, guideBooks: [book] };
}
