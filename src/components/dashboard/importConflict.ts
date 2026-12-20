// SPDX-License-Identifier: MIT
import type { MapDocument } from '../../core/model/types';
import type { ImportChoice } from '../../io/omx/workspaceBackupCodec';
import './backup.css';

export function chooseMapImport(local: MapDocument, incoming: MapDocument, active: boolean) {
  return new Promise<ImportChoice | null>((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'backup-dialog';
    dialog.setAttribute('aria-label', 'Карта уже в библиотеке');
    const body = document.createElement('div');
    body.className = 'backup-body';
    dialog.append(body);
    const title = document.createElement('h2');
    title.textContent = 'Карта уже в библиотеке';
    body.append(title);
    for (const [label, doc] of [['В библиотеке', local], ['В файле', incoming]] as const) {
      const row = document.createElement('div');
      row.textContent = label + ' · ' + doc.meta.title + ' · ' + new Date(doc.meta.updatedAt).toLocaleString('ru-RU');
      body.append(row);
    }
    if (active) body.append('Для замены открытой карты перейдите в библиотеку.');
    const actions = document.createElement('div');
    actions.className = 'backup-actions';
    body.append(actions);
    function option(label: string, choice: ImportChoice | null) {
      const button = document.createElement('button');
      button.textContent = label;
      if (choice === 'keep') button.className = 'backup-main';
      button.onclick = () => {
        resolve(choice);
        dialog.close();
      };
      actions.append(button);
    }
    option('Открыть существующую', 'keep');
    option('Создать копию', 'copy');
    if (!active) option('Заменить локальную карту файлом', 'replace');
    option('Отмена', null);
    dialog.onclose = () => {
      dialog.remove();
      resolve(null);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
