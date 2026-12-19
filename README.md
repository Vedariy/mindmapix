<div align="center">

<a href="https://vedariy.github.io/mindmapix/">
  <img src="./docs/assets/hero-banner.svg" alt="mindmapix — Local-First Organic Mind Map Editor" width="100%" />
</a>

<br />
<br />

[![CI & GitHub Pages](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml/badge.svg)](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml)
[![License: MIT + Apache-2.0](https://img.shields.io/badge/License-MIT%20%2B%20Apache--2.0-0284c7.svg)](./LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)
[![Local-First](https://img.shields.io/badge/Architecture-Local--First%20%2B%20E2EE%20P2P-10b981.svg)](./docs/p2p-webrtc-collaboration-spec.md)

<h3>
  <a href="https://vedariy.github.io/mindmapix/">🚀 Launch Live App</a>
  &nbsp;·&nbsp;
  <a href="./docs/user-guide.en.md">📖 User Guide</a>
  &nbsp;·&nbsp;
  <a href="#why-mindmapix">✨ Features</a>
  &nbsp;·&nbsp;
  <a href="#quick-start">⚡ Quick Start</a>
  &nbsp;·&nbsp;
  <a href="#clean-architecture--modular-plugins">🧩 Plugins</a>
  &nbsp;·&nbsp;
  <a href="./README.ru.md">🇷🇺 Русский</a>
</h3>

<p>
  Start with a question, map out ideas and pick up where you left off. MindMapix saves maps in your browser without an account. Save a file to keep a separate copy or invite someone to work with you.
</p>

</div>

---

## Your first five minutes with MindMapix

These steps describe the current source tree. In [v0.7.0](https://github.com/Vedariy/mindmapix/releases/tag/v0.7.0), use **Cmd/Ctrl+Enter** to create a map from a topic. Plain Enter saves a note in that release.

1. **Start with a question.** Type “Can my garden go a month without watering?” on Home and press **Enter** to open a map. Add two branches, “What I know” and “What to test”. Or open the [sample garden map](./docs/examples/garden.omx). To save a note and stay on Home, choose **В записи** or press **Alt+Enter** (Option+Enter on Mac).
2. **Plan a test.** Select a branch and open **Инструменты** (Tools) (⌥⇧W on Mac, Alt+Shift+W on Windows and Linux). Add a checklist or sketch. The [work tools guide](./docs/work-tools.md) includes exercises and optional local MCP setup in Russian.
3. **Pick up where you left off.** Check **My maps** for the file status. Stars you hide still have a map in the library. Save browser-only maps to disk before clearing site data.

### Sort through an archive

Open **Мои карты → Найти карты на диске** (My maps → Find maps on disk) and choose a folder. Files from the same folder cluster together. Larger stars represent maps with more nodes. Select a star to outline its folder and trace lines to identical copies.

For home directory or drive searches, [run MindMapix locally](#quick-start) on your computer. Once the search finishes or you stop it, select a file by its path.

| Control | Effect |
| --- | --- |
| Star | Mark one copy as primary. A gold glow identifies it. You can choose a different primary later. |
| Link | Available on other copies once a primary is set. Moves the duplicate to the system trash and puts a symbolic link in its place. Editing through that link changes the primary file. |
| Trash | Moves a duplicate to the system trash. A unique file stays on disk and is hidden from future searches until restored from the app’s Trash list. |

Check both paths before confirming a disk change. MindMapix blocks removal and replacement of a file with known direct links. Paths of links it creates are recorded locally in `~/.mindmapix/links-v1`. Changing the primary does not redirect links. Renaming a file outside MindMapix can break them. External links outside the search scope may go undetected. Primary choices and hidden files are remembered in this browser. The browser folder picker supports read-only searches.


<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/preview-organic-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/preview-organic-light.svg" />
    <img src="./docs/assets/preview-organic-light.svg" alt="mindmapix Organic Mind Map Preview (rendered natively by mindmapix SVG engine)" width="96%" />
  </picture>
  <br />
  <sub><em>Rendered directly by <code>mindmapix</code>'s tapered cubic-Bezier SVG engine — automatically adapts to your GitHub Light / Dark theme.</em></sub>
</div>

---

## Why `mindmapix`?

| Capability | What you get out of the box |
| :--- | :--- |
| **🌿 True Organic Radiant Graphics** | Tapered cubic Bezier branches with adjustable curve steepness, text flowing above the contour, **context-adaptive node gizmo** (protected 5-orb MindMapix core + contextual plugin orbs & pluggable skins), 9 semantic box shapes, 6 central shapes, cloud boundaries, and non-overlapping branch badges. |
| **🧭 2D Branch Canopy Rotation (`↺`)** | Rotate any expanded branch's entire child canopy in full 2D (`↑ Up`, `↓ Down`, diagonals, or freehand) with a live **Protractor Compass HUD** (`Shift` 15° snap, `Alt` freehand, `Click` +45°, `Alt+Click` reset) while `Tab`, `Enter`, and `SmartLayout` naturally follow the rotated direction. |
| **🌳 Tree Folding & `Alt+Drag` Relinking** | 1-click on-canvas junction folding (`−` / `+N`, `Alt+Click` recursive subtree fold), level folding (`Alt+1..4`, `Alt+0` expand all), and **`Alt+Drag` branch detaching** to relink any subtree to a new parent or turn a leaf node into a sticky note. |
| **🗒️ Sticky Leaflets & Organic Clusters** | Drop freeform sticky notes anywhere on the canvas — nearby notes auto-merge into titled organic cluster hulls tethered to the nearest branch, spawn cluster neighbors from the adaptive gizmo, clone with `Shift+Drag`, and crystallize into map branches in 1 Undo step. |
| **📦 Universal Archive Rescue** | Open legacy **`.imx`** (v7 / v10 / v11), **MindManager (`.mmap`)**, **ThinkIt / MyThoughts (`.mytx`)**, **`.omx`**, and full-library **`.mindmapix.zip`** backups 100% client-side — preserving MultiMaps, notes, links, tasks, relationships, and embedded images. |
| **🧠 4 Synchronized Thinking Modes** | Switch the same graph instantaneously between **Organic**, **Speed Map**, **360° Radial Sunburst**, and **Fast Capture (Idea Bubbles)** with hierarchical cluster packing. |
| **Home, workspaces and notes** | Create a map with Enter, save a note with Alt+Enter or insert a line break with Shift+Enter. Connect stars, browse the library and export a backup in My maps. Backups include notes in Trash. Private entries have a separate archive. |
| **📄 Split-Screen Document Preview** | Click any `📎` attachment (`.md`, `.docx`/`.docs`, `.txt`, `.pdf`) to auto-hide the formatting panel and split the screen — **mind map on the left, live document reader on the right** (resizable divider, plugin-extensible). |
| **🔐 E2EE P2P Collaboration** | WebRTC + Yjs, live cursors, per-user undo, camera follow and 32 KB attachment chunks. [Invite a guest from localhost](./docs/user-guide.en.md#10-real-time-multiplayer-live-p2p--end-to-end-encrypted) or use your own server. |
| **🔢 Power-User Editing** | Free-canvas panning on empty space (3-finger trackpad / `LMB` on background, `MMB` / `Space+Drag` anywhere), `Shift+Drag` or dock `Marquee` (`V`) box selection, 2-finger / wheel cursor-anchored zoom, **context-aware `Cmd/Ctrl+V` paste** (into selected branch, sticky cluster, or cursor position), fused contextual dock shelves & `+` creation menu, `1. 2. 3.` numbering, `Alt+H` History timeline & version snapshots, `Alt+L` node locking, presentation (`F5`), and **Obsidian Velvet** Dark Theme. |

<details>
<summary><strong>🗺️ View MultiMaps Showcase (Multiple Central Ideas on One Canvas)</strong></summary>
<br />
<div align="center">
  <img src="./docs/assets/preview-multimap.svg" alt="mindmapix MultiMaps Preview" width="94%" />
</div>
</details>

---

## How `mindmapix` Compares

| Feature | **mindmapix** | iMindMap / Ayoa | MindManager | XMind | Excalidraw / Miro |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Tapered Organic Bezier Branches** | ✅ | ✅ | ⚠️ | ⚠️ | ❌ |
| **Import `.imx` + `.mmap` + `.mytx`** | ✅ | `.imx` only | `.mmap` only | ⚠️ | ❌ |
| **100% Local-First (No Account / Cloud)** | ✅ | ❌ | ⚠️ | ⚠️ | ⚠️ |
| **Zero-Backend E2EE P2P Collaboration** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Workspaces + Nested Sub-maps (Drill-down)** | ✅ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| **Split-Screen `.md` / `.docx` / `.pdf` Reader** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Extensible Clean Architecture Plugins** | ✅ | ❌ | ⚠️ | ❌ | ⚠️ |
| **Price & License** | **Free · MIT + Apache-2.0** | Paid SaaS | Paid Desktop | Freemium | Freemium SaaS |

---

## Clean Architecture & Modular Plugins

`mindmapix` enforces a strict inward **Dependency Rule** (verified automatically on every commit by [`cleanArchitecture.test.ts`](./src/__tests__/architecture/cleanArchitecture.test.ts)): **Core (`MIT`) never imports Plugins (`Apache-2.0`)**.

```mermaid
flowchart LR
    subgraph CORE["MIT Core (src/core · src/io · src/components · src/routes)"]
        UI["React 19 Views\nOrganic · Speed · Radial · Fast Capture"] <--> Store["TanStack Store\n+ Immer Patches (150-step Undo)"]
        Store <--> IDB["IndexedDB v6\nWorkspaces · Maps · Sub-maps · Impulses · Assets"]
        Ports["Plugin Ports & Adaptive Gizmo Solver\nTemplates · Importers · Exporters · Content · Gizmos · Collab"]
    end

    subgraph PLUGINS["Apache-2.0 Official Plugins (src/plugins/*)"]
        P1["p2p-collab\nWebRTC + Yjs"]
        P2["map-importers\nMindManager .mmap · ThinkIt .mytx"]
        P3["file-viewers\n.md · .docx/.docs · .txt · .pdf"]
        P4["aqal-methodology\nAQAL 2.0 + 63 Playbooks"]
        P5["markdown-export\nGFM .md Exporter"]
        P6["sticky-clusters\nSticky Leaflets & Organic Clusters"]
        P7["branch-rotation\n2D Canopy Rotation + Compass HUD"]
        P8["media-content\nImages · Audio · Video · Files"]
    end

    P1 & P2 & P3 & P4 & P5 & P6 & P7 & P8 --> Ports
```

The diagram shows a selection. The [built-in registry](./src/plugins/index.ts) includes the following plugins.

| Plugin (`src/plugins/*`) | License | Capabilities |
| :--- | :---: | :--- |
| `local-cothinker` | `Apache-2.0` | Local model connections and branch dialogue |
| `thought-space` | `Apache-2.0` | Thought projections, previews and private entries |
| `attention-soundscapes` | `Apache-2.0` | Focus and ambient sound |
| `cognitive-physics` | `Apache-2.0` | Thinking lenses and semantic cues |
| `scenario-guides` | `Apache-2.0` | Scenario maps, guidebooks and guided onboarding |
| `work-tools` | `Apache-2.0` | Checklists, sketches and [work tools](./docs/work-tools.md) |
| `p2p-collab` | `Apache-2.0` | Serverless WebRTC + Yjs CRDT real-time collaboration, E2EE, peer cursors, per-user Undo, 32 KB asset streaming |
| `branch-rotation` | `Apache-2.0` | 2D subtree canopy rotation (`↺` gizmo orb, live SVG Protractor Compass HUD, magnetic 45°/90° & `Shift` 15° snapping, `•••` orientation presets) |
| `sticky-clusters` | `Apache-2.0` | Freeform sticky leaflets with automatic organic cluster hulls, branch tethering, adaptive `+🗒` cluster gizmo orb, `Shift+Drag` cloning, and `Alt+Drag` leaf-to-note conversion |
| `media-content` | `Apache-2.0` | Polymorphic canvas content handlers (frameless images, inline audio/video players, file cards) and smart clipboard/drop ingestion |
| `map-importers` | `Apache-2.0` | Client-side MindManager (`.mmap`: FloatingTopics, notes, links, tasks, relationships) & ThinkIt (`.mytx`: curves, colors, images) importers |
| `file-viewers` | `Apache-2.0` | Split-screen document preview for Markdown (`.md`), Word (`.docx`/`.docs`), PDF (`.pdf`), and code/text (`.txt`, `.json`, `.csv`, etc.) |
| `aqal-methodology` | `Apache-2.0` | AQAL 2.0 Integral Thinking Map & Workspace (4-quadrant compass, blind-spot radar, Cynefin router, 63 Centaur playbooks, dialectical synthesis) |
| `markdown-export` | `Apache-2.0` | Export hierarchy, task checkboxes, notes, sticky clusters, attachments, and cross-relationships to clean GitHub-Flavored Markdown (`.md`) |

Every plugin can be toggled on/off at runtime via **App Settings → Modular Plugins** (`Cmd/Ctrl + ,`).

---

## Quick Start

### 1. Run locally from source

Use Node.js 22 and pnpm 9. If you already have the project, start with the install step at the project root.

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install --frozen-lockfile
npm run build
node bin/mindmapix.mjs
```

Open the address printed by the server (default `http://127.0.0.1:4173`). It includes `/ws-signaling` and accepts `--port`, `--lan` and `--no-open`. Repeat the last command to restart it. Rebuild after source changes.

**Sharing from localhost, Docker or Vite.** Open **Live P2P**, start an Internet session and use **Copy link**. The guest opens [MindMapix on GitHub Pages](https://vedariy.github.io/mindmapix/). Nostr handles discovery and WebRTC carries the map. Keep your local tab open and share the secret link only with trusted editors. For LAN / VPN select **На этом сервере** on a shared HTTPS address with WebSocket signaling.

### 2. One-Command Self-Hosting with Docker (GHCR, Port `8080`)

```bash
docker run --rm -p 8080:8080 ghcr.io/vedariy/mindmapix:latest
```

Open `http://localhost:8080`. The multi-arch container (`linux/amd64`, `linux/arm64`) includes both the Local-First PWA bundle and the built-in zero-knowledge `/ws-signaling` WebRTC relay (with `/health` probe). To build locally from source instead:

```bash
docker build -t mindmapix .
docker run --rm -p 8080:8080 mindmapix
```

### 3. Install as Offline Desktop / Mobile App (PWA)

Open **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)** (or your local instance) and click **Install App** in your browser's address bar / menu — `mindmapix` installs as a standalone offline-ready app with a built-in Service Worker cache.

### 4. Local Development (`Node.js >= 20`, `pnpm >= 9`)

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173`. The Vite dev server provides `/ws-signaling` for same-server sessions.

```bash
pnpm typecheck       # TypeScript strict check
pnpm test            # Vitest suite (geometry, folding, history, sticky clusters, .imx/.mmap/.mytx, UI, P2P CRDT, CLI/PWA, Clean Architecture)
pnpm build           # Production static SPA + PWA bundle -> dist/
pnpm generate:demos  # Regenerate public synthetic fixtures/imx/*.imx
```

### 5. Optional Standalone WebRTC Signaling Relay (~50 LoC)

```bash
PORT=8787 node scripts/signaling-server.mjs
```

In same-server mode, configure the relay URL on both devices. Clients hash room topics with SHA-256 and encrypt WebSocket signaling and fallback data with AES-GCM.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Tab` / `Insert` | Add child organic branch |
| `Cmd/Ctrl + Shift + Enter` | Add child box branch |
| `Enter` / `Shift + Enter` | Add sibling branch (after / before) |
| `F2` or start typing | Inline edit selected branch or relationship label |
| `Shift + Click` / `Cmd/Ctrl + Click` | Multi-select nodes (batch style & `1. 2. 3.` numbering) |
| `3-Finger` / Empty-Space Drag / `MMB` / `Space + Drag` | Pan canvas (`2-Finger` / Wheel to zoom; `Shift + Drag` or `V` for Marquee selection) |
| `F` or `Cmd/Ctrl + 0` | Fit entire mind map to viewport |
| `Cmd/Ctrl + K` | Toggle Outline & live search drawer |
| `F5` | Start Presentation fly-over mode |
| `Cmd/Ctrl + /` (`Shift + Cmd/Ctrl + /`) | Fold / unfold selected subtree (with `Shift` — recursively all nested branches) |
| `Alt + 1..4` / `Alt + 0` | Fold tree to Level 1..4 / Expand entire mind map (`Alt + -` / `Alt + =` fold/unfold selected) |
| `Alt + Drag` *(on branch/node)* | Detach & relink branch to a new parent, or drop a leaf node in empty space to turn it into a sticky note |
| `Alt + Double-Click` *(empty canvas)* | Spawn a freeform Sticky Leaflet note anywhere on the canvas |
| `Alt + P` / `Alt + L` | Pin (lock from auto-layout) / Lock node |
| `Cmd/Ctrl + Z` / `Shift + Z` | Undo / Redo (isolated per peer in Live P2P!) |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | Save `.omx` archive / Open `.imx`, `.mmap`, `.mytx`, `.omx` |

---

## Technical Documentation

- **[Full-Featured User Guide & Get Started (EN)](./docs/user-guide.en.md)** · **[Русская версия](./docs/user-guide.md)**
- [Context-Adaptive Node Gizmo & 2D Branch Canopy Rotation Architecture](./docs/adaptive-gizmo-and-canopy-rotation.md)
- [`.imx` Archive Format Specification (v7–v11 Reverse Engineering)](./docs/imx-format-specification.md)
- [P2P WebRTC + Yjs E2EE Collaboration Specification](./docs/p2p-webrtc-collaboration-spec.md)
- [Architecture & Geometry Specification](./docs/mvp-specification.md)
- [AQAL 2.0 Integral Thinking Map & 63 Methodology Playbooks](./docs/aqal-thinking-map.md)
- [Contributing & Plugin Authoring Guide](./CONTRIBUTING.md)

---

## License & Notice

- **Core Engine, Codecs & Plugin SDK** (`src/core/`, `src/io/`, `src/components/`, `src/routes/`): **[MIT License](./LICENSE)**
- **Official First-Party Plugins** (`src/plugins/*`): **[Apache License 2.0](./src/plugins/LICENSE)** (see [`NOTICE`](./NOTICE))

*`mindmapix` is an independent open-source project and is not affiliated with, endorsed by, or sponsored by OpenGenius, Ayoa, ThinkBuzan, MindManager, or MyThoughts. References to `.imx`, `.mmap`, and `.mytx` file structures describe interoperability with user-created mind map archives.*
