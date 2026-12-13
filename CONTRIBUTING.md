# Contributing to mindmapix

Thank you for your interest in contributing to **mindmapix**!

## Development Setup

Prerequisites:
- **Node.js** `>= 20`
- **pnpm** `>= 9`

```bash
pnpm install
pnpm dev
```

## Clean Architecture & Licensing Boundaries

`mindmapix` enforces a strict inward dependency boundary between the **MIT Core** and **Apache-2.0 Plugins**:

```text
src/
├── core/                  # [MIT] Domain model, Bezier/polygon geometry, SmartLayout, Gizmo Engine, Store & Plugin Ports
│   ├── model/             # MapDocument, MindNode, Relationship types, polymorphic content, palettes & dark-theme adaptation
│   ├── geometry/          # 2D tangent-basis Cubic Beziers, tapered organic polygons, text guides, cloud hulls, box shapes & hit-testing
│   ├── gizmo/             # 3-layer Context-Adaptive Node Gizmo (headless intents, gesture controller, slot & attention-budget solver)
│   ├── layout/            # MultiMap-aware SmartLayout auto-arrangement & domain action applicability predicates
│   ├── plugins/           # Clean Architecture Ports (types.ts) & reactive PluginRegistry (registry.ts)
│   └── store/             # TanStack Store + Immer patches Undo/Redo, tree folding, subtree canopy rotation & app settings store
├── io/                    # [MIT] Codecs & local persistence
│   ├── imx/               # Client-side .imx (v7/v10/v11) ZIP + mmGraphModel XML importer
│   ├── omx/               # Native open .omx ZIP codec & full-library .mindmapix.zip backup codec
│   ├── exporters/         # Core SVG, HiDPI 2x PNG, PDF, and OPML 2.0 exporters
│   └── storage/           # IndexedDB repository, File System Access API sync & asset cache
├── components/            # [MIT] Pure UI shell talking strictly to Core & Plugin Ports
├── routes/                # [MIT] TanStack Router pages (/ and /map/$mapId)
├── plugins/               # [Apache-2.0] First-party feature plugins (see src/plugins/LICENSE)
│   ├── p2p-collab/        # WebRTC + Yjs CRDT + AES-256-GCM E2EE collaboration plugin
│   ├── sticky-clusters/   # Freeform sticky leaflets, organic clusters & Alt+Drag leaf-to-note plugin
│   ├── branch-rotation/   # 2D subtree canopy rotation gizmo orb, magnetic compass HUD & orientation presets
│   ├── media-content/     # Polymorphic canvas media handlers (images, audio, video, files) & clipboard/drop ingestion
│   ├── map-importers/     # Client-side MindManager (.mmap) & ThinkIt (.mytx) archive importers
│   ├── file-viewers/      # Split-Screen document previewers (.md, .docx/.docs, .txt, .pdf)
│   ├── aqal-methodology/  # AQAL 2.0 integral methodology workspace & 63 Centaur playbooks
│   └── markdown-export/   # GitHub-Flavored Markdown (.md) exporter plugin
└── main.tsx               # Composition Root: wires plugins into the MIT core at startup
```

### Architectural Rules
1. **No Inward Violations**: Files under `src/core/`, `src/io/`, `src/components/`, and `src/routes/` MUST NEVER import from `src/plugins/`. Only `src/main.tsx` (Composition Root) and tests may import `src/plugins/*`. This rule is enforced automatically by `src/__tests__/architecture/cleanArchitecture.test.ts`.
2. **SPDX Headers in Plugins**: Every `.ts` / `.tsx` file under `src/plugins/` must start with `// SPDX-License-Identifier: Apache-2.0`.

## Authoring a New Plugin

Implement `MindMapixPlugin` from `src/core/plugins/types.ts` (`templates`, `importers`, `exporters`, `fileViewers`, `contentHandlers`, `collabProvider`, `toolbarControls`, `canvasOverlays`, `inspectorSections`, `outlineFilters`, `fastCaptureAddons`, `quickActions`, `nodeGizmos`, or `nodeGizmoRenderers`) and register it via `registerPlugin(myPlugin)` in `src/plugins/index.ts`.

For on-canvas node gizmo extensions, `mindmapix` uses a **3-Layer Context-Adaptive Gizmo Architecture** (see [`docs/adaptive-gizmo-and-canopy-rotation.md`](./docs/adaptive-gizmo-and-canopy-rotation.md)):
- **Declarative Scenarios (`nodeGizmos`)**: Declare headless intent metadata (`resolveIntent` + `renderGlyph` + `preferredSlot` + `startGizmoPointerGesture`). The MIT solver guarantees protection of the 5 core MindMapix slots (`reservedCore: true`) on classic mindmap nodes, prevents orb collisions, caps on-canvas plugin orbs to an attention budget (`<= 2`), and routes overflow actions automatically into the `•••` popup strip.
- **Pluggable Gizmo UI Skins (`nodeGizmoRenderers`)**: Separate UI/skin plugins can replace the visual presentation of the gizmo over the exact same `ResolvedNodeGizmoModel` without duplicating editor logic.

## Demo `.imx` Fixtures & Privacy

- Public synthetic `.imx` test fixtures in `fixtures/imx/` are generated deterministically via:
  ```bash
  pnpm generate:demos
  ```
- **Never commit personal or third-party proprietary `.imx` maps.** Drop private `.imx` files into `fixtures/private-imx/` (gitignored) for local smoke testing.

## Pull Request Checklist

```bash
pnpm typecheck
pnpm test
pnpm build
```

By contributing to Core directories, you agree that your contributions are licensed under the [MIT License](./LICENSE); by contributing to `src/plugins/`, you agree that your contributions are licensed under the [Apache License 2.0](./src/plugins/LICENSE).
