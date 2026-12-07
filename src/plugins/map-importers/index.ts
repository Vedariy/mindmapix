// SPDX-License-Identifier: Apache-2.0

import type { MindMapixPlugin } from '../../core/plugins/types';
import { importMmapArchive } from './mmapImporter';
import { importMytxArchive } from './mytxImporter';

export { importMmapArchive } from './mmapImporter';
export { importMytxArchive } from './mytxImporter';

export const mapImportersPlugin: MindMapixPlugin = {
  id: 'map-importers',
  name: 'MindManager (.mmap) & ThinkIt (.mytx) Importers',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Клиентский импорт архивов MindManager (.mmap: дерево, плавающие темы, заметки, ссылки, задачи, связи) и ThinkIt / MyThoughts (.mytx: ветки, кривые, цвета и изображения).',
  enabledByDefault: true,
  importers: [
    {
      id: 'importer-mmap',
      label: 'MindManager (.mmap)',
      extensions: ['.mmap'],
      canImport: (fileName) => fileName.toLowerCase().endsWith('.mmap'),
      importBuffer: (buffer, fileName) => importMmapArchive(buffer, fileName),
    },
    {
      id: 'importer-mytx',
      label: 'ThinkIt / MyThoughts (.mytx)',
      extensions: ['.mytx'],
      canImport: (fileName) => fileName.toLowerCase().endsWith('.mytx'),
      importBuffer: (buffer, fileName) => importMytxArchive(buffer, fileName),
    },
  ],
};
