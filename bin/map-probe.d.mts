export const maxBytes: number;
export const formats: string[];
export function candidate(name: string): boolean;
export type MapInfo = {
  id?: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  nodes?: number;
  encrypted?: boolean;
};
export function inspectMap(name: string, bytes: Uint8Array): MapInfo | null;
