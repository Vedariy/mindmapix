// SPDX-License-Identifier: MIT
import { expect, it } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { decodeWorkspaceBackup, encodeWorkspaceBackup } from '../../io/omx/workspaceBackupCodec';
import { writeSnapshot } from '../../io/storage/libraryCopies';

function archive(title: string) {
  return encodeWorkspaceBackup({
    scope: 'library', workspaces: [],
    maps: [{ document: createEmptyMapDocument(title), assetBlobs: {} }],
  });
}

function directory(corrupt = false) {
  const files = new Map<string, Uint8Array>();
  const folder = {
    async getFileHandle(name: string) {
      return {
        async createWritable() {
          return {
            async write(bytes: Uint8Array) { files.set(name, bytes); },
            async close() {},
          };
        },
        async getFile() {
          return { arrayBuffer: async () => corrupt ? new ArrayBuffer(0) : files.get(name)!.buffer };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
  return { files, folder };
}

it('keeps simultaneous library snapshots independently recoverable', async () => {
  const { files, folder } = directory();
  await Promise.all([writeSnapshot(folder, archive('Arc')), writeSnapshot(folder, archive('Chrome'))]);
  expect(files.size).toBe(2);
  expect([...files.values()].map(bytes => decodeWorkspaceBackup(bytes).maps[0].document.meta.title).sort())
    .toEqual(['Arc', 'Chrome']);
});

it('rejects an incomplete file after close', async () => {
  await expect(writeSnapshot(directory(true).folder, archive('Test'))).rejects.toThrow('Incomplete copy');
});
