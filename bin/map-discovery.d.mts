import type { IncomingMessage, ServerResponse } from 'node:http';
export function createMapDiscovery(): (
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
) => Promise<void>;
