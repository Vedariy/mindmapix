---
name: mindmapix-branch-geometry
description: >-
  Mathematical invariants, 2D tangent-basis Bezier curves, curved SVG textPath layout,
  perpendicular canopy-arrival bending, adaptive junction gizmos, and 2D Skyline SmartLayout
  untangling for MindMapix organic/box/speed branches. Use whenever editing or debugging
  branch curves, control points, text labels on branches, 2D canopy rotation (growthAngle),
  box/central anchor ports, tree folding indicators, node overlap resolution, or Clean Up /
  MagicWand auto-layout in src/core/geometry, src/core/layout, src/core/gizmo, MindMapCanvas,
  svgExporter, or branch-rotation.
---

# MindMapix Branch Geometry & 2D Layout Skill (`mindmapix-branch-geometry`)

Use this skill whenever modifying branch curves, curved `<textPath>` labels, anchor ports, 2D canopy rotation (`growthAngle`), overlap separation, or `MagicWand` (`Clean Up / SmartLayout`) in `mindmapix`.

For full mathematical derivations and coordinate equations, read [geometry-math-and-untangling.md](./references/geometry-math-and-untangling.md).

---

## 1. Source Map & Architectural Boundary

| Responsibility | File | License Layer |
| :--- | :--- | :--- |
| Anchor ports, cubic Beziers, 2D tangent basis, canopy arrival bend, exit direction | `src/core/geometry/bezier.ts` | `MIT` Core |
| Tapered Buzan polygon outlines (`startWidth -> endWidth` along normal) | `src/core/geometry/taperedPolygon.ts` | `MIT` Core |
| Curved `<textPath>` shelf & runway, auto-elongation, Speed pills, map bounds | `src/core/geometry/textLayout.ts` | `MIT` Core |
| 2D Skyline `SmartLayout`, topological canopy untangling, incremental overlap push | `src/core/layout/smartLayout.ts` | `MIT` Core |
| Adaptive gizmo basis, slot solver, attention budget (`max 2` plugin orbs + `•••`) | `src/core/gizmo/layoutSolver.ts` | `MIT` Core |
| Store mutations (`rotateSubtreeCanopy`, `moveNodesBy`, `cleanUpLayout`) | `src/core/store/editorStore.ts` | `MIT` Core |
| Interactive SVG rendering, `Alt` junction `gizmo <-> fold` mode, viewport visibility | `src/components/canvas/MindMapCanvas.tsx` | `MIT` UI |
| Standalone vector export (must mirror canvas curve, text guide, and `+N` math) | `src/io/exporters/svgExporter.ts` | `MIT` IO |
| `↺` Canopy Rotation orb, live Protractor Compass HUD, snap presets | `src/plugins/branch-rotation/index.tsx` | `Apache-2.0` Plugin |

> **Clean Architecture Rule:** `MIT` layers (`src/core`, `src/io`, `src/components`, `src/routes`) must **never** import from `src/plugins/*`. Core owns angle-invariant geometry (`growthAngle`); the plugin only provides the interactive rotation UI/UX.

---

## 2. Seven Non-Negotiable Geometric Invariants

### Invariant 1 — Baseline vs. Bent Curve Separation (`ignoreNodeGrowthAngle`)
- When a node has a rotated canopy (`node.childrenIds.length > 0 && hasExplicitGrowthAngle(node.geometry.growthAngle)`), `computeBranchCurve` bends its **incoming** stem via `applyTargetCanopyArrivalBend` so $\mathbf{C}_2 = \mathbf{P}_3 - L_2\,\hat{\mathbf{u}}_{\text{node}}$ enters $\mathbf{P}_3$ strictly collinear with $\hat{\mathbf{u}}_{\text{node}}$ (perpendicular to the canopy fan) without slicing across child branches.
- **`getNodeExitDirection` MUST call `computeBaseBranchCurve(..., ignoreNodeGrowthAngle = true)`**. If it evaluates the arrival-bent curve, rotating a right-side canopy past `±90°` (e.g. `-140°`) creates a leftward hook `p3.x - c2.x < -28px` that flips `direction` from `+1` to `-1` mid-drag and corrupts `getNaturalNodeGrowthAngle` (breaking `Alt+Click` / `Reset`).

