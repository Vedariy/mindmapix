# MindMapix Branch Geometry & 2D Untangling — Mathematical Reference

Detailed coordinate equations and algorithmic specifications referenced by `mindmapix-branch-geometry`.

---

## 1. 2D Tangent-Basis Child Bezier (`computeSubBranchBezierFromAnchors`)

For a parent branch with effective growth angle $\theta = \text{parent.geometry.growthAngle}$ (`isNonHorizontalGrowthAngle(θ)`):
- Forward unit vector: $\hat{\mathbf{u}} = (\cos\theta, \sin\theta)$
- Right-hand lateral unit vector: $\hat{\mathbf{v}} = (-\sin\theta, \cos\theta)$
- Chord decomposition for $\Delta\mathbf{p} = \mathbf{P}_3 - \mathbf{P}_0 = (\Delta x, \Delta y)$:
  $$d_{\parallel} = \Delta x \cos\theta + \Delta y \sin\theta, \qquad d_{\perp} = -\Delta x \sin\theta + \Delta y \cos\theta$$
- With steepness $s \in [0, 1]$ (`DEFAULT_BRANCH_STEEPNESS = 0.45`):
  - $k_{1x} = 0.36 - 0.19 s$, $k_{1y} = 0.58 + 0.29 s$, $k_{2x} = 0.64 - 0.20 s$
  - $\mathbf{C}_1 = \mathbf{P}_0 + k_{1x} d_{\parallel}\,\hat{\mathbf{u}} + k_{1y} d_{\perp}\,\hat{\mathbf{v}} - (0,\; 4\,\text{organicness})$
  - $\mathbf{C}_2 = \mathbf{P}_0 + k_{2x} d_{\parallel}\,\hat{\mathbf{u}} + d_{\perp}\,\hat{\mathbf{v}}$
- At $t \to 1^-$, $\mathbf{P}_3 - \mathbf{C}_2 = (1 - k_{2x}) d_{\parallel}\,\hat{\mathbf{u}}$: when $d_{\parallel} > 0$, the curve arrives at $\mathbf{P}_3$ strictly along $\hat{\mathbf{u}}$ ($G^1$-continuous at every tree depth). When $\theta \in \{0, \pi\}$, the equations reduce identically to classic horizontal S-curves.

---

## 2. $G^1$ Perpendicular Parent-Stem Arrival Bend (`applyTargetCanopyArrivalBend`)

Applies when `!node.geometry.controlPoints && node.childrenIds.length > 0 && hasExplicitGrowthAngle(node.geometry.growthAngle)` and chord length $D = \|\mathbf{P}_3 - \mathbf{P}_0\| \ge 12$:

1. **Angular Deviation & Smoothstep Blending**:
   - Target canopy unit vector: $\theta_1 = \text{normalizeAngleRad}(\text{node.geometry.growthAngle})$, $\hat{\mathbf{u}}_1 = (\cos\theta_1, \sin\theta_1)$.
   - Baseline arrival angle from unbent `baseCurve`: $\theta_{\text{base}} = \operatorname{atan2}(P_{3,y} - C_{2,\text{base},y},\; P_{3,x} - C_{2,\text{base},x})$, $L_{2,\text{base}} = \|\mathbf{P}_3 - \mathbf{C}_{2,\text{base}}\|$.
   - $\delta = |\text{normalizeAngleRad}(\theta_1 - \theta_{\text{base}})|$. If $\delta < 0.015$, return `baseCurve` (preserves internal S-curves of nested rotated canopies).
   - $s = \min(1,\; \delta / 0.65)$, $w = s^2(3 - 2s)$.

2. **Terminal Control Point $\mathbf{C}_2$**:
   - Unit chord $\hat{\mathbf{e}} = (\mathbf{P}_3 - \mathbf{P}_0)/D$, normal $\hat{\mathbf{n}} = (-\hat{e}_y, \hat{e}_x)$, $\cos\alpha = \hat{\mathbf{e}} \cdot \hat{\mathbf{u}}_1$.
   - $L_{2,\text{turn}} = \min\bigl(260,\; D \cdot (0.27 + 0.13 \cdot \frac{1 - \cos\alpha}{2})\bigr)$
   - $L_2 = (1 - w)\,L_{2,\text{base}} + w\,\max(0.85\,L_{2,\text{base}},\; L_{2,\text{turn}})$
   - $\mathbf{C}_2 = \mathbf{P}_3 - L_2\,\hat{\mathbf{u}}_1 \implies \mathbf{B}'(1) = 3 L_2\,\hat{\mathbf{u}}_1 \perp \hat{\mathbf{v}}_1$.

