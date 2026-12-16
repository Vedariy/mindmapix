// SPDX-License-Identifier: Apache-2.0
import { remotePacket } from './remotePacket';

export function sampleIssue(state: 'open' | 'closed') {
  const issue = {
    repository: 'учебный-сад',
    number: 42,
    title: 'Уточнить время запуска полива',
    state,
    updated: state === 'open' ? '2026-06-16T15:00:00Z' : '2026-06-17T09:00:00Z',
    author: 'Команда сада',
    labels: ['интерфейс'],
    body:
      state === 'open'
        ? 'Проверить подписи обеих кнопок. Когда начинается полив?'
        : 'На дальней грядке теперь «Начать сейчас». Теплицу не проверяли.',
  };
  const packet = remotePacket('github', 'GitHub', [], { issue }, undefined);
  // Never link the fixture to a real repository or match it with a connected issue.
  delete packet.url;
  packet.provider = 'GitHub · учебный пример';
  packet.limits = ['Вымышленная задача. Обе версии доступны без сети.'];
  return packet;
}
