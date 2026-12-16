// SPDX-License-Identifier: MIT
export type IntegrationCapability =
  | 'capture'
  | 'search'
  | 'read'
  | 'project'
  | 'execute'
  | 'observe'
  | 'receive';

/** Metadata only. Credentials live in a single connection UI and never enter the map. */
export interface Connection {
  id: string;
  permissions: string;
  capabilities: readonly IntegrationCapability[];
}

export interface ExternalReference {
  provider: string;
  url?: string;
  revision?: string;
}

/** The document and the receiving node own the binding, so map copies need no global ID. */
export interface IntegrationBinding {
  reference: ExternalReference;
  at: string;
}

export interface Observation extends IntegrationBinding {
  text: string;
}