3. **Departure Control Point $\mathbf{C}_1$ (Back-Side Routing & $180^\circ$ U-Turn Detour)**:
   - Project $\mathbf{C}_{1,\text{base}} - \mathbf{P}_0$ onto $(\hat{\mathbf{e}}, \hat{\mathbf{n}}) \to (c_{1,\parallel}, c_{1,\perp})$.
   - Back-of-canopy normal component: $s_\perp = (-\hat{\mathbf{u}}_1) \cdot \hat{\mathbf{n}}$.
   - **Canopy-side damping** (when $c_{1,\perp} \cdot s_\perp < 0$):
     - $c_{1,\perp} \leftarrow c_{1,\perp} \cdot (1 - 0.65\,w\,|s_\perp|)$
     - Blend $c_{1,\parallel}$ toward $\min(c_{1,\parallel},\; 0.55 D)$ with factor $w\,|s_\perp|$.
   - **Backward U-turn detour** (when $\cos\alpha < -0.05$, i.e. turn $> 93^\circ$ toward $\mathbf{P}_0$):
     - $t_b = \min(1,\; (-\cos\alpha - 0.05) / 0.95)$, $b = t_b^2(3 - 2 t_b)$.
     - $\sigma = |s_\perp| \ge 0.02 ? \operatorname{sgn}(s_\perp) : (c_{1,\perp} \ge 0 ? +1 : -1)$.
     - $c_{1,\perp} \leftarrow c_{1,\perp} + w \cdot b \cdot \sigma \cdot \min(300,\; \max(104,\; 0.7 D))$.
     - Blend $c_{1,\parallel}$ toward $\max(c_{1,\parallel},\; 0.8 D)$ by $w \cdot b$.

---

## 3. Canonical Lateral Fan Axis & 2D Skyline Contour Packing

### Canonical Lateral Axis (`canonicalLateralAxis(θ)`)
Start with $\mathbf{v} = (-\sin\theta, \cos\theta)$. If $v_y < -10^{-6}$ or ($|v_y| \le 10^{-6}$ and $v_x < 0$), negate $\mathbf{v} \leftarrow -\mathbf{v}$.
- $\theta = 0 \implies \hat{\mathbf{v}} = (0, +1)$ (top-to-bottom $+Y$)
- $\theta = \pi \implies \hat{\mathbf{v}} = (0, +1)$ (top-to-bottom $+Y$, matching `sortNodeIdsByVisualY`)
- $\theta = \pm\pi/2 \implies \hat{\mathbf{v}} = (+1, 0)$ (left-to-right $+X$)

### Bucketed 2D Skyline (`measureSubtreeSkyline2D`)
- Bucket size along $\hat{\mathbf{u}}$: `SKYLINE_BUCKET_PX = 16`, with contiguous `<= 14px` Bezier sub-segments (`recordCurveSegmentSpan`) so long stems have zero bucket holes and steep outer fan rays have minimal staircase AABB slope error.
- **Unified ISO Reading Normal & Asymmetric `(u, v)` Extents (`resolveOrganicTextLeftSide` + `computeOrganicAsymmetricExtents`)**:
  - Inside vertical canopies (`|cos(parentAngle)| <= 0.38` and `|tan.x| <= 0.72`), `leftSide = sin(parentAngle) > 0` keeps all vertical fan labels reading uniformly **bottom-to-top** on the left side of their stem. Outside vertical canopies, `leftSide = (0.94 * tan.x - 0.34 * tan.y) < 0`.
  - Given reading tangent $\hat{\mathbf{r}} = \text{leftSide} ? -\hat{\mathbf{t}} : \hat{\mathbf{t}}$ and glyph normal $\hat{\mathbf{n}}_{\text{text}} = (r_y, -r_x)$, project $n_u = \hat{\mathbf{n}}_{\text{text}} \cdot \hat{\mathbf{u}}$, $n_v = \hat{\mathbf{n}}_{\text{text}} \cdot \hat{\mathbf{v}}$ with `textReach = max(20, round(1.38 * fontSize))` and `stemReach = 7` (`12` at expanded gizmo hubs):
    $$\text{negV} = r_{\text{stem}} + \max(0, -n_v)(r_{\text{text}} - r_{\text{stem}}), \qquad \text{posV} = r_{\text{stem}} + \max(0, n_v)(r_{\text{text}} - r_{\text{stem}})$$
    (and analogously for `negU, posU`), avoiding $\sqrt{2}$ diagonal inflation while modeling the exact one-sided `<textPath>` overhang in every 2D basis.
- **4-Map Bucket Separation (`bodyBuckets`, `descendantBuckets`, `tipBuckets`, `rootStemBuckets`)**:
  - `bodyBuckets`: node bodies, tips, and contiguous internal descendant segments ($t \in [0.12, 0.96]$).
  - `descendantBuckets`: deeper nodes/curves ($nid \ne \text{subtreeRootId}$) plus `subtreeRootId`'s outward 4-dot junction rosette ($r = 12\text{ px}$) when expanded.
  - `tipBuckets`: outer tip segment $t \in [0.93, 1.0]$ of `subtreeRootId`.
  - `rootStemBuckets`: Pass-2 incoming stem + `<textPath>` ($t \in [0.22, 0.96]$) of `subtreeRootId`.
  - Pairwise separation checks `body vs body` (`db ∈ [-1, 1]`, `gap`), `descendant vs rootStem` (`db ∈ [-1, 1]`, `max(14, round(0.85 * gap))`), and `tip vs rootStem` (`db = 0` same-bucket only), **never `rootStem vs rootStem`**.
- **Dense-Fan Rhythm & Rounded Bouquet Arc**:
  - `minTipGap = max(42, packGap + 27)` where `packGap` adds a `crowdGapBonus = min(5, max(0, N - 4))` (`~44px` step on compact 3–4 branch fans, `~52–57px` step on dense 6–10 branch fans) plus `fanThroatBonus = min(24, round(max(0, N - 5) * 4.5))` longitudinal throat opening.
  - On fans with `>= 3` children, outer organic leaves pull gently inward (`bouquetPullback = -min(30, max(0, (|s_i| - 44) * 0.16))`) without `shrinkToFit` so parent branch lengths remain stable.
