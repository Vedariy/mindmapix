import type {
  BuiltinFallbackIcon,
  ContentPayload,
  ContentUnit,
  CoreContentPayload,
  FallbackRepresentation,
  FallbackVisual,
  PluginContentPayload,
} from './content';

export type {
  BuiltinFallbackIcon,
  ContentPayload,
  ContentUnit,
  CoreContentPayload,
  FallbackRepresentation,
  FallbackVisual,
  PluginContentPayload,
};

export type NodeKind = 'central' | 'organic' | 'box';

export type NodePresentation =
  | 'auto'
  | 'frameless-media'
  | 'glyph'
  | 'sticky-note'
  | 'box'
  | 'organic';

export interface NodeProjection {
  /** ID узла дерева, к которому проекционно (по расстоянию) привязан свободный узел */
  anchorNodeId: string;
  /** Смещение центра свободного узла относительно anchorNode.geometry.{x, y} */
  offsetX: number;
  offsetY: number;
}

export type BoxShape =
  | 'rounded'
  | 'rect'
  | 'pill'
  | 'diamond'
  | 'hexagon'
  | 'parallelogram'
  | 'note'
  | 'cloud'
  | 'callout';

export type CentralShape =
  | 'ellipse'
  | 'rounded'
  | 'rect'
  | 'cloud'
  | 'hexagon'
  | 'diamond';

export type WorkspaceViewMode = 'organic' | 'speed' | 'radial' | 'capture';

export type QuadrantSlot = 'ne' | 'se' | 'sw' | 'nw';

export interface Point {
  x: number;
  y: number;
}

export interface ControlPointRel {
  t: number;
  offset: number;
}

export interface NodeLink {
  id: string;
  url: string;
  kind: 'WEB' | 'FILE';
}

export interface BranchImage {
  id: string;
  assetId: string;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  rotation?: number;
}

export interface AttachedFile {
  id: string;
  assetId: string;
  name: string;
  mimeType: string;
  byteSize: number;
}

export interface LegacyTaskMeta {
  startDate?: string;
  dueDate?: string;
  priority?: number;
  completion?: number;
}

export type RelationshipLineStyle = 'dashed' | 'dotted' | 'solid';
export type RelationshipArrowEnds = 'end' | 'both' | 'none';

export interface RelationshipStyle {
  lineStyle?: RelationshipLineStyle;
  strokeWidth?: number;
  arrowEnds?: RelationshipArrowEnds;
  fillColor?: string;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
}

export interface RelationshipAttachments {
  notesHtml?: string;
  links: NodeLink[];
  attachedFiles?: AttachedFile[];
  branchImages: BranchImage[];
  icons?: string[];
}

export interface Relationship {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string;
  color: string;
  curvatureOffset?: number;
  style?: RelationshipStyle;
  attachments?: RelationshipAttachments;
  pluginData?: Record<string, unknown>;
}

export interface Boundary {
  id: string;
  nodeId: string;
  color: string;
  fillColor: string;
  style: 'cloud' | 'rounded';
}

export interface MindNode {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  kind: NodeKind;
  /** Способ визуальной подачи узла на холсте (одинаково работает и для свободных узлов, и для прикреплённых к веткам) */
  presentation?: NodePresentation;
  /** Координатно-проекционная привязка для свободных узлов (parentId === null && id ∉ rootIds) */
  projection?: NodeProjection;

  text: string;
  /** Полиморфная единица контента узла (text, image, audio, video, link, plugin:*) */
  content?: ContentPayload;
  /** Визуальное и текстовое представление по умолчанию (иконка/эмодзи/превью при отсутствии плагина или текста) */
  fallbackRepresentation?: FallbackRepresentation;
  collapsed: boolean;
  pinned: boolean;
  locked?: boolean;

  geometry: {
    x: number;
    y: number;
    width?: number;
    height?: number;
    /** Угол поворота узла в градусах (-180..180) */
    rotation?: number;
    userSized?: boolean;
    controlPoints?: [ControlPointRel, ControlPointRel];
    capturePos?: Point;
    quadrantSlot?: QuadrantSlot;
  };

  style: {
    branchColor: string;
    fillColor?: string;
    boxShape?: BoxShape;
    centralShape?: CentralShape;
    fontFamily: string;
    fontSize: number;
    bold: boolean;
    italic: boolean;
    textColor: string;
  };

  attachments: {
    notesHtml?: string;
    links: NodeLink[];
    attachedFiles?: AttachedFile[];
    icons?: string[];
    centralImageAssetId?: string;
    branchImages: BranchImage[];
    legacyTask?: LegacyTaskMeta;
    /** Ссылка-портал на вложенную интеллект-карту (Sub-map) */
    linkedMapId?: string;
    /** Кэшированное название связанной подкарты для подсказки */
    linkedMapTitle?: string;
  };

  pluginData?: Record<string, unknown>;
}

export const DEFAULT_WORKSPACE_ID = 'default';

export interface Workspace {
  id: string;
  name: string;
  color: string;
  icon: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetMeta {
  id: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  originalName?: string;
}

export interface MapDocument {
  schemaVersion: 1;
  id: string;
  meta: {
    title: string;
    /** Признак того, что название карты задано вручную отдельно от текста первой центральной ноды */
    titleCustomized?: boolean;
    author?: string;
    createdAt: string;
    updatedAt: string;
    sourceImxVersion?: string;
    workspaceId?: string;
    parentMapId?: string;
    parentNodeId?: string;
  };
  settings: {
    backgroundColor: string;
    palette: string[];
    branchThickness: [number, number, number];
    levelFontSizes: number[];
    gridVisible: boolean;
    controlPointsVisible: boolean;
    organicness: number;
    /** Крутизна S-колена органических под-веток: 0 = пологий изгиб, 0.45 = баланс, 1 = крутое классическое колено */
    branchSteepness?: number;
    viewMode?: WorkspaceViewMode;
    themeId?: string;
  };
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  rootIds: string[];
  nodes: Record<string, MindNode>;
  relationships?: Relationship[];
  boundaries?: Boundary[];
  assets: Record<string, AssetMeta>;
  pluginData?: Record<string, unknown>;
}

export interface MapSummary {
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
  nodeCount: number;
  rootCount: number;
  sourceImxVersion?: string;
  workspaceId?: string;
  parentMapId?: string;
  parentNodeId?: string;
  previewSvg?: string;
}

export type MapSnapshotKind = 'manual' | 'auto';

export interface MapSnapshot {
  id: string;
  mapId: string;
  label: string;
  kind: MapSnapshotKind;
  createdAt: string;
  nodeCount: number;
  relCount: number;
  previewSvg?: string;
  document: MapDocument;
}