### Invariant 2 — Nested Canopy S-Curve Invariance & Opposite Box Ports
- Inside an already rotated canopy, children inherit `child.growthAngle === parent.growthAngle`. In `applyTargetCanopyArrivalBend`, angular deviation $\delta = |\text{normalizeAngleRad}(\theta_{\text{node}} - \theta_{\text{baseArrival}})|$ is `0`, so internal canopy S-curves remain unbent (`δ < 0.015` early-exit).
- On `box` nodes with a rotated canopy, outgoing children attach to `resolveRotatedBoxAnchorByDir(node, cos θ, sin θ)` while the incoming parent branch attaches to the **opposite** face `resolveRotatedBoxAnchorByDir(node, -cos θ, -sin θ)`.
- Always clear stale `node.geometry.controlPoints = undefined` inside `rotateSubtreeCanopy` so manual pre-rotation handles do not block automatic perpendicular arrival bending.

### Invariant 3 — Never Clear `growthAngle = undefined` Inside a Rotated Parent (`quantizeGrowthAngleRad`)
- `growthAngle === undefined` means *"inherit parent flow (horizontal `0` or `π` when parent is horizontal)"*.
- In `rotateSubtreeCanopy` and `SmartLayout`, **only** normalize `0° / 180°` back to `undefined` when `!isNonHorizontalGrowthAngle(parentEffectiveAngle)`. Inside a rotated parent (`-90°`, `-135°`, etc.), `180°` is an explicit turn and must remain numeric via `quantizeGrowthAngleRad` (`3.14159 <= Math.PI`, preventing `3.1416 > Math.PI` from wrapping to `-π`), otherwise `SmartLayout` will overwrite `undefined` with the parent's diagonal/vertical flow.

### Invariant 4 — Safe Drag Mirroring & True Hemisphere Crossing Checks
- **During Drag (`editorStore.moveNodesBy`)**: Disable horizontal `autoFlipSubtreeOnDrag` (`target.x < parent.x`) whenever `parent` has a non-horizontal `growthAngle` (crossing `parent.x` in a vertical canopy is lateral motion, not a hemisphere flip). When flipping across a horizontal/central parent on a node with `hasExplicitGrowthAngle`, mirror descendants too (`mirrorSubtreeAcrossX(draft, rootId, target.x, false)`).
- **During `SmartLayout` (`depth === 1`)**: Never test hemisphere change via `getNodeExitDirection(node) !== horizDir` (a left-side branch with curved `controlPoints` can report `+1` and falsely mirror the whole left subtree into the right hemisphere!). Compare pre-layout world side `prevNode.x < prevRoot.x - 1 ? -1 : 1` against `horizDir`.

### Invariant 5 — Curved `<textPath>` Shelf, ISO Vertical Reading, Fan Throat & Bounds Sampling
- `computeOrganicTextGuide` places text above the tapered upper edge (`halfWidth(t) + 6.5px`) using continuous reading normal `(upX, upY) = (readTy, -readTx)`, `+4.5%` convex kerning margin, and a `140px` outer tangent runway.
- **Unified ISO Vertical Reading (`resolveOrganicTextLeftSide`)**: Inside vertical canopies (`|cos(parentAngle)| <= 0.38`, near `±90°`), all siblings keep a uniform **bottom-to-top** reading direction (`leftSide = sin(parentAngle) > 0`) so adjacent branches across `p3.x = p0.x` never flip `180°` relative to each other or throw two `<textPath>` labels face-to-face into the same inter-branch gap. Outside vertical canopies, use continuous half-plane `0.94 * tan.x - 0.34 * tan.y < 0`.
- **Radial Fan-Throat Alignment**: On multi-branch sub-fans (`parent.childrenIds.length >= 2`), raise `preferredTStart` to `0.38` (`>= 3` children) or `0.28` (`2` children) even on straight center branches (`dLateral <= 16`), keeping short/medium labels out of the pinched S-curve throat while allowing long labels to expand smoothly toward `minTStart`.
- When `getTargetCanopyArrivalTurnAngle(node, parent) > 0.45`, the tip region `t ∈ [0.82, 1.0]` is a tight arrival bend rather than a horizontal S-shelf: restrict the preferred text shelf to `[0.24, 0.80]` (`maxTEnd = 0.90`).
- Sample `evalCubic(curve, 0.35)` and `evalCubic(curve, 0.72)` in both `computeMapBoundingBox` and `computeNodeWorldBounds2D` whenever `controlPoints` or `growthAngle` is set, so `Fit to Screen`, SVG export, and `MultiMaps` never clip outward-sweeping stems.

