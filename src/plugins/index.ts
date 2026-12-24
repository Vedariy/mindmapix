// SPDX-License-Identifier: Apache-2.0

import { registerPlugins } from '../core/plugins/registry';
import type { MindMapixPlugin } from '../core/plugins/types';
import { aqalMethodologyPlugin } from './aqal-methodology';
import { attentionSoundscapesPlugin } from './attention-soundscapes';
import { branchRotationPlugin } from './branch-rotation';
import { cognitivePhysicsPlugin } from './cognitive-physics';
import { fileViewersPlugin } from './file-viewers';
import { localCoThinkerPlugin } from './local-cothinker';
import { mapImportersPlugin } from './map-importers';
import { markdownExportPlugin } from './markdown-export';
import { mediaContentPlugin } from './media-content';
import { mermaidDiagramsPlugin } from './mermaid-diagrams';
import { p2pCollabPlugin } from './p2p-collab';
import { portalDeckPlugin } from './portal-deck';
import { scenarioGuidesPlugin } from './scenario-guides';
import { stickyClustersPlugin } from './sticky-clusters';
import { thoughtSpacePlugin } from './thought-space';
import { workToolsPlugin } from './work-tools';

export { integrationGuides } from './work-tools/integrationGuides';

export const BUILTIN_PLUGINS: MindMapixPlugin[] = [
  p2pCollabPlugin,
  localCoThinkerPlugin,
  scenarioGuidesPlugin,
  aqalMethodologyPlugin,
  cognitivePhysicsPlugin,
  attentionSoundscapesPlugin,
  stickyClustersPlugin,
  thoughtSpacePlugin,
  workToolsPlugin,
  branchRotationPlugin,
  mediaContentPlugin,
  mermaidDiagramsPlugin,
  portalDeckPlugin,
  markdownExportPlugin,
  fileViewersPlugin,
  mapImportersPlugin,
];

let bootstrapped = false;

export function registerBuiltinPlugins(): void {
  if (bootstrapped) return;
  bootstrapped = true;
  registerPlugins(BUILTIN_PLUGINS);
}
