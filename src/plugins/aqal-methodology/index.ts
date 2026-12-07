// SPDX-License-Identifier: Apache-2.0

import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  createAqalThinkingMapBundle,
  createAqalThinkingMapDocument,
} from './aqalThinkingMap';

export { createAqalThinkingMapBundle, createAqalThinkingMapDocument };

export const aqalMethodologyPlugin: MindMapixPlugin = {
  id: 'aqal-methodology',
  name: 'AQAL 2.0 Integral Methodology Pack',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Интегральная карта способов мышления (4 квадранта Уилбера, Cynefin, Кентавр-прогон и 64 встроенных Markdown-практикума).',
  enabledByDefault: true,
  templates: [
    {
      id: 'aqal-organic',
      aliases: ['aqal'],
      label: 'AQAL 2.0: Карта мышления',
      badge: '4 квадранта · Event Storming · Кентавр',
      accentColor: '#6e2585',
      icon: 'compass',
      initialViewMode: 'organic',
      preserveTemplateTheme: true,
      createBundle: createAqalThinkingMapBundle,
    },
    {
      id: 'aqal-radial',
      label: 'AQAL 2.0 (Radial 360°)',
      badge: 'Кольца уровней',
      accentColor: '#0088ce',
      icon: 'disc',
      initialViewMode: 'radial',
      preserveTemplateTheme: true,
      createBundle: createAqalThinkingMapBundle,
    },
  ],
};
