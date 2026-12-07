# mindmapix

> **Local-First Organic Mind Map Editor** with native `.imx` (v7–v11) archive import, Bubble **Fast Capture**, **360° Radial** & **Speed** views, pleasant Dark Theme, and **End-to-End Encrypted P2P Collaboration** over WebRTC + Yjs — zero backend or database required.

[![License: MIT + Apache-2.0](https://img.shields.io/badge/License-MIT%20%2B%20Apache--2.0-0284c7.svg)](./LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)
[![Local-First](https://img.shields.io/badge/Architecture-Local--First%20%2B%20P2P%20E2EE-10b981.svg)](./docs/p2p-webrtc-collaboration-spec.md)

**[Live Demo (GitHub Pages)](https://vedariy.github.io/mindmapix/)** · **[GitHub Repository](https://github.com/Vedariy/mindmapix)** · **[Русская документация (Russian README) →](./README.ru.md)**

---

## Why mindmapix?

1. **True Organic Radiant Graphics**: Smooth tapered cubic Bezier branches with text flowing cleanly above the branch contour, 4-orb interactive branch target gizmo (`Move`, `•••` 9-tool context menu, `+ Organic`, `+ Box`), semantic box & central shapes, and cloud subtree boundaries.
2. **Rescue Legacy `.imx` Archives (v7 / v10 / v11)**: Client-side ZIP + `mmGraphModel` XML parser opens classic `.imx` mind maps directly in the browser — preserving MultiMaps (multiple roots on one canvas), custom Bezier control points, rich HTML notes, hyperlinks, task metadata, collapsed subtrees, and embedded binary images.
3. **Four Synchronized Thinking Modes on One Graph**:
   - **Organic View** — classic free-flowing radiant mind map.
   - **Speed Map** — clean modern capsule layout for structured planning.
   - **360° Radial Sunburst** — proportional ring sectors with subtree focus-in.
   - **Fast Capture (Idea Bubbles)** — rapid `Enter` / `Tab` / `Shift+Tab` keyboard brainstorming into non-overlapping color-grouped bubble clusters, drag-to-reparent, and 1-click conversion into an organic map.
4. **First-Class Relationships**: Cross-branch connecting arrows are full citizens on par with branches — supporting inline multiline labels, line patterns (`dashed` / `dotted` / `solid`), dual arrowheads, draggable arc curvature, WYSIWYG notes, hyperlinks, draggable images, and binary file attachments (`📎`).
5. **100% Local-First + Zero-Backend E2EE P2P Collaboration**:
   - All maps and binary assets live locally in your browser's **IndexedDB** (`idb`). No account, no cloud telemetry.
   - Click **Live P2P** to collaborate in real time via **Yjs CRDT + WebRTC DataChannels** (with automatic serverless Nostr signaling fallback via `trystero` or an optional 50-line WebSocket signaling relay).
   - Share URLs look like `/map/<id>#room=<id>&key=<secret>`: the **AES-GCM-256** key lives exclusively in the `#hash` fragment (never sent over HTTP), with per-user isolated `Undo/Redo`, live peer cursors, camera follow mode, and 32 KB chunked binary asset streaming.
6. **Pleasant Dark & Light Themes**: Thoughtful slate-charcoal dark mode (`Midnight Slate`, `Obsidian Velvet`, plus non-destructive dark canvas adaptation for light/imported maps).

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React 19 Views\nOrganic · Speed · Radial · Fast Capture"] <--> Store["TanStack Store\n+ Immer Patches (150-step Undo)"]
    Store <--> IDB["IndexedDB Repository\nMaps + Binary Assets + Yjs State"]
    Store <--> Codec["Client-Side Codecs\n.imx (v7-11) · .omx · SVG · HiDPI PNG · OPML"]
    Store <--> YBridge["Yjs CRDT Bridge\nPer-Node Map + Isolated Y.UndoManager"]
    YBridge <--> P2P["E2EE P2P Transport (AES-GCM-256)\nWebRTC DataChannel + Serverless Nostr / WS Relay"]
```

---

## Quick Start

### 1. Local Development (`Node.js >= 20`, `pnpm`)

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173`. The Vite dev server automatically attaches the lightweight `/ws-signaling` relay for instant local cross-browser WebRTC testing.

```bash
# Typecheck, run the Vitest suite, and build static production bundle
pnpm typecheck
pnpm test
pnpm build
```

### 2. Self-Hosting with Docker (Static SPA on Port `8080`)

```bash
docker build -t mindmapix .
docker run --rm -p 8080:8080 mindmapix
```

Open `http://localhost:8080`. Even as a purely static container, P2P collaboration works out-of-the-box via serverless public WebRTC signaling (`trystero`) + public STUN servers, or you can point custom signaling / TURN in the **Live P2P** popover.

### 3. Optional Standalone WebRTC Signaling Relay (~50 LoC)

For air-gapped intranets or ultra-fast room discovery without public relays:

```bash
PORT=8787 node scripts/signaling-server.mjs
```

The signaling relay is zero-knowledge: room topics are `SHA-256` hashed and all payloads are `AES-GCM` encrypted end-to-end by clients before transmission.

### 4. Free Hosting on GitHub Pages

This repository includes [`.github/workflows/ci-and-pages.yml`](./.github/workflows/ci-and-pages.yml):
1. Push to `main` on GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Every push runs `tsc`, `vitest`, builds the static SPA with the repository `VITE_BASE_PATH`, and deploys it with SPA `404.html` routing so even P2P invite links (`/map/<id>#room=...&key=...`) work seamlessly.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Tab` / `Insert` | Add child organic branch |
| `Cmd/Ctrl + Shift + Enter` | Add child box branch |
| `Enter` / `Shift + Enter` | Add sibling branch (after / before) |
| `F2` or start typing | Inline edit selected branch or relationship label |
| `Space + Drag` / Wheel | Pan canvas (`Cmd/Ctrl + Wheel` to zoom) |
| `F` or `Cmd/Ctrl + 0` | Fit entire mind map to viewport |
| `Cmd/Ctrl + K` | Toggle Outline & live search drawer |
| `F5` | Start Presentation fly-over mode |
| `Cmd/Ctrl + /` | Collapse / expand selected subtree |
| `Alt + P` / `Alt + L` | Pin (lock from auto-layout) / Lock node |
| `Cmd/Ctrl + Z` / `Shift + Z` | Undo / Redo (isolated per peer in Live P2P!) |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | Save `.omx` archive / Open `.imx` or `.omx` |

---

## Technical Specifications & Docs

- [`.imx` Archive Format Specification (v7–v11 Reverse Engineering)](./docs/imx-format-specification.md)
- [P2P WebRTC + Yjs E2EE Collaboration Specification](./docs/p2p-webrtc-collaboration-spec.md)
- [MVP Architecture & Geometry Specification](./docs/mvp-specification.md)
- [AQAL 2.0 Integral Thinking Map & 63 Methodology Playbooks](./docs/aqal-thinking-map.md)
- [Contributing Guide](./CONTRIBUTING.md)

---

## Clean Architecture & Modular Licensing (`MIT` Core + `Apache-2.0` Plugins)

`mindmapix` follows strict **Clean Architecture** (the inward Dependency Rule — verified automatically in CI by [`cleanArchitecture.test.ts`](./src/__tests__/architecture/cleanArchitecture.test.ts)):

- **Core Engine & Plugin SDK ([MIT License](./LICENSE))** — `src/core/`, `src/io/`, `src/components/`, `src/routes/`
  - Zero imports from `src/plugins/`. Defines pure extension ports (`TemplateContribution`, `ExporterContribution`, `CollabSessionPort`) and a reactive runtime `PluginRegistry` (`src/core/plugins/`).
  - Anyone can embed the organic Bezier math, `.omx` / `.imx` codecs, or write third-party plugins with zero friction.
- **Official Feature Plugins ([Apache License 2.0](./src/plugins/LICENSE))** — `src/plugins/*` & [`NOTICE`](./NOTICE)
  - `p2p-collab` — Serverless WebRTC + Yjs CRDT real-time collaboration with AES-256-GCM E2EE, peer cursors, per-user Undo, and 32 KB binary chunk streaming.
  - `aqal-methodology` — AQAL 2.0 Integral Thinking Map template pack with 64 bundled Markdown playbooks.
  - `markdown-export` — GitHub-Flavored Markdown (`.md`) hierarchy, task, note, attachment, and cross-relationship exporter.
  - Every plugin can be toggled on/off at runtime via **App Settings → Modular Plugins** (`Cmd/Ctrl + ,`).

*`mindmapix` is an independent open-source project and is not affiliated with, endorsed by, or sponsored by OpenGenius, Ayoa, or ThinkBuzan. References to `.imx` file structures describe interoperability with user-created mind map archives.*
