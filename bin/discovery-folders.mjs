// SPDX-License-Identifier: MIT
// Compare whole directory names only. A user's "assets" or "build notes" may hold real maps.
const serviceFolders = new Set(['tmp', 'temp', 'dist', 'build', 'fixtures']);
export function isServiceFolder(name) {
  return serviceFolders.has(name.toLowerCase());
}
