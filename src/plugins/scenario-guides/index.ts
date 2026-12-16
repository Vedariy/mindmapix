// SPDX-License-Identifier: Apache-2.0

import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  SCENARIO_GUIDE_BOOKS,
  SCENARIO_GUIDE_SPECS,
  SCENARIO_GUIDE_TEMPLATES,
  buildScenarioGuideBundle,
  getRawGuideBookMarkdown,
} from './scenarioCatalog';

export {
  SCENARIO_GUIDE_BOOKS,
  SCENARIO_GUIDE_SPECS,
  SCENARIO_GUIDE_TEMPLATES,
  buildScenarioGuideBundle,
  getRawGuideBookMarkdown,
};

export const scenarioGuidesPlugin: MindMapixPlugin = {
  id: 'scenario-guides',
  name: 'Жизненные и профессиональные гайды (6–85+)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    '16 интерактивных стартовых карт-гайдов и 9 книг сценариев для всех возрастов и задач: от домашки первоклассника, покупок, сада и семейных мемуаров 60+ до продаж, Круга со-мышления, разбора первоисточников, голосового потока, ТРИЗ-изобретений и 7 направлений ВУЗов.',
  enabledByDefault: true,
  templates: SCENARIO_GUIDE_TEMPLATES,
  guideBooks: SCENARIO_GUIDE_BOOKS,
};
