import { Store } from '@tanstack/store';
import { BOX_SHAPES, CENTRAL_SHAPES } from '../geometry/boxShapes';
import {
  FREE_NOTE_TONE_PALETTE,
  type FreeNoteTone,
  isFramelessPresentationNode,
  isFreeRootNode,
} from '../model/document';
import type {
  BoxShape,
  CentralShape,
  MapDocument,
  MindNode,
  RelationshipStyle,
} from '../model/types';

export type NodeVisualKind = 'free-note' | 'free-node' | 'box' | 'organic' | 'central';
export type EntityVisualKind = NodeVisualKind | 'relationship';

export interface NodeVisualDefaults {
  colorTone?: FreeNoteTone;
  branchColor?: string;
  fillColor?: string;
  boxShape?: BoxShape;
  centralShape?: CentralShape;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
}

export interface RelationshipVisualDefaults {
  color?: string;
  lineStyle?: RelationshipStyle['lineStyle'];
  strokeWidth?: number;
  arrowEnds?: RelationshipStyle['arrowEnds'];
  fillColor?: string;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
}

export interface EntityVisualDefaultsMap {
  'free-note': NodeVisualDefaults;
  'free-node': NodeVisualDefaults;
  box: NodeVisualDefaults;
  organic: NodeVisualDefaults;
  central: NodeVisualDefaults;
  relationship: RelationshipVisualDefaults;
}

const STORAGE_KEY = 'mindmapix:entityVisualDefaults:v1';

const VALID_BOX_SHAPES = new Set<string>(BOX_SHAPES.map((s) => s.id));
const VALID_CENTRAL_SHAPES = new Set<string>(CENTRAL_SHAPES.map((s) => s.id));
const VALID_FREE_NOTE_TONES = new Set<string>([...Object.keys(FREE_NOTE_TONE_PALETTE), 'auto']);
const VALID_LINE_STYLES = new Set<string>(['dashed', 'dotted', 'solid']);
const VALID_ARROW_ENDS = new Set<string>(['end', 'both', 'none']);

function createEmptyDefaults(): EntityVisualDefaultsMap {
  return {
    'free-note': {},
    'free-node': {},
    box: {},
    organic: {},
    central: {},
    relationship: {},
  };
}

function sanitizeNonEmptyString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeNodeVisualDefaults(raw: unknown): NodeVisualDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: NodeVisualDefaults = {};

  if (typeof obj.colorTone === 'string' && VALID_FREE_NOTE_TONES.has(obj.colorTone)) {
    out.colorTone = obj.colorTone as FreeNoteTone;
  }
  const branchColor = sanitizeNonEmptyString(obj.branchColor);
  if (branchColor) out.branchColor = branchColor;
  const fillColor = sanitizeNonEmptyString(obj.fillColor);
  if (fillColor) out.fillColor = fillColor;
  if (typeof obj.boxShape === 'string' && VALID_BOX_SHAPES.has(obj.boxShape)) {
    out.boxShape = obj.boxShape as BoxShape;
  }
  if (typeof obj.centralShape === 'string' && VALID_CENTRAL_SHAPES.has(obj.centralShape)) {
    out.centralShape = obj.centralShape as CentralShape;
  }
  const fontFamily = sanitizeNonEmptyString(obj.fontFamily);
  if (fontFamily) out.fontFamily = fontFamily;
  if (typeof obj.fontSize === 'number' && Number.isFinite(obj.fontSize)) {
    out.fontSize = Math.max(10, Math.min(64, Math.round(obj.fontSize)));
  }
  if (typeof obj.bold === 'boolean') out.bold = obj.bold;
  if (typeof obj.italic === 'boolean') out.italic = obj.italic;
  const textColor = sanitizeNonEmptyString(obj.textColor);
  if (textColor) out.textColor = textColor;

  return out;
}

