// SPDX-License-Identifier: MIT
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// Preserve the relative paths expected by the Excalidraw font loader.
export function workFonts(root: string): Plugin {
  const { version: pkgVersion } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  if (!pkgVersion) throw new Error('Missing package version');
  let lastBuildVersion = '';
  const dir = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');
  const files = new Map<string, string>();
  for (const path of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (path.endsWith('.woff2'))
      files.set('assets/work/fonts/' + path.replaceAll('\\', '/'), resolve(dir, path));
  }
  return {
    name: 'mindmapix-work-fonts',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const key = req.url?.split('?')[0].split('/assets/work/fonts/')[1];
        const file = key && files.get('assets/work/fonts/' + key);
        if (!file) return next();
        res.setHeader('Content-Type', 'font/woff2');
        res.end(readFileSync(file));
      });
    },
    generateBundle(_, bundle) {
      // Cache the app and editor entry points together. Optional diagrams and large
      // CJK fonts can still be cached on first use.
      const offline = new Set<string>();
      function include(fileName: string) {
        if (offline.has(fileName) || !bundle[fileName]) return;
        offline.add(fileName);
        const chunk = bundle[fileName];
        if (chunk.type === 'chunk') chunk.imports.forEach(include);
      }
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset' && /\.(css|woff2)$/.test(output.fileName))
          include(output.fileName);
        if (
          output.type === 'chunk' &&
          (output.isEntry ||
            output.moduleIds.some(
              (id) =>
                id.includes('/plugins/work-tools/') ||
                id.includes('/core/model/locales/'),
            ) ||
            /\/(ru-RU|file-open|file-save|directory-open|roundRect)-/.test(output.fileName))
        )
          include(output.fileName);
      }
      for (const [fileName, file] of files)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      for (const name of files.keys()) if (!name.includes('/Xiaolai/')) offline.add(name);
      const assets = JSON.stringify([...offline].sort());
      const version = createHash('sha256')
        .update(`${pkgVersion}:${assets}`)
        .digest('hex')
        .slice(0, 12);
      lastBuildVersion = version;
      this.emitFile({
        type: 'asset',
        fileName: 'work-offline.js',
        source: `self.workOffline = { version: "${version}", appVersion: "${pkgVersion}", assets: ${assets} };`,
      });
    },
    writeBundle(options) {
      const swPath = options.dir ? resolve(options.dir, 'sw.js') : '';
      if (swPath && lastBuildVersion && existsSync(swPath)) {
        appendFileSync(swPath, `\n// build:${pkgVersion}-${lastBuildVersion}\n`);
      }
    },
  };
}
