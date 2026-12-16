#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import { createInterface } from 'node:readline';
const { MINDMAPIX_PORT: port, MINDMAPIX_CONTEXT: id, MINDMAPIX_TOKEN: token } = process.env;
const uri = 'mindmapix://context/' + id;
const actions = ['captures', 'proposals', 'observations'];
async function api(path, data) {
  if (!/^\d{1,5}$/.test(port) || !/^[a-f0-9-]{36}$/.test(id) || !token)
    throw Error('Invalid connection');
  const result = await fetch('http://127.0.0.1:' + port + '/v1/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!result.ok) throw Error('Snapshot unavailable');
  return result.json();
}
async function invoke(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: '2025-11-25',
        capabilities: { resources: {}, tools: {} },
        serverInfo: { name: 'mindmapix', version: '1.0.0' },
      };
    case 'ping':
      return {};
    case 'resources/list':
      return { resources: [{ uri, name: 'Approved selection', mimeType: 'text/plain' }] };
    case 'resources/read':
      if (params.uri === uri)
        return {
          contents: [{ uri, mimeType: 'text/plain', text: (await api('contexts/' + id)).text }],
        };
      break;
    case 'tools/list':
      return {
        tools: actions.map((name) => ({
          name,
          description: 'Send ' + name + ' for author review',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' }, requestId: { type: 'string' } },
            required: ['text'],
          },
        })),
      };
    case 'tools/call':
      if (actions.includes(params.name))
        return {
          content: [
            { type: 'text', text: JSON.stringify(await api(params.name, params.arguments)) },
          ],
        };
      break;
  }
  throw Error('Unknown method');
}
for await (const line of createInterface({ input: process.stdin })) {
  let id = null;
  try {
    const msg = JSON.parse(line);
    if (!Object.hasOwn(msg, 'id')) continue;
    id = msg.id;
    const result = await invoke(msg.method, msg.params ?? {});
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  } catch (e) {
    console.log(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: {
          code: e.message === 'Unknown method' ? -32601 : -32603,
          message: 'Method or context unavailable',
        },
      }),
    );
  }
}
