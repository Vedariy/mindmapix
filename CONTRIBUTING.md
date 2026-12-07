# Contributing to mirMindMap

Thank you for your interest in contributing to **mirMindMap**!

## Development Setup

Prerequisites:
- **Node.js** `>= 20`
- **pnpm** `>= 9`

```bash
pnpm install
pnpm dev
```

## Project Structure

```text
src/
├── core/
│   ├── model/         # MapDocument, MindNode, Relationship types, palettes & dark-theme adaptation
│   ├── geometry/      # Cubic Bezier curves, tapered organic polygons, text guides, cloud hulls, box shapes
│   ├── layout/        # SmartLayout auto-arrangement engine
│   ├── templates/     # Built-in methodological templates (AQAL 2.0)
│   └── store/         # TanStack Store + Immer patches Undo/Redo & app settings store
├── collab/            # AES-GCM E2EE crypto, WebRTC + Nostr transport, Yjs CRDT bridge, 32KB asset streaming
├── io/
│   ├── imx/           # Client-side .imx (v7/v10/v11) ZIP + mmGraphModel XML importer
│   ├── omx/           # Native open .omx ZIP codec
│   ├── exporters/     # Standalone SVG, HiDPI 2x PNG, and OPML 2.0 exporters
│   └── storage/       # IndexedDB repository & in-memory asset cache
├── components/        # Canvas, 4-orb gizmo, 3x3 context popup, Inspector, Outline, Fast Capture, Radial, P2P UI
└── routes/            # TanStack Router pages (/ and /map/$mapId)
```

## Demo `.imx` Fixtures & Privacy

- Public synthetic `.imx` test fixtures in `fixtures/imx/` are generated deterministically via:
  ```bash
  pnpm generate:demos
  ```
- **Never commit personal or third-party proprietary `.imx` maps.** If you want to test private `.imx` archives locally against the test suite, drop them into `fixtures/private-imx/` (which is gitignored and automatically picked up by local smoke tests).

## Pull Request Checklist

Before opening a PR, please ensure all checks pass cleanly:

```bash
pnpm typecheck
pnpm test
pnpm build
```

By contributing, you agree that your contributions will be licensed under the project's [MIT License](./LICENSE).