function sanitizeRelationshipVisualDefaults(raw: unknown): RelationshipVisualDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: RelationshipVisualDefaults = {};

  const color = sanitizeNonEmptyString(obj.color);
  if (color) out.color = color;
  if (typeof obj.lineStyle === 'string' && VALID_LINE_STYLES.has(obj.lineStyle)) {
    out.lineStyle = obj.lineStyle as RelationshipStyle['lineStyle'];
  }
  if (typeof obj.strokeWidth === 'number' && Number.isFinite(obj.strokeWidth)) {
    out.strokeWidth = Math.max(1.5, Math.min(8, Math.round(obj.strokeWidth * 10) / 10));
  }
  if (typeof obj.arrowEnds === 'string' && VALID_ARROW_ENDS.has(obj.arrowEnds)) {
    out.arrowEnds = obj.arrowEnds as RelationshipStyle['arrowEnds'];
  }
  const fillColor = sanitizeNonEmptyString(obj.fillColor);
  if (fillColor) out.fillColor = fillColor;
  const fontFamily = sanitizeNonEmptyString(obj.fontFamily);
  if (fontFamily) out.fontFamily = fontFamily;
  if (typeof obj.fontSize === 'number' && Number.isFinite(obj.fontSize)) {
    out.fontSize = Math.max(10, Math.min(36, Math.round(obj.fontSize)));
  }
  if (typeof obj.bold === 'boolean') out.bold = obj.bold;
  if (typeof obj.italic === 'boolean') out.italic = obj.italic;
  const textColor = sanitizeNonEmptyString(obj.textColor);
  if (textColor) out.textColor = textColor;

  return out;
}

function sanitizeDefaultsMap(raw: unknown): EntityVisualDefaultsMap {
  const empty = createEmptyDefaults();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  return {
    'free-note': sanitizeNodeVisualDefaults(obj['free-note']),
    'free-node': sanitizeNodeVisualDefaults(obj['free-node']),
    box: sanitizeNodeVisualDefaults(obj.box),
    organic: sanitizeNodeVisualDefaults(obj.organic),
    central: sanitizeNodeVisualDefaults(obj.central),
    relationship: sanitizeRelationshipVisualDefaults(obj.relationship),
  };
}

function loadInitialDefaults(): EntityVisualDefaultsMap {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyDefaults();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyDefaults();
    return sanitizeDefaultsMap(JSON.parse(raw));
  } catch {
    return createEmptyDefaults();
  }
}

function persistDefaults(next: EntityVisualDefaultsMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Игнорируем переполнение или приватный режим браузера
  }
}

export const entityVisualDefaultsStore = new Store<EntityVisualDefaultsMap>(loadInitialDefaults());

/**
 * Классифицирует узел карты по типу визуальной сущности для наследования настроек по умолчанию.
 */
export function classifyNodeVisualKind(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  node: Pick<MindNode, 'id' | 'kind' | 'presentation' | 'content'>,
): NodeVisualKind {
  if (node.kind === 'central') {
    return 'central';
  }
  if (isFreeRootNode(doc, node.id)) {
    return isFramelessPresentationNode(node) ? 'free-node' : 'free-note';
  }
  if (node.kind === 'box' && !isFramelessPresentationNode(node)) {
    return 'box';
  }
  return 'organic';
}

export function getNodeVisualDefaults(kind: NodeVisualKind): NodeVisualDefaults {
  return entityVisualDefaultsStore.state[kind];
}

export function getRelationshipVisualDefaults(): RelationshipVisualDefaults {
  return entityVisualDefaultsStore.state.relationship;
}

export function rememberNodeVisualDefaults(
  kind: NodeVisualKind,
  patch: Partial<NodeVisualDefaults>,
): void {
  if (Object.keys(patch).length === 0) return;
  entityVisualDefaultsStore.setState((prev) => {
    const merged: Record<string, unknown> = { ...prev[kind] };
    for (const [key, val] of Object.entries(patch)) {
      if (val === undefined) {
        delete merged[key];
      } else {
        merged[key] = val;
      }
    }
    const next: EntityVisualDefaultsMap = {
      ...prev,
      [kind]: sanitizeNodeVisualDefaults(merged),
    };
    persistDefaults(next);
    return next;
  });
}

export function rememberRelationshipVisualDefaults(
  patch: Partial<RelationshipVisualDefaults>,
): void {
  if (Object.keys(patch).length === 0) return;
  entityVisualDefaultsStore.setState((prev) => {
    const merged: Record<string, unknown> = { ...prev.relationship };
    for (const [key, val] of Object.entries(patch)) {
      if (val === undefined) {
        delete merged[key];
      } else {
        merged[key] = val;
      }
    }
    const next: EntityVisualDefaultsMap = {
      ...prev,
      relationship: sanitizeRelationshipVisualDefaults(merged),
    };
    persistDefaults(next);
    return next;
  });
}

export function resetEntityVisualDefaults(): void {
  const next = createEmptyDefaults();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  entityVisualDefaultsStore.setState(() => next);
}