### Invariant 6 — 2D `SmartLayout` Untangling (`MagicWand` / `applySmartLayoutInPlace`)
Never freeze a rotated subtree with an early `return`. When `subtreeHasCustomGeometry` is `true`, run the 4-stage pipeline:
1. **Topological Canopy Reconciliation (`reconcileSiblingGroupCanopyAnglesInPlace`)**:
   - Clamp canopies to their **outward hemisphere sector** (right: $\cos\theta \ge -0.14$; left: $\cos\theta \le +0.14$, straightening e.g. `-140°` on right to `-90°` UP so it never invades the left tree).
   - Unfold acute backward hairpins (`> 98°` off `parentFlowAngle`).
   - Untangle **only genuine pairwise `X`-scissors (`⚔️`) or trunk-collinear collisions** (including across 1-child spines via `resolveAndSanitizeSpineCanopyInPlace`): unfold non-horizontal canopies only when pairwise convergence $C = (\hat{\mathbf{u}}_{\text{upper}} - \hat{\mathbf{u}}_{\text{lower}}) \cdot \hat{\mathbf{v}}_{\text{parent}} > 0.78$ (`> 51°` crossing) or when a non-horizontal sibling shoots `> 58°` (`|d| > 0.85`) directly along `±vParent` into an adjacent sibling's trunk. **Always preserve** intentional canonical horizontal sub-canopies (`0° / 180°`, within `±0.28 rad` of `naturalHemisphereAngle`), co-directional/parallel turns, and outward rotations into open space — `packChildrenAlongLateralAxis2D` separates their full 2D contours cleanly without resetting their angle.
2. **Recursive 2D Frame Layout (`layoutSubtreeInBasis`)**: Format every unlocked node along $\hat{\mathbf{u}} = (\cos\theta, \sin\theta)$ and canonical lateral axis $\hat{\mathbf{v}} = \text{canonicalLateralAxis}(\theta)$ ($v_y > 0$, or $v_x > 0$ at $\pm 90^\circ$), sorting siblings by pre-layout lateral projection and adding a modest throat-opening span bonus (`fanThroatBonus`) + crowd gap bonus on dense `>= 6`-branch fans.
3. **2-Pass 2D Skyline Contour Packing (`measureSubtreeSkyline2D` + `packChildrenAlongLateralAxis2D`)**:
   - Use fine `SKYLINE_BUCKET_PX = 16` buckets with contiguous `<= 14px` Bezier sub-segments (`recordCurveSegmentSpan`, zero bucket holes and minimal diagonal staircase error) and exact asymmetric `<textPath>` normal extents (`computeOrganicAsymmetricExtents`: `textReach = max(20, round(1.38 * fontSize))` along `(readTy, -readTx)`, `stemReach = 7..12` on the underside).
   - Keep **`bodyBuckets`**, **`descendantBuckets`** (deeper nodes/stems + outward 4-dot junction hub), **`tipBuckets`** (`t ∈ [0.93, 1.0]`), and **`rootStemBuckets`** (`origin -> child` stem + `<textPath>`) distinct: check `body vs body` (`db ∈ [-1, 1]`), `descendant vs rootStem` (`db ∈ [-1, 1]`, keeping parallel vertical spines clear), and `tip vs rootStem` (`db = 0` same-bucket only, keeping unequal-length leaf siblings clear without equal-length hub self-repulsion).
   - On fans of `>= 3` leaves, apply a subtle **rounded bouquet pullback** on outer leaves (`bouquetPullback`, without shrinking parent stems via `shrinkToFit`) rather than stretching outer leaves into long whips.
4. **Monotonic Cross-Hemisphere & Sticky-Note Clearance**: Separate cross-hemisphere overlaps pairwise by vertical centroid sign (no oscillation), and call `nudgeFreeNotesOffTreeStemsInPlace` so tethered free sticky notes never rest on top of branch stems.

### Invariant 7 — Canvas Junction UX & Viewport Visibility
- Non-active expanded branch junctions render the calm 4-dot gizmo micro-rosette (`data-junction-mode="gizmo"`). Holding `Alt` switches all junctions to `−` (`data-junction-mode="fold"`) and suppresses `enterNodeHover` so the `−` button never jumps into the multi-orb gizmo under the pointer.
- Keep canvas (`MindMapCanvas.tsx`) and standalone export (`svgExporter.ts`) geometry in sync for curves, `<textPath>` guides, and rotated `+N` collapsed stubs.

---

## 3. Mandatory Verification Checklist

After any change to branch geometry, gizmo anchors, or `SmartLayout`, run all three checks:

```bash
node ./node_modules/typescript/bin/tsc -b
CI=true node ./node_modules/vitest/vitest.mjs run src/__tests__/core/branchRotation.test.tsx src/__tests__/core/geometryAndStore.test.ts src/__tests__/core/adaptiveGizmoArchitecture.test.tsx src/__tests__/architecture/cleanArchitecture.test.ts src/__tests__/ui/editorIntegration.test.tsx
node ./node_modules/vite/bin/vite.js build
```
