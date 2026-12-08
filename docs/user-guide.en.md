# `mindmapix` Full-Featured User Guide & Get Started

> 🇷🇺 **[Читать на русском (`docs/user-guide.md`)](./user-guide.md)** · 🇬🇧 **English**

Welcome to **`mindmapix`** — a private, **Local-First** organic mind map editor with native client-side import for iMindMap (`.imx` v7–v11), MindManager (`.mmap`), and ThinkIt / MyThoughts (`.mytx`), four synchronized thinking views, nested sub-maps, Split-Screen document preview, the **AQAL Workspace 2.0** integral thinking engine, and zero-backend **Live P2P Collaboration (WebRTC + Yjs + AES-256-GCM E2EE)**.

---

## Table of Contents

1. [Local-First Philosophy & Storage Architecture](#1-local-first-philosophy--storage-architecture)
2. [Get Started: Launch & Your First Mind Map in 5 Minutes](#2-get-started-launch--your-first-mind-map-in-5-minutes)
3. [Dashboard, Workspaces & Library Management](#3-dashboard-workspaces--library-management)
4. [4 Synchronized Thinking Modes (Views)](#4-4-synchronized-thinking-modes-views)
5. [Working with Nodes, the 4-Orb Target Gizmo & the `•••` Menu](#5-working-with-nodes-the-4-orb-target-gizmo--the--menu)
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
- **Instant Auto-Save:** Every edit on the canvas is automatically persisted to `IndexedDB` within ~400 ms (indicated by the green `✓` badge next to the map title in the top toolbar).
- **Portable `.omx` Project Archives:** Press `Cmd/Ctrl + S` anytime to package the entire map — including all high-resolution images and binary file attachments — into a single self-contained `.omx` archive for Git versioning, offline backups, or sharing.

---

## 2. Get Started: Launch & Your First Mind Map in 5 Minutes

### 2.1. Four Ways to Run `mindmapix`

| Scenario | Command / Action | Best For |
| :--- | :--- | :--- |
| **1. Instant Web App** | Open **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)** | Zero-install use on any desktop or tablet browser |
| **2. One-Command CLI (`npx`)** | `npx mindmapix` *(flags: `--port 4173`, `--lan`, `--no-open`)* | Offline desktop workflow + built-in LAN WebRTC signaling relay |
| **3. From Source (`pnpm`)** | `pnpm install && pnpm dev` → `http://127.0.0.1:5173` | Customizing the app or authoring new plugins |
| **4. Self-Hosted Docker** | `docker build -t mindmapix . && docker run --rm -p 8080:8080 mindmapix` | Hosting inside a private company network on port `8080` |

### 2.2. Build Your First Mind Map in 60 Seconds

```mermaid
flowchart LR
  S1["1. Create a Map\n(New / Fast Capture / AQAL)"] --> S2["2. Grow Branches\n(Tab = child, Enter = sibling)"]
  S2 --> S3["3. Shape Meaning\n(Colors, Boxes, Relationships)"]
  S3 --> S4["4. Attach Knowledge\n(Notes, .md/.pdf in Split-Screen)"]
  S4 --> S5["5. Backup or Collaborate\n(Cmd+S to .omx / Live P2P)"]
```

1. **Pick a starting point on the Dashboard:**
   - Click **`+ New Map`** for a clean classic canvas,
   - **`Fast Capture`** for rapid-fire bubble brainstorming, or
   - **`AQAL Canvas`** to analyze a complex problem across all 4 integral quadrants.
2. **Name your Central Idea:** Double-click the central node (or press `F2`), type your topic, and press `Enter`.
3. **Grow your tree at the speed of thought (keyboard-only flow):**
   - Press **`Tab`** — spawns an organic child branch and immediately opens inline editing.
   - Press **`Enter`** to commit text; press **`Enter`** again to add a sibling branch at the same level (`Shift + Enter` inserts above).
   - Press **`Cmd/Ctrl + Shift + Enter`** — creates an emphasized **Box Branch** for key takeaways, quotes, deliverables, or decisions.
4. **Auto-balance the layout in 1 click:** Click the magic wand icon (**`Clean Up / SmartLayout`**) in the top center bar to fan out all branches symmetrically with zero overlaps.
5. **Attach rich context & read side-by-side:** Select any branch, open **Inspector → Content**, write formatted notes, or attach a `.md`, `.docx`, `.pdf`, or `.txt` file. Click the purple **`📎`** badge right on the branch to open the document in **Split-Screen Preview** next to your map!
6. **Save a portable archive:** Press **`Cmd/Ctrl + S`** (**File → Save Project `.omx`**) to download a complete offline backup.

---

## 3. Dashboard, Workspaces & Library Management

- **Color-Coded Workspaces:** Use the workspace bar at the top of the Dashboard to separate personal notes, engineering architectures, client engagements, and research into distinct spaces with custom icons and accent colors.
  - Create a new workspace via **`+ Workspace`**.
  - Move any map between workspaces using the workspace selector on its card.
  - Deleting a workspace **never deletes your maps** — they safely return to the default workspace.
- **Drag & Drop Universal Rescue:** Drop `.imx`, `.mmap`, `.mytx`, `.omx`, or `.json` files anywhere on the Dashboard (or directly onto an open editor window) to unpack and open them locally in milliseconds.
- **1-Click Templates & Reference Samples:** Launch methodology templates from active plugins or test-drive bundled `.imx` reference maps in a single click.

---

## 4. 4 Synchronized Thinking Modes (Views)

Use the view switcher pills in the top center toolbar (**`Organic` · `Speed` · `Radial` · `Bubbles`**) to view and edit the **exact same underlying graph** through four cognitive lenses:

### 4.1. Organic View (`Organic Mind Map`)
Classic Tony Buzan / iMindMap radiant aesthetics:
- Smoothly tapered cubic Bezier branches with labels flowing cleanly along the upper contour (automatically reversed in the left hemisphere so text never renders upside down).
- **Custom Bezier Sculpting:** Toggle **`Control Points`** (spline icon in the toolbar or blue tile in the `•••` popup) to drag handles `C1` and `C2`. Bending the terminal tangent `C2 → P3` across the vertical axis automatically mirrors the child subtree to match the exit direction.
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

### 4.5. Customizable Fast Toolbar & Zen Main-Toolbar Auto-Hide
Maximize canvas space while keeping your favorite commands one click away:
- **Fast Toolbar:** A floating quick-action dock (bottom-center by default). Click the sliders button on the dock to pin or unpin actions (branches, boxes, `Clean Up`, `1.2.3.` numbering, view modes, Outline, `AQAL` compass, etc.), reorder buttons with `←` / `→`, toggle text labels, or move the dock to **Bottom / Left / Top**.
- **Zen Auto-Hide via Right Brand Logo:** Click the `mindmapix` logo button at the far right of the top toolbar to unpin and hide the main toolbar into a compact corner badge. Hovering over the top-right logo smoothly reveals the full toolbar whenever needed, and clicking the logo again pins it back permanently.

---

## 5. Working with Nodes, the 4-Orb Target Gizmo & the `•••` Menu

Hovering or selecting any node in `Organic` or `Speed` view reveals the **4-Orb Branch Target Gizmo** at its outward tip:

1. **Blue Move Orb (Arrows):** Drag to reposition the branch and its entire subtree freely (crossing the central root automatically mirrors the subtree).
2. **Orange `+` Orb (Organic):** Click or drag outward to grow a new organic child branch.
3. **Purple Square Orb (Box):** Click or drag outward to create a child Box node.
4. **Green `•••` Orb (Context Popup):** Opens the **3×3 Quick Tool Grid**:
   - **(1,1) Yellow:** Convert an organic branch into a `Box` node (or vice versa).
   - **(1,2) Lime:** Draw a cross-branch **Relationship** arrow to another node.
   - **(1,3) Blue:** Show / hide cubic Bezier control handles.
   - **(2,1) Red:** Delete the node and its subtree (`Delete` / `Backspace`).
   - **(2,2) Emerald:** Insert an intermediate parent branch *before* this node (on a central node: run `Clean Up`).
   - **(2,3) Cyan:** Wrap or unwrap the entire subtree in a wavy **Cloud Boundary**.
   - **(3,1) Indigo:** Inline edit node text (`F2`).
   - **(3,2) Terracotta (Brush):** Swatch palette, central/box shape picker, Bold/Italic, Collapse, `📌 Pin`, and `🔒 Lock`.
   - **(3,3) Pink (Attachments):** Quick emoji icons (`⭐`, `💡`, `🔥`, `✅`, `⚠️`, etc.) and jump to Notes / Files.

### Central & Box Semantic Shapes
- **6 Central Idea Shapes:** Ellipse, Rounded Card, Rectangle, Cloud, Hexagon, Diamond.
- **9 Semantic Box Shapes:** Rounded, Rectangle, Pill, Diamond (decision/fork), Hexagon (synthesis/module), Parallelogram (input/output), Note Sheet, Cloud, and Callout — plus 1-click semantic role presets in the Inspector.

### Multi-Select, Batch Styling & List Numbering (`1. 2. 3.`)
- Hold **`Cmd/Ctrl + Click`** to toggle individual nodes/relationships, or **`Shift + Click`** to select a contiguous range of siblings.
- Apply batch color, typography, box shape, locking (`Alt + L`), or click **`Number 1. 2. 3.`** in the Inspector to number selected branches strictly in top-to-bottom visual order (idempotent on re-run, reversible in 1 click or via a single `Cmd/Ctrl + Z`).

### Pinning (`Pin`) vs. Locking (`Lock`)
- **`📌 Pin (Alt + P)`** — protects a branch's manual coordinates when running `Clean Up / SmartLayout`.
- **`🔒 Lock (Alt + L)`** — makes a node read-only so structural anchors cannot be accidentally moved, edited, or deleted during live workshops.

---

## 6. Rich Node Content, Split-Screen Document Reader & Nested Sub-maps

Non-overlapping outward badges (`🗺️`, `📝`, `📎`, `🔗`, `📌`, `🔒`) appear cleanly past the branch tip whenever content is attached.

### 6.1. Formatted Notes, Links & Transformable Branch Images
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

Collaborate live across browsers over **WebRTC + Yjs CRDT** with zero database servers and **AES-256-GCM** end-to-end encryption:

1. **Start a Room:** Click **`Live P2P`** in the top-right toolbar, pick your display name and cursor color, and click **`Start Collaborative Session`**.
2. **Invite Peers:** Share the generated URL (`/map/<id>#room=<id>&key=<secret>`).
   - The `AES-256-GCM` key lives strictly in the URL `#hash` fragment (never sent in HTTP requests), and room topics are `SHA-256` hashed.
3. **Multiplayer Superpowers:**
   - Live peer cursors, active view-mode badges, and soft edit-locking on the node a teammate is currently typing into.
   - **Presenter Follow Mode:** Click a teammate's avatar pill in the top bar to lock your camera onto their viewport in real time (panning manually detaches smoothly).
   - **Per-User Isolated `Undo / Redo`:** Pressing `Cmd/Ctrl + Z` reverts **only your own edits**, leaving teammates' work intact.
   - **32 KB Chunked Binary Streaming:** Newly attached images and `.md`/`.docx`/`.pdf` files (up to 10 MB) stream automatically peer-to-peer over `RTCDataChannel`.
4. **LAN & Air-Gapped Networks:** Run `npx mindmapix --lan` (or `PORT=8787 node scripts/signaling-server.mjs`) and optionally configure custom WebSocket signaling / corporate `TURN` credentials right inside the `Live P2P` network settings accordion.

---

## 11. Import, Export & Backup Format Matrix

| Format | Import | Export | Fidelity & Included Data |
| :--- | :---: | :---: | :--- |
| **`.omx` (`mindmapix` archive)** | ✅ | ✅ (`Cmd/Ctrl+S`) | **100% lossless:** geometry, curves, themes, MultiMaps, notes, images, all `📎` binary files, relationships, AQAL plugin metadata |
| **`.imx` (iMindMap v7 / v10 / v11)** | ✅ | — | Trees, `MultiMaps`, `branchBox`, custom Bezier handles, colors, HTML notes, links, task metadata, relationships, embedded images |
| **`.mmap` (MindManager)** | ✅ | — | Central & subtopics, `FloatingTopics`, colors, bold text, notes, hyperlinks, task completion/priority, `Relationships` |
| **`.mytx` (ThinkIt / MyThoughts)** | ✅ | — | Nodes, Bezier curves, Cocoa-HTML titles, `#RRGGBBAA` colors, auto-detected URLs, embedded images |
| **`.svg` (Standalone Vector)** | — | ✅ | Crisp vector output with embedded base64 images for print, docs, and web publishing |
| **`.png` (HiDPI 2× Raster)** | — | ✅ | High-resolution 2× transparent/themed PNG snapshot for slides and messaging |
| **`.md` (GitHub-Flavored Markdown)** | — | ✅ | Clean heading/list hierarchy, task checkboxes, blockquoted notes, file lists, relationships section + AQAL Cynefin / Hot Spots header |
| **`.opml` (Outline Processor ML)** | — | ✅ | Universal outline interchange with Workflowy, Dynalist, OmniOutliner, and mind map tools |

---

## 12. App Settings, Dark Theme & Modular Plugins

Press **`Cmd/Ctrl + ,`** (or click the gear icon in the top-right toolbar):

- **Appearance & *Obsidian Velvet* Dark Theme:** Switch between `Light`, `Dark`, and `System` (also toggleable via the Sun/Moon toolbar icon). Light maps automatically adapt canvas and text contrast in dark mode without mutating saved document colors.
- **UI & Canvas Control Scaling:** One-click presets (`Compact`, `Large`, `Extra Large`) plus independent sliders for toolbar/panel icons (90%–140%) and on-canvas gizmos/badges/handles (85%–180%).
- **Canvas & Grid:** Choose `Dots`, `Lines`, or `No Grid`, with separate light/dark opacity, grid step, and dot radius sliders.
- **New Map Defaults & Navigation:** Default theme, initial view mode, default font family, auto-save debounce delay, zoom sensitivity, and automatic `C2 → P3` tangent subtree flipping.
- **Modular Plugins (`Plugin Registry`):** Enable or disable any built-in `Apache-2.0` plugin (`p2p-collab`, `map-importers`, `file-viewers`, `aqal-methodology`, `markdown-export`) at runtime — the MIT core adapts immediately without reloading.

---

## 13. Complete Keyboard Shortcuts Reference

| Shortcut | Action |
| :--- | :--- |
| `Tab` or `Insert` | Add child organic branch |
| `Cmd/Ctrl + Shift + Enter` | Add child box branch (`Box`) |
| `Enter` / `Shift + Enter` | Add sibling branch below / above |
| `F2` *(or start typing)* | Inline edit selected node or relationship label |
| `Arrow Keys ↑ ↓ ← →` | Spatial navigation across visible branches |
| `Cmd/Ctrl + Click` / `Shift + Click` | Multi-select toggle / contiguous sibling range select |
| `Cmd/Ctrl + B` / `Cmd/Ctrl + I` | Toggle Bold / Italic (nodes & relationship labels) |
| `Cmd/Ctrl + ]` / `Cmd/Ctrl + [` | Increase / decrease font size |
| `Cmd/Ctrl + /` | Collapse / expand selected subtree |
| `Alt + P` | Pin / unpin branch position from `Clean Up` |
| `Alt + L` | Lock / unlock node against edits |
| `Alt + 1` / `2` / `3` / `4` *(Fast Capture + AQAL)* | Target bubble stream into `UL` / `UR` / `LR` / `LL` quadrant |
| `Delete` or `Backspace` | Delete selected nodes and/or relationships |
| `Space + Drag` / Mouse Wheel | Pan canvas (`Cmd/Ctrl + Wheel` to zoom) |
| `F` or `Cmd/Ctrl + 0` | Fit entire map to viewport |
| `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` (`Cmd+Y`) | Undo / Redo (150+ steps; isolated per user in `Live P2P`) |
| `Cmd/Ctrl + K` | Toggle Outline & live search drawer |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | Save `.omx` archive / Open map archive |
| `Cmd/Ctrl + ,` | Open App Settings |
| `F5` | Start Presentation fly-over mode |
| `Esc` | Close Split-Screen reader, exit Presentation, or clear multi-select |

---

## 14. Practical Recipes & Troubleshooting (FAQ)

- **How do I move my maps to another browser or computer?**
  Press `Cmd/Ctrl + S` to export `.omx` archives and drag-and-drop them onto the `mindmapix` Dashboard on your other device — every curve, image, note, relationship, and attached `.md`/`.docx`/`.pdf` file restores losslessly.
- **Why doesn't a specific branch move when I click `Clean Up`?**
  Check if the branch is **`📌 Pinned`** (`Alt + P`) or **`🔒 Locked`** (`Alt + L`). Unpinning returns it to automatic layout control.
- **A colleague on a corporate VPN cannot join my `Live P2P` link. What should we check?**
  1. Ensure the **entire URL including the `#room=...&key=...` hash** was copied (some messengers strip URL fragments if pasted unformatted).
  2. On isolated LANs without internet access to public relays, launch with `npx mindmapix --lan` (or enter your self-hosted `ws://<host>:8787` signaling URL in the `Live P2P` network settings).
  3. Behind strict symmetric NAT firewalls, add your corporate `TURN` server credentials in the `Live P2P` network settings section.
