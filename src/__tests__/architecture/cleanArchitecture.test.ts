import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import {
  findRegisteredTemplate,
  getActiveCollabProvider,
  getRegisteredExporters,
  getRegisteredTemplates,
  pluginRegistryStore,
  setPluginEnabled,
} from '../../core/plugins/registry';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';

const REPO_ROOT = resolve(__dirname, '../../..');
const SRC_ROOT = resolve(REPO_ROOT, 'src');

function collectCodeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectCodeFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Clean Architecture Boundary & Modular Licensing (MIT Core + Apache-2.0 Plugins)', () => {
  afterEach(() => {
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
  });

  it('соблюдает Dependency Rule: слои core, io, components и routes (MIT) не импортируют src/plugins (Apache-2.0)', () => {
    const mitLayerDirs = ['core', 'io', 'components', 'routes'].map((d) => join(SRC_ROOT, d));
    const apachePluginsRoot = join(SRC_ROOT, 'plugins');
    const violations: string[] = [];

    const importPattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

    for (const dir of mitLayerDirs) {
      for (const file of collectCodeFiles(dir)) {
        const source = readFileSync(file, 'utf8');
        let match: RegExpExecArray | null;
        while ((match = importPattern.exec(source)) !== null) {
          const spec = match[1]!;
          if (!spec.startsWith('.')) continue;
          const resolvedTarget = resolve(dirname(file), spec);
          if (
            resolvedTarget === apachePluginsRoot ||
            resolvedTarget.startsWith(`${apachePluginsRoot}/`)
          ) {
            violations.push(`${relative(REPO_ROOT, file)} -> ${spec}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('проверяет наличие файлов лицензий (MIT + Apache-2.0 + NOTICE) и SPDX-заголовков во всех плагинах', () => {
    expect(existsSync(resolve(REPO_ROOT, 'LICENSE'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'NOTICE'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'LICENSES/MIT.txt'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'LICENSES/Apache-2.0.txt'))).toBe(true);
    expect(existsSync(resolve(SRC_ROOT, 'plugins/LICENSE'))).toBe(true);

    const pluginFiles = collectCodeFiles(join(SRC_ROOT, 'plugins'));
    expect(pluginFiles.length).toBeGreaterThanOrEqual(10);

    for (const file of pluginFiles) {
      const head = readFileSync(file, 'utf8').slice(0, 120);
      expect(head, `Missing Apache-2.0 SPDX header in ${relative(REPO_ROOT, file)}`).toContain(
        'SPDX-License-Identifier: Apache-2.0',
      );
    }

    for (const plugin of BUILTIN_PLUGINS) {
      expect(plugin.license).toBe('Apache-2.0');
    }
  });

  it('динамически включает и отключает плагины шаблонов, экспортёров и коллаборации через PluginRegistry', () => {
    registerBuiltinPlugins();
    expect(pluginRegistryStore.state.plugins.length).toBeGreaterThanOrEqual(3);

    expect(findRegisteredTemplate('aqal')).toBeDefined();
    expect(getRegisteredTemplates().length).toBe(2);
    expect(getActiveCollabProvider()?.id).toBe('webrtc-yjs-e2ee');
    expect(getRegisteredExporters().some((e) => e.id === 'markdown-gfm')).toBe(true);

    // Отключаем AQAL и P2P — ядро продолжает работать автономно без единой ошибки
    setPluginEnabled('aqal-methodology', false);
    setPluginEnabled('p2p-collab', false);

    expect(findRegisteredTemplate('aqal')).toBeUndefined();
    expect(getRegisteredTemplates()).toHaveLength(0);
    expect(getActiveCollabProvider()).toBeNull();

    // Включаем обратно
    setPluginEnabled('aqal-methodology', true);
    setPluginEnabled('p2p-collab', true);

    expect(findRegisteredTemplate('aqal')).toBeDefined();
    expect(getActiveCollabProvider()?.id).toBe('webrtc-yjs-e2ee');
  });

  it('экспортирует иерархию карты, задачи, заметки, файлы и кросс-связи через плагин markdown-export', () => {
    const doc = createEmptyMapDocument('Архитектурный план');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;

    const branchA = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Ядро (MIT)',
      x: 220,
      y: -60,
    });
    branchA.attachments.notesHtml = '<p><strong>Чистые порты</strong> без внешних зависимостей.</p>';
    branchA.attachments.legacyTask = { completion: 100 };
    doc.nodes[branchA.id] = branchA;
    root.childrenIds.push(branchA.id);

    const branchB = createChildNode({
      doc,
      parentId: rootId,
      kind: 'box',
      text: 'Плагины (Apache 2.0)',
      x: 220,
      y: 80,
    });
    branchB.attachments.links.push({
      id: 'lnk-1',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      kind: 'WEB',
    });
    branchB.attachments.attachedFiles = [
      {
        id: 'att-1',
        assetId: 'asset-1',
        name: 'plugin-spec.md',
        mimeType: 'text/markdown',
        byteSize: 4096,
      },
    ];
    doc.nodes[branchB.id] = branchB;
    root.childrenIds.push(branchB.id);

    doc.relationships = [
      {
        id: 'rel-1',
        sourceNodeId: branchB.id,
        targetNodeId: branchA.id,
        label: 'Зависит внутрь через Ports',
        color: '#0284c7',
      },
    ];

    const md = exportDocumentToMarkdown(doc);
    expect(md).toContain('# Архитектурный план');
    expect(md).toContain('### [x] Ядро (MIT)');
    expect(md).toContain('> **Чистые порты** без внешних зависимостей.');
    expect(md).toContain('📎 `plugin-spec.md`');
    expect(md).toContain('## Связи между ветками');
    expect(md).toContain('**Плагины (Apache 2.0)** → **Ядро (MIT)** — *Зависит внутрь через Ports*');
  });
});
