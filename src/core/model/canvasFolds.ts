// SPDX-License-Identifier: MIT
// Only presentation changes. Never patch parents, edge endpoints or collapsed flags.
export function resolveCanvasFolds(
  groups: ReadonlyMap<string, readonly string[]>,
  visible: readonly string[],
  expanded: ReadonlySet<string>,
  protectedIds: readonly string[],
) {
  const hidden = new Map<string, string>();
  const active = new Set(visible);
  const shared = new Set(protectedIds);
  // Expanded children resume their open state when the outer group reopens.
  // While enclosed in a closed parent the complete nested composition travels together.
  const queue = [...groups.keys()].filter((id) => active.has(id) && !expanded.has(id));
  const processed = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (processed.has(id) || (expanded.has(id) && !hidden.has(id))) continue;
    processed.add(id);
    for (const part of groups.get(id) ?? []) {
      if (id === part || shared.has(part)) continue;
      if (hidden.has(part) && hidden.get(part) !== id) {
        // No single representative for an intersection.
        hidden.delete(part);
        shared.add(part);
      } else {
        hidden.set(part, id);
        if (expanded.has(part) && groups.has(part)) queue.push(part);
      }
    }
  }
  // Flatten nested groups. Malformed cycles leave their members accessible.
  for (const id of hidden.keys()) {
    let next = id;
    const path = new Set<string>();
    while (hidden.has(next) && !path.has(next)) {
      path.add(next);
      next = hidden.get(next)!;
    }
    const cyclic = path.has(next);
    for (const step of path) {
      if (cyclic) hidden.delete(step);
      else hidden.set(step, next);
    }
  }
  return hidden;
}
