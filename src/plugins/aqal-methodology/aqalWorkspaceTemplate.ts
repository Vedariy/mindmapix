// SPDX-License-Identifier: Apache-2.0

import { applySmartLayoutInPlace } from '../../core/layout/smartLayout';
import { createChildNode, createEmptyMapDocument, createId } from '../../core/model/document';
import { CLEAN_V4_PALETTE } from '../../core/model/palettes';
import type { AttachedFile } from '../../core/model/types';
import type { GeneratedTemplateBundle } from '../../core/plugins/types';
import {
  AQAL_NAMESPACE,
  AQAL_QUADRANT_META,
  type AqalDocMeta,
  type AqalNodeMeta,
  type AqalQuadrantId,
} from './aqalModel';
import { getRawMethodologyMarkdown } from './practiceRegistry';

/**
 * Создаёт рабочий шаблон «Разбор задачи (AQAL Canvas)»:
 * чистый холст под конкретную задачу/проект пользователя с включённым 4-квадрантным компасом,
 * радаром баланса, маршрутизатором Cynefin и 4 опорными ветками квадрантов.
 */
export function createAqalWorkspaceTemplateBundle(): GeneratedTemplateBundle {
  const doc = createEmptyMapDocument('Разбор задачи (AQAL Canvas)');
  const assetBlobs: Record<string, Uint8Array> = {};

  doc.meta.author = 'AQAL Workspace';
  doc.settings.palette = [...CLEAN_V4_PALETTE];
  doc.settings.organicness = 0.25;
  doc.pluginData = {
    [AQAL_NAMESPACE]: {
      enabled: true,
      showCompass: true,
      showRadar: true,
      cynefinDomain: 'complex',
    } satisfies AqalDocMeta,
  };

  const rootId = doc.rootIds[0]!;
  const root = doc.nodes[rootId]!;
  root.text = 'Моя задача / Проект';
  root.geometry = { x: 0, y: 0, width: 256, height: 122 };
  root.style.fontSize = 23;
  root.style.branchColor = '#2526a9';
  root.attachments.notesHtml = [
    '<p><strong>Рабочий холст интегрального разбора (AQAL Canvas)</strong></p>',
    '<p>1. Сформулируйте в центре решаемую задачу, продукт или развилку.<br/>',
    '2. Выберите тип ситуации <strong>Cynefin</strong> в правой панели.<br/>',
    '3. Прорабатывайте задачу по всем 4 квадрантам (следите за <strong>Радаром баланса</strong> слева внизу) и применяйте к узлам практики из библиотеки 63 методик.</p>',
  ].join('');

  // Прикрепляем к центру 5-шаговый Кентавр-протокол и маршрутизатор Cynefin
  const encoder = new TextEncoder();
  const centerDocs = [
    '00-center/02-centaur-thinking-protocol.md',
    '00-center/04-cynefin-aqal-router.md',
  ];
  const rootFiles: AttachedFile[] = [];
  for (const relPath of centerDocs) {
    const md = getRawMethodologyMarkdown(relPath);
    if (!md) continue;
    const fileName = relPath.split('/').pop() ?? relPath;
    const bytes = encoder.encode(md);
    const assetId = createId();
    assetBlobs[assetId] = bytes;
    doc.assets[assetId] = {
      id: assetId,
      mimeType: 'text/markdown;charset=utf-8',
      byteSize: bytes.byteLength,
      originalName: fileName,
    };
    rootFiles.push({
      id: createId(),
      assetId,
      name: fileName,
      mimeType: 'text/markdown;charset=utf-8',
      byteSize: bytes.byteLength,
    });
  }
  if (rootFiles.length > 0) {
    root.attachments.attachedFiles = rootFiles;
  }

  // Порядок [UR, LR, LL, UL] совпадает с 360° Radial Map по часовой стрелке от 12 часов
  const seeds: Array<{ q: AqalQuadrantId; label: string }> = [
    { q: 'ur', label: 'UR «ОНО» · Факты и Риски' },
    { q: 'lr', label: 'LR «ОНИ» · Система и Среда' },
    { q: 'll', label: 'LL «МЫ» · Люди и Смыслы' },
    { q: 'ul', label: 'UL «Я» · Намерение и Тень' },
  ];

  for (const seed of seeds) {
    const meta = AQAL_QUADRANT_META[seed.q];
    const branch = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: seed.label,
      x: meta.cartesianSlot === 'ne' || meta.cartesianSlot === 'se' ? 250 : -250,
      y: meta.cartesianSlot === 'ne' || meta.cartesianSlot === 'nw' ? -150 : 150,
      branchColor: meta.color,
    });
    branch.style.bold = true;
    branch.geometry.quadrantSlot = meta.cartesianSlot;
    branch.pluginData = {
      [AQAL_NAMESPACE]: {
        quadrant: seed.q,
      } satisfies AqalNodeMeta,
    };
    branch.attachments.notesHtml = [
      `<p><strong>${meta.fullTitle}</strong></p>`,
      '<ul>',
      ...meta.guidingQuestions.map((q) => `<li>${q}</li>`),
      '</ul>',
    ].join('');

    doc.nodes[branch.id] = branch;
    root.childrenIds.push(branch.id);
  }

  applySmartLayoutInPlace(doc);
  return { document: doc, assetBlobs };
}
