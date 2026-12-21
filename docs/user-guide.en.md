# `mindmapix` Full-Featured User Guide & Get Started

> 🇷🇺 **[Читать на русском (`docs/user-guide.md`)](./user-guide.md)** · 🇬🇧 **English**

Welcome to **`mindmapix`** — a private, **Local-First** organic mind map editor with native client-side import for iMindMap (`.imx` v7–v11), MindManager (`.mmap`), and ThinkIt / MyThoughts (`.mytx`), four synchronized thinking views, freeform sticky leaflets with organic clusters, nested sub-maps, Split-Screen document preview, the **AQAL Workspace 2.0** integral thinking engine, and zero-backend **Live P2P Collaboration (WebRTC + Yjs E2EE)**.

---

## Table of Contents

1. [Local-First Philosophy & Storage Architecture](#1-local-first-philosophy--storage-architecture)
2. [Get Started: Launch & Your First Mind Map in 5 Minutes](#2-get-started-launch--your-first-mind-map-in-5-minutes)
3. [Home, notes and library](#3-home-notes-and-library)
4. [4 Synchronized Thinking Modes (Views)](#4-4-synchronized-thinking-modes-views)
5. [Working with Nodes, Context-Adaptive Gizmo, 2D Canopy Rotation, Tree Folding, Alt-Relinking & Sticky Leaflets](#5-working-with-nodes-context-adaptive-gizmo-2d-canopy-rotation-tree-folding-alt-relinking--sticky-leaflets)
6. [Rich Node Content, Split-Screen Document Reader & Nested Sub-maps](#6-rich-node-content-split-screen-document-reader--nested-sub-maps)
7. [First-Class Relationships (Cross-Branch Links)](#7-first-class-relationships-cross-branch-links)
8. [AQAL Workspace 2.0 Integral Mode & 63 Centaur Playbooks](#8-aqal-workspace-20-integral-mode--63-centaur-playbooks)
9. [Outline & Live Search + Presentation Fly-Over Mode](#9-outline--live-search--presentation-fly-over-mode)
10. [Real-Time Multiplayer (`Live P2P` · End-to-End Encrypted)](#10-real-time-multiplayer-live-p2p--end-to-end-encrypted)
11. [Import, Export & Backup Format Matrix](#11-import-export--backup-format-matrix)
12. [App Settings, Dark Theme & Modular Plugins](#12-app-settings-dark-theme--modular-plugins)
13. [Complete Keyboard Shortcuts Reference](#13-complete-keyboard-shortcuts-reference)
14. [Practical Recipes & Troubleshooting (FAQ)](#14-practical-recipes--troubleshooting-faq)

---

## 1. Local-First Philosophy & Storage Architecture

- **100% Data Ownership:** Every workspace, mind map, formatted note, image, and attached document lives directly inside your browser's local **`IndexedDB`** database. No account, no cloud sign-up, and no telemetry.
- **Instant Auto-Save & Smart Map Naming:** Every edit on the canvas is automatically persisted to `IndexedDB` within ~400 ms (indicated by the green `✓` badge in the top toolbar). Until manually customized in the top title bar, a new map's title automatically follows the text of its first Central Idea.
- **Portable `.omx` Archives & Direct Disk Sync:** Press `Cmd/Ctrl + S` anytime to package the entire map — including all high-resolution images and binary file attachments — into a single self-contained `.omx` archive (with direct local file overwrite in Chromium browsers via the File System Access API), or export your entire library as `.mindmapix.zip`.

---

## 2. Get Started: Launch & Your First Mind Map in 5 Minutes

### 2.1. Four Ways to Run `mindmapix`

| Scenario | Command / Action | Best For |
| :--- | :--- | :--- |
| **1. Instant Web App / 1-Click PWA** | Open **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)** *(click Install App for offline desktop use)* | Zero-install & offline use on any desktop or tablet browser |
| **Local CLI with Node.js 22** | [Build from source](../README.md#quick-start), then run `node bin/mindmapix.mjs` | Local server with `/ws-signaling` on port 4173 by default |
| **Docker (GHCR)** | `docker run --rm -p 8080:8080 ghcr.io/vedariy/mindmapix:latest` | Hosting inside a private company network on port `8080` with built-in `/ws-signaling` |
| **Development (`pnpm`)** | `pnpm install && pnpm dev` → `http://127.0.0.1:5173` | Customizing the app or authoring new plugins |

### 2.2. Build Your First Mind Map in 60 Seconds

```mermaid
flowchart LR
  S1["1. Create a Map\n(New / Fast Capture / AQAL)"] --> S2["2. Grow Branches\n(Tab = child, Enter = sibling)"]
  S2 --> S3["3. Shape Meaning\n(Colors, Boxes, Relationships)"]
  S3 --> S4["4. Attach Knowledge\n(Notes, .md/.pdf in Split-Screen)"]
  S4 --> S5["5. Backup or Collaborate\n(Cmd+S to .omx / Live P2P)"]
```

1. **Create a map.** On Home, type a topic and press **Enter** or choose the arrow. Leave the field empty for a blank map. Use **Cmd/Ctrl+Enter** with a topic in v0.7.0.
2. **Name your Central Idea:** Double-click the central node (or press `F2`), type your topic, and press `Enter`.
3. **Grow your tree at the speed of thought (keyboard-only flow):**
   - Press **`Tab`** — spawns an organic child branch and immediately opens inline editing.
   - Press **`Enter`** to commit text; press **`Enter`** again to add a sibling branch at the same level (`Shift + Enter` inserts above).
   - Press **`Cmd/Ctrl + Shift + Enter`** — creates an emphasized **Box Branch** for key takeaways, quotes, deliverables, or decisions.
4. **Auto-balance the layout in 1 click:** Click the magic wand icon (**`Clean Up / SmartLayout`**) in the top center bar to fan out all branches symmetrically with zero overlaps.
5. **Attach rich context & read side-by-side:** Select any branch, open **Inspector → Content**, write formatted notes, or attach a `.md`, `.docx`, `.pdf`, or `.txt` file. Click the purple **`📎`** badge right on the branch to open the document in **Split-Screen Preview** next to your map!
6. **Save a portable archive:** Press **`Cmd/Ctrl + S`** (**File → Save Project `.omx`**) to download a complete offline backup.

---

## 3. Home, notes and library

In InStream you can bookmark Home `/`, the library `/?view=library` and the sky `/?view=sky`. Use Back and Forward to move between them. A link such as `/map/<mapId>?focus=<nodeId>&view=library` opens a node and sets the library as the return destination. The map must be available in this browser. The link does not transfer its contents.

### Start with a thought

With no maps or notes yet, type a topic directly in the field. **Не знаете, с чего начать?** offers seven prompts. Open **Гид** in the lower left to practise adding a branch or connecting two ideas. You can return to your draft after the exercise. Once you create a map, the editor has its own guide.

| Home input | What happens in the current source build |
| --- | --- |
| **Enter** or **Cmd/Ctrl+Enter** | Opens a map. A single line becomes the central idea. A question sets the intention. Multiple lines can open in Stream. |
| **В записи** or **Alt+Enter** (Option+Enter on Mac) | Saves a note and keeps the input ready for another. |
| **Shift+Enter** | Inserts a line break. |

**In v0.7.0**, Enter with text saves a note. Use Cmd/Ctrl+Enter to create a map with a topic. Editor shortcuts are listed in section 13.

With three or more notes on the field, type a topic and press **Enter** to make them branches. Choose **Раскрыть в карту** with an empty field to use “Мои мысли” as the title. Open **Вид карты** to choose a view.

### Find or restore a thought

- **Записи** opens saved notes. Restore a discarded note via **Корзина → Восстановить** on Home.
- **Мои карты** shows the workspace stars. **Убрать с неба** hides a star and keeps the map in the library. Restore the star from Trash on Home. **Удалить карту** deletes the map, attachments and history.
- **Мои карты → Найти карты на диске** searches files. Temporary folders, builds and fixtures are skipped by default. **Показывать служебные файлы** includes them in the next search. **Мусор** hides a unique file. Removing a verified duplicate moves it to the system trash. Younger maps sit closer to the centre. Star size reflects node count. Recently edited maps glow blue and gradually turn red. Larger maps cool more slowly. The ≈ symbol marks an estimated age based on file dates. A gold α marks the map with the most nodes in each multi-map folder. The most recent edit breaks ties.
  - Reopening shows the last completed search. Selecting a star from a local overview automatically verifies that file on disk so you can add the map without rescanning the entire galaxy. **Обновить** repeats the search in the same scope (to discover new files, move files or remove duplicates). For a manually selected folder, choose it again when prompted. **Забыть список** removes the saved overview from the browser. The snapshot contains paths, titles and metadata and excludes file contents.
  - **Контуры** shows all folders, the selected folder or no outlines. Drag a star onto another star or inside another folder outline. Review both paths before confirming. This moves the actual file on disk. Existing files are never overwritten.
  - Moves require a local home or computer search and a single volume supporting hard links. Refresh the search to work with files after access expires (30 minutes after discovery), after a server restart or in a new session.
- **Мои карты → Библиотека** opens workspaces, cards, topology and search. Press **/** to search. Home also offers **Шаблоны** and **Открыть файл**.

- **Zero-Guilt `Impulses` Buffer & Global `Alt + Shift + S` (`⌥⇧S`) Quick Capture:**
  - Free of `Inbox (N)` debt counters: impulses persist quietly in `IndexedDB` and surface semantic resonances (**`+ Supports`**, **`⚡ Grounding Check`**, **`✧ Cross-Map Bridge`**) against open `?` questions, unverified assumptions, and `✧ Goals` in your maps (strictly honoring `air-gapped` map privacy policies).
  - Integrate any impulse into a map as a sticky leaflet in 1 click (automatically linking the source map when bridging across maps) or unfold it into a new map. Inside any open map, press **`Alt + Shift + S` (`⌥⇧S`)** to capture an impulse without losing focus.
- **Continue Flow Hero, Sub-map Stacking & Full-Window Drag & Drop:**
  - Your most recently developed map is highlighted at the top (**Continue Flow**, with 1-click entry into the canvas or its **`✧ Horizon`**). Nested **`🗺️ Sub-maps`** fold cleanly into an expandable stack on their parent card, hovering a card illuminates related source models & projections, the 3-tab **Templates & Guides** shelf lets you launch hands-on interactive practice tracks anytime, and dropping `.omx`, `.imx`, `.mmap`, `.mytx`, or `.mindmapix.zip` anywhere on the window imports instantly.

---

## 4. 4 Synchronized Thinking Modes (Views)

Use the view switcher pills in the top center toolbar (**`Organic` · `Speed` · `Radial` · `Bubbles`**) to view and edit the **exact same underlying graph** through four cognitive lenses:

### 4.1. Organic View (`Organic Mind Map`)
Classic Tony Buzan / iMindMap radiant aesthetics:
- Smoothly tapered cubic Bezier branches with labels flowing cleanly along the upper contour (automatically reversed in the left hemisphere so text never renders upside down).
- **Custom Bezier Sculpting & Curve Steepness:** Toggle **`Control Points`** (spline icon in the toolbar or blue tile in the `•••` popup) to drag handles `C1` and `C2`. Bending the terminal tangent `C2 → P3` across the vertical axis automatically mirrors the child subtree to match the exit direction. Deselecting nodes switches the Inspector to the compact **Canvas & Map Style** card where you can tune overall **Branch Steepness** (*Gentle* · *Classic* · *Steep*).
- **MultiMaps (Multiple Central Ideas):** Click the target icon (**`Add Central Idea`**) in the top toolbar to place multiple independent or cross-linked trees on the same infinite canvas.

### 4.2. Speed Map (`Speed`)
Clean, modern capsule cards connected by crisp guide curves — ideal for dense engineering breakdowns, WBS trees, and backlogs with longer labels.

### 4.3. 360° Radial Map (`Radial`)
A concentric sunburst diagram where angular sector widths automatically reflect subtree weights:
- **Subtree Focus-In:** Drill into any branch to make it the temporary center of the 360° ring, then step back out with **`Up One Level`**.
- Includes a top pill switcher whenever a document contains multiple roots (`MultiMaps`).

### 4.4. Idea Bubbles (`Fast Capture`)
Frictionless, non-judgmental idea capture before hierarchy gets in the way:
- Type into the bottom dock and press:
  - **`Enter`** — fire a bubble into the active target cluster and keep typing immediately;
  - **`Tab`** — create a bubble and dive inside it as the new target parent;
  - **`Shift + Tab`** — step up to the parent cluster (`Esc` jumps back to the root).
- Sibling bubbles pack automatically into non-overlapping constellations wrapped in soft **Group Halos**.
- Drag any bubble *onto another bubble* to reparent an entire idea cluster.
- Toggle **`Focus Flow`** to dim unrelated clusters, and click **`To Map →`** when finished to lay out all captured bubbles into a clean Organic Mind Map.

### 4.5. Contextual Fast Toolbar with Fused Shelves, `+` Creation Menu & Zen Auto-Hide
Maximize canvas space while showing only tools that make domain sense right now:
- **Contextual Fast Toolbar:** A floating dock (bottom-center by default):
  - **Branded `+` Creation Button:** Hovering reveals an upward fused child shelf (*Organic Branch*, *Box*, *Central Idea*, *Sticky Note*), and creating any item automatically pans/centers the viewport so the new object and inline editor are always 100% visible on screen.
  - **Fused Contextual Shelves:** Selecting multiple objects or activating a tool grows its contextual sub-panel directly out of the active icon's silhouette.
  - **Smart Action Applicability:** Tools appear dynamically only when meaningful (`1. 2. 3.` numbering and `↻/↺` sibling reorder when ≥ 2 same-rank nodes are selected, `Pin`/`Lock` when nodes are selected, `Cloud Boundary` on non-central branches).
- **Zen Auto-Hide via Right Brand Logo:** Click the `mindmapix` logo button at the far right of the top toolbar to unpin and hide the main toolbar into a compact corner badge. Hovering over the top-right logo smoothly reveals the full toolbar whenever needed, and clicking the logo again pins it back permanently.

---

## 5. Working with Nodes, Context-Adaptive Gizmo, 2D Canopy Rotation, Tree Folding, Alt-Relinking & Sticky Leaflets

Hovering or selecting any node in `Organic` or `Speed` view reveals the **Context-Adaptive Branch Target Gizmo** at its outward tip (with a seamless hover hit-bridge that keeps the gizmo steady during diagonal cursor motion):

1. **Blue Move Orb (`Move` / Central Hub):** Drag to reposition the branch and its entire subtree freely (crossing the central root automatically mirrors the subtree; holding `Alt` detaches the branch to relink its parent or convert a leaf node into a sticky note; displays a `🔒` lock icon when the node is locked).
2. **Red-Orange `+` Orb (`Organic`):** Click or drag outward to grow a new organic child branch (automatically hidden on `🔒` locked nodes).
3. **Yellow Box `+` Orb (`Box`):** Click or drag outward to create a child Box node.
4. **Grey `•••` Orb (`Context Popup`):** Opens the **3×3 Quick Tool Grid** (plus contextual plugin strips):
   - **(1,1) Yellow:** Convert an organic branch into a `Box` node (or vice versa).
   - **(1,2) Lime:** Draw a cross-branch **Relationship** arrow to another node.
   - **(1,3) Blue:** Show / hide cubic Bezier control handles.
   - **(2,1) Red:** Delete the node and its subtree (`Delete` / `Backspace`).
   - **(2,2) Emerald:** Insert an intermediate parent branch *before* this node (on a central node: run `Clean Up`).
   - **(2,3) Cyan:** Wrap or unwrap the entire subtree in a wavy **Cloud Boundary**.
   - **(3,1) Indigo:** Inline edit node text (`F2`).
   - **(3,2) Terracotta (Brush):** Swatch palette, central/box shape picker, Bold/Italic, Fold/Unfold (`+N`), `📌 Pin`, and `🔒 Lock`.
   - **(3,3) Pink (Attachments):** Quick emoji icons (`⭐`, `💡`, `🔥`, `✅`, `⚠️`, etc.) and jump to Notes / Files.
5. **Symmetrical `−` / `+N` Orb (`Fold / Unfold`):** Appears on every node with children — folds or unfolds the subtree in 1 click (`Alt + Click` recursively folds/unfolds all nested sub-branches).
6. **Adaptive Plugin Slots & Attention Budget:**
   - On classic mindmap tree nodes, all 5 baseline MindMapix orbs are protected (`reservedCore`), while up to **2** contextual plugin orbs appear in the inner diagonal pockets:
     - on an **expanded branch with children** — the teal **`↺` Rotate Canopy** orb (`branch-rotation`);
     - on a **freeform sticky note** — the amber **`+🗒` Spawn Cluster Neighbor** orb (`sticky-clusters`).
   - If more than 2 plugin actions apply to the same node simultaneously, the gizmo never becomes cluttered — extra actions automatically flow into the top strip of the `•••` popup (indicated by a `+k` badge on `•••`).

### 2D Branch Canopy Rotation (`↺` · `branch-rotation` Plugin)
When a branch grows a wide horizontal fan of sub-branches that collides with neighbors while plenty of open canvas space sits above or below, rotate its entire child canopy in full 2D:
- **Interactive Drag on `↺` with Live Protractor Compass HUD:** Drag the teal `↺` orb around the branch tip (pulling your cursor further out from the hub increases angular precision):
  - the branch junction itself and any free sticky notes on the canvas stay in place, while all children, grandchildren, branch images, and the gizmo's own orientation rotate smoothly around the branch tip — and **the incoming parent stem automatically bends around the back of the junction** so its arrival stays strictly perpendicular to the rotated canopy fan without ever slicing across child branches;
  - **magnetic snapping (`±4.5°`)** locks cleanly onto the 8 compass directions (`0°`, `±45°`, `±90°` Up/Down, `±135°`, `180°`) and the branch's natural horizontal angle;
  - hold **`Shift`** for strict **`15°`** increments, **`Alt` / `⌘`** for freehand sub-degree precision, or press **`Esc`** to cancel mid-drag. Releasing the pointer commits the entire rotation as **1 single Undo step**.
- **Quick Clicks & Orientation Presets:**
  - **Single Click on `↺`** — step **`+45°`** clockwise (**`Shift + Click`** — step **`−45°`** counter-clockwise);
  - **`Alt + Click` or Double-Click on `↺`** — reset canopy back to natural horizontal orientation;
  - inside the **`•••` popup**, use the one-click preset strip: **`↺ −45°`**, **`↑ Up`**, **`↓ Down`**, **`↻ +45°`**, and **`Reset`**.
- **Seamless Editing & 2D Canopy Untangling (`MagicWand`):** Pressing **`Tab`** on a rotated branch spawns new children further along the rotated growth vector (e.g., upward), **`Enter`** fans siblings laterally perpendicular to the growth angle, and **`Clean Up / SmartLayout`** recursively formats every nested canopy in its own 2D frame, unfolds self-crossing backward stem loops, and separates 2D subtree + Bezier contours across siblings, hemispheres, and `MultiMaps` while preserving intentional canopy rotations.

### Free-Canvas Panning, Cursor Zoom, Marquee Selection & Smart Clipboard Paste (`Cmd/Ctrl + V`)
- **Natural Panning & Zoom:** Pan the canvas with a **three-finger gesture** on trackpad/touchscreen, dragging on empty canvas background, **Middle Mouse Button (MMB)**, or **`Space + LMB Drag`** (`MMB` and `Space + LMB` work even directly over nodes). Zoom smoothly around the cursor / touch midpoint with **two fingers** or the **mouse wheel** (no `Ctrl/Cmd` needed).
- **Marquee Box Selection:** Hold **`Shift` + Drag** on empty canvas space (`Cmd/Ctrl + Drag` toggles selection) or toggle the **Marquee (`V` / `M`, `H` or `Esc` to return)** tool in the bottom dock to box-select branches, blocks, relationships, and sticky notes.
- **3-State Context-Aware Paste (`Cmd/Ctrl + V`):**
  1. **Tree node / branch selected:** Pasted text, URLs, or images immediately attach as a new **`Box` child branch** of the selected node.
  2. **Free sticky note selected:** Pasted content lands in the nearest free slot next to that note, growing or forming an **organic cluster**.
  3. **Nothing selected:** Pasted content spawns directly **at your mouse cursor** (when hovering over the visible canvas) or at the **center of the visible canvas** (when the cursor is outside the viewport or over a toolbar).

### Tree Folding & Level Navigation
- **Direct On-Canvas Junction Controls:** Expanded branches display a calm, neutral **4-dot gizmo rosette** right at their fork junction by default (hovering or clicking opens the full node gizmo), and **holding `Alt`** instantly transforms every junction rosette into a **`−`** fold tool (`Alt + Click` folds the branch, `Alt + Shift + Click` folds recursively). Folded branches (and folded Central Ideas in `MultiMaps`) display an outward **`+N`** pill showing hidden descendant count.
- **1-Click & Keyboard Tree Levels:** Use the Tree Folding menu next to `Clean Up` in the top toolbar, the **`Lv. 1` · `Lv. 2` · `Lv. 3` · `All`** bar in the Outline Drawer, or press **`Alt + 1..4`** to fold the map to Level `1..4` and **`Alt + 0`** to expand all.
- **Smart Selection Lifting:** If a deeply nested selected node becomes hidden inside a folded ancestor, selection automatically lifts to the nearest visible ancestor.

### Detach, Relink Parent & Demote Leaf to Note (`Alt + Drag`)
Hold **`Alt`** (`Option` on macOS) while dragging any branch or box (you can press or release `Alt` dynamically mid-drag, or press `Esc` to cancel):
- **Drop onto another node/branch → Relink Parent (`🔗 Attach to "…"`):** Works on any unlocked non-central branch (including entire subtrees and multi-selections) with cycle and lock protection. Inherits the new parent's branch color, aligns subtree exit direction, and records the entire move + relink as **1 single Undo step**.
- **Drop an extreme leaf node in empty canvas space → Sticky Leaflet (`🗒 Release → to sticky leaflet`):** If the dragged node has no children (`childrenIds.length === 0`) and is released over open canvas without connecting to another node, it atomically turns into a freeform Sticky Leaflet preserving text, icons, and matching color tone (also in **1 single Undo step**).

### Freeform Sticky Leaflets & Organic Clusters (`sticky-clusters`)
The **`sticky-clusters`** plugin lets you jot down loose thoughts anywhere near your map before deciding where they belong:
- **Spawn Leaflets:** **`Alt + Double-Click`** anywhere on the empty canvas (or enable **`🗒 Leaflets`** mode in the top-right toolbar for plain double-click creation). Pressing **`Tab`** while typing spawns the next adjacent leaflet in the same cluster.
- **Automatic Organic Clusters:** Nearby leaflets automatically merge inside a smooth organic hull (double-click its pill header to name the cluster). Each cluster is coordinate-tethered to the nearest map branch and moves smoothly with it (collapsing neatly into a `🗒 N` badge when its host branch is folded).
- **Clone & Crystallize into Branches:** Hold **`Shift + Drag`** to clone a leaflet or entire cluster, or drag any leaflet/cluster **onto a map node** (or click `🌿` on the cluster header) to crystallize it into real child branches!

### Thought space

Open **Мысли** in the upper left of the free canvas. The commands below use the labels shown in the editor.

1. Select several notes, or choose them in **Мысли → Выбрать состав…**. Click **Обвести вместе** to keep them together without changing their parents or positions. A name is optional.
2. Open the group label and choose **Примерить рядом**. Move the preview with the pointer or arrow keys. Nearby topics are suggestions. Only checked topics are stored. Press **Esc** to cancel.
3. Check two topics and click **Оставить здесь** to save one projection in both contexts. Use **Сравнить по отдельности → Оставить обе** to create two readings with independent annotations. Undo restores the original projection.
4. Choose **Собрать мысль**, select the readings and choose a position. Write a conclusion or use **Оставить без названия**. Revisit its sources or give it a name later in **Из чего возникло**.

A projection keeps the labels it was based on. Open it to compare with changed sources. After deleting a source, use **Мысли → Выдержки из удалённых записей** to remove its saved labels from the current document. This cannot retract copies already shared.

**Показать в другой карте** works between local maps outside a live session. Review any text you include, then confirm the placement in the destination. Anyone you later share that map with will receive the included text. In a live session, saved changes are visible to participants. A read-only participant can still preview a placement locally.

### Exploring a thought in depth

Select a node and open **Мысли → Погрузиться**. The circular layers button on a composition also opens this view. Use the **Целое — Части** slider, the mouse wheel or a two-finger gesture to reveal its parts. Select a part to go deeper. **Esc** dismisses details or returns one level. The path at the top lets you return to an earlier level. Close the view to return to the canvas.

- **Свернуть в узел** folds a contour or a selection into a node. Choose a position, optionally name it and click **Свернуть здесь**. The original nodes keep their positions, parents and connections. Dashed lines represent external links. **Связи и контекст** lists their actual endpoints.
- **Развернуть на карте** shows the original parts alongside the new node. **Скрыть части на карте** restores the compact view. This toggle is local to the current session. A part shared by two folded groups stays visible. Undo reverses creation of the composition.
- **Другое раскрытие** adds an alternative grouping of existing nodes. **Добавить ветвь** creates an actual child in the document.
- **Мысли → Вставить карту как узел** links a local map. Open **Погрузиться → Войти в карту** to explore it read-only. Private map navigation is unavailable in shared sessions. A standalone OMX import keeps only the caption. Include both maps in the same backup to retain the link.

### Private thoughts and links · experimental

Select a node and click **the lock next to Мысли → Создать passkey**. The same passkey must support ML-DSA-65 signatures and WebAuthn PRF. Private input stays locked if either check fails. Use sample data while compatibility with physical authenticators is being tested.

1. Store the recovery code separately from the archive, enter it again and confirm access twice. Return to the same site and browser profile.
2. Under **Только я**, choose **Добавить личное раскрытие** for one node, **Добавить личную связь** for several nodes or **Создать личный мем** for an independent note. Wait for the saved status. The private title and text stay outside the map.
3. **Создать личную копию текста** copies the node text and plain notes. The original, files, history and older copies retain their previous permissions. **Поделиться выводом** adds only the text you type and confirm as a new ordinary branch.
4. Choose **Все записи → Скачать личный архив**. OMX and ZIP backups exclude private entries. After clearing browser data, restore with the encrypted archive, its code and a compatible new passkey. Save a fresh code and archive after recovery. Anyone with both the archive and its code can read the contents without the original passkey.

Close with Esc or the close button. Hiding the tab, starting a presentation or leaving the panel idle for three minutes locks it. Anyone who can see the screen or access the running page can potentially read open content.

### Central & Box Semantic Shapes
- **6 Central Idea Shapes:** Ellipse, Rounded Card, Rectangle, Cloud, Hexagon, Diamond.
- **9 Semantic Box Shapes:** Rounded, Rectangle, Pill, Diamond (decision/fork), Hexagon (synthesis/module), Parallelogram (input/output), Note Sheet, Cloud, and Callout — plus 1-click semantic role presets in the Inspector.

### Multi-Select, Batch Styling & List Numbering (`1. 2. 3.`)
- Hold **`Cmd/Ctrl + Click`** to toggle individual nodes/relationships, or **`Shift + Click`** to select a contiguous range of siblings.
- Apply batch color, typography, box shape, locking (`Alt + L`), or click **`Number 1. 2. 3.`** in the Inspector to number selected branches strictly in top-to-bottom visual order (idempotent on re-run, reversible in 1 click or via a single `Cmd/Ctrl + Z`).

### Sorting & Reordering Sibling Branches Clockwise / Counter-Clockwise (`↻` / `↺`)
Whenever you select **two or more sibling branches sharing the same parent** (`Shift + Click` or `Cmd/Ctrl + Click`), reorder controls appear in the floating selection bar, the right Inspector, and `360° Radial` view — following an intuitive **clock-face** layout around the parent node:

```text
             12:00
        ↖             ↘
   10:00               02:00
     ↑    [ Center ]     ↓
   08:00               04:00
        ↖             ↙
             06:00
```

- **How "Clockwise `↻`" flows on each side of the map:**
  - **On the right side (12:00 → 06:00):** a clock hand sweeps **top to bottom** (`02:00 → 03:00 → 04:00`).
  - **On the left side (06:00 → 12:00):** the same clock hand sweeps **bottom to top** (`07:00 → 09:00 → 11:00`).
  - **All around the Central Idea:** selected branches follow one continuous 360° circle starting from `12:00`.
- **Whole-Branch (Subtree) Movement:** Each branch moves together with all of its sub-items (`subtree`). For example, moving *"Marketing"* carries `Ads`, `Social`, and `Budget` along with it — and if a branch steps across from the right side of the map to the left, its sub-items automatically flip outward to the left and space themselves cleanly with zero text overlaps.
- **Two ways to reorder (example with three right-side branches: `C. Testing`, `A. Design`, `B. Engineering`):**
  1. **`Shift ↻ / ↺` (`Alt + ]` / `Alt + [`):** Rotates each selected branch one seat around the circle without alphabetical sorting (when 2 branches are selected, swaps them in 1 click):
     - *Before (top to bottom):* `Design` → `Engineering` → `Testing`
     - *After one click on `Shift ↻`:* `Testing` → `Design` → `Engineering`
  2. **`Sort A→Z ↻ / ↺` (`Alt + Shift + ]` / `Alt + Shift + [`):** Natural alphabetical & numeric sorting (`1, 2, 3... 10`, `A → Z`):
     - *After `A→Z ↻` (right side, top to bottom):* `A. Design` → `B. Engineering` → `C. Testing`
     - *After `A→Z ↺` (right side, bottom to top):* `C. Testing` → `B. Engineering` → `A. Design`

### Pinning (`Pin`) vs. Locking (`Lock`)
- **`📌 Pin (Alt + P)`** — protects a branch's manual coordinates when running `Clean Up / SmartLayout`.
- **`🔒 Lock (Alt + L)`** — makes a node read-only so structural anchors cannot be accidentally moved, edited, or deleted during live workshops.

### Trying a different context

In Organic view, select one or more nodes and open **Мысли → Примерить рядом** (Thoughts → Try nearby). With multiple nodes selected, the button reads “Вместе · N”. For an existing group, click its label. The originals stay in place.

- Drag the preview, click a position on the canvas, or use the arrow keys. Hold Shift for larger steps. Nearby topics light up. Collapse the panel using the chevron to see more of the map.
- Explore freely or choose **Задать вопрос** (Ask a question). Pick an example or type your own question. It stays visible on your screen during the preview and disappears when you finish.
- Use “+” or the list to select topics. **Оставить здесь** (Keep here) saves the projection at that position with the topics you selected. Leave them unchecked to save the position alone. Other participants can see saved projections on a shared map. Press Esc to cancel a preview or use Undo after saving.

---

## 6. Rich Node Content, Split-Screen Document Reader & Nested Sub-maps

Non-overlapping outward badges (`🗺️`, `📝`, `📎`, `🔗`, `📌`, `🔒`) appear cleanly past the branch tip whenever content is attached.

### 6.1. Formatted Notes, Links & Transformable Branch Images

**Web resource.** Select a node and choose **Inspector → Style → Node content type → Web resource**. Enter an HTTPS URL and save. Local services may use HTTP on loopback. You can also paste a single URL onto the canvas. Double-click the card or click 🔗 to open the site in the right pane. The pane follows the editor theme. Choose **Open in new tab** if the site blocks embedding or requires a separate sign-in. Loading a map never opens these sites automatically. Double-clicking a text node with a link still edits its text.

In **Inspector → Content**:
- **Rich Notes (`📝`):** Headings, bullet/numbered lists, bold/italic, inline code, and clean formatting reset.
- **Hyperlinks (`🔗`):** Attach `WEB` URLs or `FILE` references.
- **Images:** Set a Central Idea cover image or attach multiple images to any branch. Selecting a branch image on the canvas reveals **4 corner resize handles** (aspect-locked by default, free-aspect with `Shift`) and a **top rotation handle**.

### 6.2. Attached Files (`📎`) & Split-Screen Document Preview
Attach files up to **10 MB** each (`.md`, `.docx`/`.docs`, `.pdf`, `.txt`, `.json`, `.csv`, etc.) to any node or relationship:
1. Click the purple **`📎`** badge on the canvas (or the preview button in the Inspector).
2. The Inspector automatically tucks away and splits the workspace: **interactive mind map on the left, live document reader on the right**.
3. Drag the vertical divider (24%–74% width), switch across multiple attached files via top tabs, or press **`Esc`** to close the reader.

### 6.3. Nested Sub-maps (`🗺️` Drill-Down Portals)
When a branch grows into an entire project of its own:
1. Select the branch and locate **Nested Sub-map** in the Inspector.
2. Click **`Extract Subtree to Sub-map`** (optionally collapsing the extracted children into a clean portal node) or link an existing map from your library.
3. Click the **`🗺️`** badge on the branch to jump instantaneously into the child map, and use the **Breadcrumb bar** at the top-left (`Master Strategy → P2P Module`) to jump back up to any ancestor map.

---

## 7. First-Class Relationships (Cross-Branch Links)

Cross-branch relationships in `mindmapix` are full-featured knowledge carriers, not just decorative lines:
- **Draw & Bend:** Trigger from the lime arrow tile in `•••`, click any target node, and drag the midpoint handle on the arc to adjust curvature.
- **Rich Styling:** Customize color, stroke width, line pattern (*Dashed*, *Dotted*, *Solid*), arrowheads (*→ End*, *↔ Both*, *— Line*), label typography, and reverse direction in 1 click.
- **Attachments on Relationships:** Select any relationship and press `F2` (or start typing) for a multiline label pill, or switch to the **Content** tab to attach dedicated notes `📝`, files `📎` (with Split-Screen preview!), links `🔗`, icons, and images directly to the connection itself.

---

## 8. AQAL Workspace 2.0 Integral Mode & 63 Centaur Playbooks

The **`aqal-methodology`** plugin upgrades mind mapping from free-association dumping into a multi-perspectival thinking cockpit based on Ken Wilber's **AQAL matrix** (*All Quadrants, All Levels, All Lines, All States, All Types*), **Cynefin** sense-making, and **Centaur Thinking (Human + AI)**.

### 8.1. Three Ways to Enter Integral Mode
1. **Solve a real problem (`Разбор задачи / AQAL Canvas` template):** Creates a clean working canvas with the 4-quadrant compass, live balance radar, and 4 starter quadrant anchors pre-configured.
2. **Enable on any existing or imported map:** Click the **`🧭 AQAL`** toggle in the top-right toolbar island. Existing top-level branches automatically bind to their geometric quadrants (by default, AQAL overlays stay off on plain maps and `.imx` imports so classic Buzan mapping stays untouched).
3. **Explore the methodology encyclopedia:** Launch **`AQAL 2.0: Карта мышления`** (Organic or Radial 360°) to browse all 60+ methodologies with cross-quadrant bridges and 64 pre-attached playbooks.

### 8.2. 4-Quadrant Compass & Quadrant-Preserving `SmartLayout`
A subtle world-space compass frames the central node along **`Individual ↔ Collective`** and **`Interior ↔ Exterior`**:
- **Top-Left (`1. UL "I"`)** — intention, intuition, somatic states, personal blind spots & defenses (*Shadow*), polarities.
- **Top-Right (`2. UR "IT"`)** — objective facts, metrics, algorithms, MECE trees, Bayesian probabilities, pre-mortem risks.
- **Bottom-Right (`3. LR "ITS"`)** — system architecture, value streams, bottlenecks (TOC), feedback loops (CLD), Wardley evolution.
- **Bottom-Left (`4. LL "WE"`)** — stakeholders, shared domain language (Event Storming), user empathy (JTBD), cultural worldviews.

> Running **`Clean Up`** in AQAL mode keeps every branch **strictly inside its assigned quadrant**, never spilling a `UL` branch into `LL` or `UR` into `LR` regardless of subtree height asymmetry.

### 8.3. Live Balance Radar & Blind-Spot Detector
The floating **AQAL Radar** in the bottom-left corner continuously measures node distribution, depth, and **`🔥 Hot Spots`** across all 4 quadrants:
- If 90% of your branches cluster in engineering & metrics (`UR + LR`) while culture (`LL`) or personal assumptions (`UL`) sit empty, the radar flags a **Blind Spot**.
- Click any wedge on the rose (or `UL / UR / LL / LR` pill) to view **3 diagnostic questions**, add a branch directly into that quadrant, or launch recommended playbooks.

### 8.4. `Cynefin × AQAL` Router on the Central Node
Select the Central Idea to classify your operating context (**`Clear` · `Complicated` · `Complex` · `Chaotic` · `Paradox/Aporetic`**) — immediately surfacing the primary failure risk, action protocol, and 1-click recommended practices.

### 8.5. Applying Any of the 63 Playbooks & Contextual Centaur Prompts
Select any branch and click **`⚡ Practice / Centaur…`** in the Inspector (or the bottom strip of the `•••` popup):
1. Filter the **63 playbooks** by quadrant or search (*Event Storming*, *Pre-mortem*, *TRIZ*, *Wardley Mapping*, *Polarity Thinking*, *3-2-1 Shadow*, *Bayesian Updating*, *Minto MECE*, etc.).
2. **`📖 Read Playbook Side-by-Side`** — attaches the full `.md` methodology guide to the branch and opens it immediately in the Split-Screen reader.
3. **`🌿 Expand Steps on Branch`** — scaffolds the methodology's step-by-step sub-branches around the node in **one atomic Undo step** (for example, *Event Storming* expands `Actor → Command → Domain Event → Policy → 🔥 Hot Spot`).
4. **`📋 Copy Contextual Centaur Prompt`** — automatically assembles your map title, active Cynefin domain, full root-to-branch breadcrumb path, quadrant balance & blind spots, node notes, existing child branches, and connected tensions into the methodology's AI prompt template — ready to paste into any LLM assistant.

### 8.6. Semantic Loops, Dialectical Synthesis Nodes, `Hot Spots` & `Fast Capture`
- **1-Click Semantic Relationship Presets:** Tag any connection as `➕ Reinforcing Loop (R)`, `➖ Balancing Loop (B)`, `⚡ Polarity ↔`, `🌉 Cross-Quadrant Bridge`, or `🔥 Hot Spot`.
- **`✨ Spawn Synthesis Node (Dialectics / TRIZ)`:** On any Polarity relationship, click **Spawn Synthesis Node** to generate a hexagonal synthesis box midway between Pole A and Pole B with incoming *Thesis → Synthesis* and *Antithesis → Synthesis* links and attached Dialectics + Polarity playbooks.
- **`🔥 Hot Spots` & Quadrant Filters:** Filter your entire tree and connections by `🔥 Hot Spots` or `UL / UR / LR / LL` chips inside the **Outline Drawer (`Cmd/Ctrl + K`)**.
- **Quadrant Routing in `Fast Capture`:** Use **`Alt + 1..4`** (or the `UL / UR / LR / LL` dock pills) while firing bubbles so ideas land directly in their target quadrant.

---

## 9. Outline & Live Search + Presentation Fly-Over Mode

- **Outline & Live Search (`Cmd/Ctrl + K`):** Left-hand tree view of all roots and relationships with instant search across node titles, rich notes, attached file names, and relationship labels. Clicking any result smoothly flies the camera to that node or connection (auto-expanding collapsed ancestors).
- **Presentation Fly-Over (`F5`):** Smoothly glides the camera from branch to branch:
  - Step manually with **`→` / `Space`** and **`←`**, or toggle **`Auto`** (3.4 s interval);
  - Press **`Esc`** anytime to restore your exact previous camera viewport.

---

## 10. Real-Time Multiplayer (`Live P2P` · End-to-End Encrypted)

**Invite someone over the internet from a local editor.** Keep the map open on `localhost` or `127.0.0.1` (CLI, Docker or development server). The guest loads the editor from GitHub Pages and receives the map from an online peer over WebRTC. You do not need to upload the map or expose a local port.

1. Open the map → **Live P2P** → **Где откроется приглашение**. Choose a mode and click **Начать совместную сессию** (Start session).
   - **Через интернет · MindMapix** (Internet, default) uses public Nostr relays for discovery. Both browsers need relay access. The link looks like `https://vedariy.github.io/mindmapix/map/<id>#room=<room>&key=<secret>&via=nostr`.
   - **На этом сервере · LAN / VPN** (This server) uses the current server and `via=ws`. Open the editor at an HTTPS address reachable by both devices. Each device's `localhost` points to itself. An existing custom WebSocket setting selects this mode until you choose otherwise.
2. Use **Скопировать ссылку** (Copy link) next to the secret invitation field. Send the entire link including the fragment after `#`. Your address bar keeps the local URL. Keep the tab open until the guest joins.
   - The site sees the path and map ID. The HTTP request excludes the fragment containing the key. **Anyone with the link can edit and save the shared map**, including notes and attachments. The **Только я** private vault stays out of the session.
   - **Новый ключ** (New key) starts a new room in the same mode. **Завершить** (End) disconnects your browser. Peers keep their copies.
3. **Multiplayer Superpowers:**
   - Live peer cursors, active view-mode badges, and soft edit-locking on the node a teammate is currently typing into.
   - **Presenter Follow Mode:** Click a teammate's avatar pill in the top bar to lock your camera onto their viewport in real time (panning manually detaches smoothly).
   - **Per-User Isolated `Undo / Redo`:** Pressing `Cmd/Ctrl + Z` reverts **only your own edits**, leaving teammates' work intact.
   - **32 KB Chunked Binary Streaming:** Newly attached images and `.md`/`.docx`/`.pdf` files (up to 10 MB) stream automatically peer-to-peer over `RTCDataChannel`.
4. **Self-hosting.** LAN / VPN mode uses `/ws-signaling` without switching to Nostr. `node bin/mindmapix.mjs --lan` enables network access. Set up HTTPS and WSS for other devices on your LAN. To use a separate WebSocket relay, configure the same URL in both browsers before joining. The invite omits that URL and TURN credentials.

---

## 11. Import, Export & Backup Format Matrix

Choose **My maps → Backups** next to **Library**. The same panel opens from the library, Home settings and the editor’s **Projection** menu.

Choose one workspace or **All workspaces**. Check the list of maps and the counts of attachments and notes. Linked submaps may come from other workspaces. Hover over a title to locate its star. Choose **Download backup (.zip)** and verify the download. The date refers to archive creation in this browser. The counter tracks changes to maps.

**ZIP backups include the text of notes in Trash.** To share one map, review it and save an `.omx` file. Entries in “Только я” have their own private archive.

Choose **Restore from file** or drop the ZIP into the window. Review the preview and confirm to add the contents. Matching IDs keep the local map by default. You can explicitly replace each match or create a copy. Reopening an .omx file offers the same choices. To replace the active map, return to the library. New archives include star positions and manual links between included maps. Version history stays in the original browser.

| Format | Import | Export | Fidelity & Included Data |
| :--- | :---: | :---: | :--- |
| **`.omx` (`mindmapix` archive)** | ✅ | ✅ (`Cmd/Ctrl+S`) | **100% lossless:** geometry, curves, themes, MultiMaps, notes, sticky clusters, images, all `📎` binary files, relationships, AQAL plugin metadata |
| **`.mindmapix.zip` (library backup)** | ✅ | ✅ | Complete backup of workspaces, mind maps, nested sub-maps, Horizon source links, `Impulses` buffer, and binary assets in one archive |
| **`.imx` (iMindMap v7 / v10 / v11)** | ✅ | — | Trees, `MultiMaps`, `branchBox`, custom Bezier handles, colors, HTML notes, links, task metadata, relationships, embedded images |
| **`.mmap` (MindManager)** | ✅ | — | Central & subtopics, `FloatingTopics`, colors, bold text, notes, hyperlinks, task completion/priority, `Relationships` |
| **`.mytx` (ThinkIt / MyThoughts)** | ✅ | — | Nodes, Bezier curves, Cocoa-HTML titles, `#RRGGBBAA` colors, auto-detected URLs, embedded images |
| **`.svg` (Standalone Vector)** | — | ✅ | Crisp vector output with embedded base64 images for print, docs, and web publishing |
| **`.png` / `.pdf` (HiDPI 2× & Print)** | — | ✅ | High-resolution 2× PNG snapshot, `.pdf` document export, and vector PDF print |
| **`.md` (GitHub-Flavored Markdown)** | — | ✅ | Clean heading/list hierarchy, task checkboxes, blockquoted notes, sticky clusters, file lists, relationships section + AQAL Cynefin / Hot Spots header |
| **`.opml` (Outline Processor ML)** | — | ✅ | Universal outline interchange with Workflowy, Dynalist, OmniOutliner, and mind map tools |

---

## 12. App Settings, Dark Theme & Modular Plugins

Press **`Cmd/Ctrl + ,`** (or click the gear icon in the top-right toolbar):

- **Appearance & *Obsidian Velvet* Dark Theme:** Switch between `Light`, `Dark`, and `System` (also toggleable via the Sun/Moon toolbar icon). Light maps automatically adapt canvas and text contrast in dark mode without mutating saved document colors.
- **UI & Canvas Control Scaling:** One-click presets (`Compact`, `Large`, `Extra Large`) plus independent sliders for toolbar/panel icons (90%–140%) and on-canvas gizmos/badges/handles (85%–180%).
- **Canvas & Grid:** Choose `Dots`, `Lines`, or `No Grid`, with separate light/dark opacity, grid step, and dot radius sliders.
- **New Map Defaults & Navigation:** Default theme, default branch curve steepness, initial view mode, default font family, auto-save debounce delay, zoom sensitivity, and automatic `C2 → P3` tangent subtree flipping.
- **Modular Plugins (`Plugin Registry`):** Enable or disable any built-in `Apache-2.0` plugin (`p2p-collab`, `branch-rotation`, `sticky-clusters`, `media-content`, `map-importers`, `file-viewers`, `aqal-methodology`, `markdown-export`) at runtime — the MIT core adapts immediately without reloading (for example, disabling `branch-rotation` hides the `↺` orb while keeping already-rotated canopies rendered and exportable).

- **Intelligence and privacy.** In the current source build, “Только ветвь” limits dialogue context to the selected nodes, their ancestors and descendants, up to 40 nodes. Selecting a root includes its subtree. Only the current turn is sent. History stays visible locally. Notes and document excerpts have separate switches. Version 0.7.0 may include neighbouring branches.

---

## 13. Complete Keyboard Shortcuts Reference

| Shortcut | Action |
| :--- | :--- |
| `Tab` or `Insert` | Add child organic branch (while editing a sticky leaflet: spawn next leaflet in cluster) |
| `Cmd/Ctrl + Shift + Enter` | Add child box branch (`Box`) |
| `Enter` / `Shift + Enter` | Add sibling branch below / above |
| `F2` *(or start typing)* | Inline edit selected node or relationship label |
| `Arrow Keys ↑ ↓ ← →` | Spatial navigation across visible branches |
| `Cmd/Ctrl + Click` / `Shift + Click` | Multi-select toggle / contiguous sibling range select |
| `Alt + ]` / `Alt + [` *(with 2+ sibling branches selected)* | Rotate selected sibling branches one step clockwise `↻` / counter-clockwise `↺` |
| `Alt + Shift + ]` / `Alt + Shift + [` *(2+ siblings)* | Sort selected sibling branches (`A→Z` / `1→9`) clockwise `↻` / counter-clockwise `↺` |
| `Alt + Drag` *(on branch/box)* | Detach & relink branch to a new parent, or drop an extreme leaf node in empty space to convert it into a sticky leaflet |
| `Alt + Double-Click` *(empty canvas)* | Spawn a freeform Sticky Leaflet note at the clicked spot |
| `Shift + Drag` *(on leaflet/cluster)* | Clone a sticky leaflet or entire organic cluster |
| `Cmd/Ctrl + B` / `Cmd/Ctrl + I` | Toggle Bold / Italic (nodes & relationship labels) |
| `Cmd/Ctrl + ]` / `Cmd/Ctrl + [` | Increase / decrease font size |
| `Cmd/Ctrl + /` (`Shift + Cmd/Ctrl + /`) | Fold / unfold selected node (with `Shift` — recursively all nested branches) |
| `Alt + -` / `Alt + =` | Explicitly fold / unfold selected nodes |
| `Alt + 1..4` / `Alt + 0` *(on map canvas)* | Fold tree to Level `1..4` / Expand entire mind map |
| `Alt + Click` *(on `−` / `+N` or chevron)* | Recursively fold / unfold all nested branches inside subtree |
| `Alt + P` | Pin / unpin branch position from `Clean Up` |
| `Alt + L` | Lock / unlock node against edits |
| `Alt + 1` / `2` / `3` / `4` *(Fast Capture + AQAL)* | Target bubble stream into `UL` / `UR` / `LR` / `LL` quadrant |
| `Delete` or `Backspace` | Delete selected nodes, sticky leaflets, and/or relationships |
| `3-Finger Drag` / Empty-Space Drag / `MMB` / `Space + LMB` | Pan canvas (`2-Finger` or `Mouse Wheel` to zoom) |
| `Shift + Drag` *(or `Marquee` tool `V` in dock)* | Marquee box selection across branches, boxes, relationships, and sticky notes |
| `Cmd/Ctrl + V` | Smart context paste: into `Box` child branch (if tree node selected), adjacent cluster slot (if sticky note selected), or under cursor on visible canvas |
| `Drag / Click ↺ Orb` *(on expanded parent branch)* | Smooth 2D canopy rotation with compass HUD (`Shift` `15°`, `Alt/⌘` freehand) / Click `+45°` (`Shift+Click` `−45°`, `Alt+Click` or double-click reset) |
| `F` or `Cmd/Ctrl + 0` | Fit entire map to viewport |
| `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` (`Cmd+Y`) | Undo / Redo (150+ steps; isolated per user in `Live P2P`) |
| `Alt + H` | Toggle History drawer (session action timeline + persistent version snapshots) |
| `Alt + Shift + S` (`⌥⇧S`) | Quick-capture an idea, hypothesis, or question into `Impulses` without leaving the open map (on Home: focus the quick-start prompt) |
| `/` *(on Home screen)* | Instant focus on search across maps, Horizon goals, and Impulses |
| `Cmd/Ctrl + K` | Toggle Outline & live search drawer |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | Save `.omx` archive (or overwrite linked local file) / Open map archive |
| `Cmd/Ctrl + ,` | Open App Settings |
| `F5` | Start Presentation fly-over mode |
| `Esc` | Cancel active drag, close Split-Screen reader, exit Presentation, or clear multi-select |

---

## 14. Practical Recipes & Troubleshooting (FAQ)

- **How do I move my maps to another browser or computer?**
  Press `Cmd/Ctrl + S` to export `.omx` archives and drag-and-drop them onto the `mindmapix` Dashboard on your other device — every curve, image, note, relationship, and attached `.md`/`.docx`/`.pdf` file restores losslessly.
- **Why doesn't a specific branch move when I click `Clean Up`?**
  Check if the branch is **`📌 Pinned`** (`Alt + P`) or **`🔒 Locked`** (`Alt + L`). Unpinning returns it to automatic layout control.
- **A colleague on a corporate VPN cannot join my `Live P2P` link. What should we check?**
  1. Copy the **entire URL including the fragment after `#`**. After a timeout, click **Повторить подключение** (Retry). In Internet mode the guest tab reloads the same invitation.
  2. Check that the host kept the session open. If Nostr is blocked, open an HTTPS server both peers can reach and create a new invitation in **На этом сервере · LAN / VPN** mode.
  3. Behind strict symmetric NAT firewalls, add your corporate `TURN` server credentials in the `Live P2P` network settings section.
