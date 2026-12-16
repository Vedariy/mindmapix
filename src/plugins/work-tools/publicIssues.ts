// SPDX-License-Identifier: Apache-2.0
import type { IntegrationContribution } from '../../core/plugins/types';

function target(input: unknown) {
  if (typeof input !== 'string') return;
  const path = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '');
  const match =
    /^([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9._-]{1,100})(?:(?:\/issues\/|#)([1-9]\d{0,9}))?$/i.exec(
      path,
    );
  if (!match || match[2] === '.' || match[2] === '..' || !match[3]) return;
  const repository = (match[1] + '/' + match[2]).toLowerCase();
  const number = Number(match[3]);
  return {
    repository,
    number,
    url: 'https://api.github.com/repos/' + repository + '/issues' + '/' + number,
  };
}

type Issue = {
  number?: number;
  title?: string;
  body?: string | null;
  state?: string;
  pull_request?: unknown;
  updated_at?: string;
  user?: { login?: string };
  labels?: (string | { name?: string })[];
};
function normalize(v: Issue, t: NonNullable<ReturnType<typeof target>>) {
  if (
    !v ||
    v.pull_request ||
    typeof v.title !== 'string' ||
    !v.title ||
    !v.number ||
    !Number.isSafeInteger(v.number) ||
    v.number <= 0 ||
    (t.number && v.number !== t.number) ||
    (v.state !== 'open' && v.state !== 'closed')
  )
    return;
  const issue = {
    repository: t.repository,
    number: v.number,
    title: v.title,
    state: v.state,
    body: typeof v.body === 'string' ? v.body : '',
    updated: typeof v.updated_at === 'string' ? v.updated_at : '',
    author: typeof v.user?.login === 'string' ? v.user.login : '',
    labels: (v.labels ?? [])
      .map((l) => (typeof l === 'string' ? l : l?.name))
      .filter((l): l is string => typeof l === 'string'),
  };
  return {
    issue,
    text:
      t.repository +
      '#' +
      issue.number +
      ' · ' +
      issue.title +
      ' · ' +
      issue.state +
      '\n' +
      issue.body,
    url: 'https://github.com/' + t.repository + '/issues/' + issue.number,
  };
}
export const publicIssues: IntegrationContribution = {
  id: 'github-public',
  label: 'GitHub · публичная задача',
  capabilities: ['read'],
  locality: 'remote',
  permissions:
    'Прямое чтение одной публичной задачи на github.com без токена. Используйте ссылку на Issue или владелец/репозиторий#номер.',
  form: { fields: ['Ссылка на Issue или владелец/репозиторий#номер'], operation: 'read' },
  async invoke(op, { fields }, signal) {
    const t = target(Array.isArray(fields) ? fields[0] : null);
    if (op !== 'read' || !t)
      throw Error('Укажите ссылку на задачу GitHub или владелец/репозиторий#номер.');
    const result = await fetch(t.url, {
      method: 'GET',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
    });
    if (!result.ok)
      throw Error(
        result.status === 404
          ? 'Публичная задача не найдена. Проверьте адрес и доступ.'
          : 'GitHub · HTTP ' + result.status,
      );
    const data = normalize(await result.json(), t);
    if (!data) throw Error('Нужна задача GitHub Issues. Запросы на слияние не поддерживаются.');
    return data;
  },
};
