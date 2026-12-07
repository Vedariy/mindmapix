import DOMPurify from 'dompurify';
import { unzipSync } from 'fflate';
import { createId, normalizeCoordinatesAroundOrigin } from '../../core/model/document';
import {
  CLEAN_V4_PALETTE,
  DEFAULT_BRANCH_THICKNESS,
  DEFAULT_LEVEL_FONT_SIZES,
  decodeJavaColor,
  lightenHex,
  normalizeHexColor,
} from '../../core/model/palettes';
import type {
  AssetMeta,
  BranchImage,
  ControlPointRel,
  LegacyTaskMeta,
  MapDocument,
  MindNode,
  NodeLink,
} from '../../core/model/types';

export interface ImportedMapBundle {
  document: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
  thumbnailBytes?: Uint8Array;
}

export function detectMimeType(bytes: Uint8Array): string {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 128)).trim();
  if (head.startsWith('<svg') || head.includes('<svg')) {
    return 'image/svg+xml';
  }
  return 'application/octet-stream';
}

export function parseMxStyle(styleStr: string | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!styleStr) return map;
  for (const part of styleStr.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) {
      map[trimmed] = 'true';
    } else {
      const k = trimmed.slice(0, eqIdx).trim();
      const v = trimmed.slice(eqIdx + 1).trim();
      map[k] = v;
    }
  }
  return map;
}

interface ParsedCellProps {
  text?: string;
  order: number;
  creationOrder: number;
  notesHtml?: string;
  links: NodeLink[];
  legacyTask?: LegacyTaskMeta;
  pinned: boolean;
}

function sanitizeNotesHtml(rawHtml: string): string | undefined {
  if (!rawHtml || !rawHtml.trim()) return undefined;
  let content = rawHtml;
  const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch && bodyMatch[1] !== undefined) {
    content = bodyMatch[1];
  }
  const cleaned = DOMPurify.sanitize(content, {
    USE_PROFILES: { html: true },
  }).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function findChildByTag(parent: Element, tagName: string): Element | undefined {
  for (const child of Array.from(parent.children)) {
    if (child.tagName === tagName || child.localName === tagName) {
      return child;
    }
  }
  return undefined;
}

function parseCellProperties(cellEl: Element): ParsedCellProps {
  const result: ParsedCellProps = {
    order: Number.MAX_SAFE_INTEGER,
    creationOrder: Number.MAX_SAFE_INTEGER,
    links: [],
    pinned: false,
  };

  const propsEl = findChildByTag(cellEl, 'properties');
  if (!propsEl) return result;

  for (const propEl of Array.from(propsEl.children)) {
    const key = propEl.getAttribute('key') ?? '';
    if (key === 'com.thinkbuzan.gaia.cell.text') {
      result.text = (propEl.textContent ?? '').replace(/\s+$/, '');
    } else if (key === 'com.thinkbuzan.gaia.cell.order') {
      const parsed = Number.parseInt(propEl.textContent ?? '', 10);
      if (!Number.isNaN(parsed)) result.order = parsed;
    } else if (key === 'com.thinkbuzan.gaia.cell.creation.order') {
      const parsed = Number.parseInt(propEl.textContent ?? '', 10);
      if (!Number.isNaN(parsed)) result.creationOrder = parsed;
    } else if (key === 'com.thinkbuzan.gaia.cell.pinned') {
      result.pinned = (propEl.textContent ?? '').trim().toLowerCase() === 'true';
    } else if (key === 'com.thinkbuzan.gaia.cell.notes') {
      const notesEl = findChildByTag(propEl, 'Notes');
      const raw = notesEl ? (notesEl.textContent ?? '') : (propEl.textContent ?? '');
      result.notesHtml = sanitizeNotesHtml(raw);
    } else if (key === 'com.thinkbuzan.gaia.cell.hyperlinks') {
      for (const itemEl of Array.from(propEl.children)) {
        const hlEl = findChildByTag(itemEl, 'hyperlink') ?? itemEl;
        const id = findChildByTag(hlEl, 'id')?.textContent?.trim() || createId();
        const url = findChildByTag(hlEl, 'link')?.textContent?.trim() ?? '';
        const linkTypeRaw = findChildByTag(hlEl, 'linkType')?.textContent?.trim().toUpperCase();
        if (url) {
          result.links.push({
            id,
            url,
            kind: linkTypeRaw === 'FILE' ? 'FILE' : 'WEB',
          });
        }
      }
    } else if (key === 'com.thinkbuzan.gaia.cell.task') {
      const taskEl = Array.from(propEl.children)[0];
      if (taskEl) {
        const startDate = findChildByTag(taskEl, 'StartDate')?.textContent?.trim();
        const dueDate = findChildByTag(taskEl, 'DueDate')?.textContent?.trim();
        const priorityStr = findChildByTag(taskEl, 'Priority')?.textContent?.trim();
        const completionStr = findChildByTag(taskEl, 'Completion')?.textContent?.trim();
        result.legacyTask = {
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          priority: priorityStr !== undefined ? Number.parseInt(priorityStr, 10) : undefined,
          completion: completionStr !== undefined ? Number.parseFloat(completionStr) : undefined,
        };
      }
    }
  }

  // Резервное извлечение текста из HTMLLabel, если cell.text отсутствует
  if (result.text === undefined) {
    for (const propEl of Array.from(propsEl.children)) {
      if (propEl.getAttribute('key') === 'com.thinkbuzan.gaia.entities.HTMLLabel') {
        const labelEl = findChildByTag(propEl, 'HTMLLabel');
        if (labelEl?.textContent) {
          const parser = new DOMParser();
          const htmlDoc = parser.parseFromString(labelEl.textContent, 'text/html');
          result.text = (htmlDoc.body.textContent ?? '').trim();
        }
      }
    }
  }

  return result;
}

function parseControlPoints(edgeEl: Element): [ControlPointRel, ControlPointRel] | undefined {
  const geomEl = findChildByTag(edgeEl, 'mxGeometry');
  if (!geomEl) return undefined;
  const arrEl = findChildByTag(geomEl, 'Array');
  if (!arrEl) return undefined;

  const points: ControlPointRel[] = [];
  for (const ptEl of Array.from(arrEl.children)) {
    if (ptEl.tagName === 'mxPoint' || ptEl.localName === 'mxPoint') {
      const x = Number.parseFloat(ptEl.getAttribute('x') ?? '0');
      const y = Number.parseFloat(ptEl.getAttribute('y') ?? '0');
      if (Number.isFinite(x) && Number.isFinite(y)) {
        points.push({ t: x, offset: y });
      }
    }
  }
  if (points.length >= 2) {
    return [points[0]!, points[1]!];
  }
  return undefined;
}

function parseNumAttr(el: Element | undefined, attr: string, fallback = 0): number {
  if (!el) return fallback;
  const raw = el.getAttribute(attr);
  if (raw === null) return fallback;
  const val = Number.parseFloat(raw);
  return Number.isFinite(val) ? val : fallback;
}

export function importImxArchive(
  buffer: ArrayBuffer | Uint8Array,
  fileName?: string,
): ImportedMapBundle {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const files = unzipSync(bytes);
  const decoder = new TextDecoder('utf-8');
  const xmlParser = new DOMParser();

  const dataXmlBytes = files['data.xml'];
  if (!dataXmlBytes) {
    throw new Error('Архив .imx не содержит обязательного файла data.xml');
  }

  const assetBlobs: Record<string, Uint8Array> = {};
  const assetsMeta: Record<string, AssetMeta> = {};

  for (const [entryPath, entryBytes] of Object.entries(files)) {
    if (entryPath.startsWith('data/') && entryBytes.length > 0) {
      const assetId = entryPath.slice('data/'.length).trim();
      if (!assetId) continue;
      const mimeType = detectMimeType(entryBytes);
      assetBlobs[assetId] = entryBytes;
      assetsMeta[assetId] = {
        id: assetId,
        mimeType,
        byteSize: entryBytes.byteLength,
        originalName: assetId,
      };
    }
  }

  // 1. Разбор mapmeta.xml
  let rawTitle = '';
  let author: string | undefined;
  let sourceImxVersion: string | undefined;
  let backgroundColor = '#ffffff';
  let palette = [...CLEAN_V4_PALETTE];
  let branchThickness: [number, number, number] = [...DEFAULT_BRANCH_THICKNESS];
  let levelFontSizes = [...DEFAULT_LEVEL_FONT_SIZES];
  let gridVisible = true;
  let controlPointsVisible = false;

  if (files['mapmeta.xml']) {
    const metaXml = xmlParser.parseFromString(decoder.decode(files['mapmeta.xml']), 'text/xml');
    const rootMeta = metaXml.documentElement;
    if (rootMeta) {
      const bgAttr = rootMeta.getAttribute('Background');
      if (bgAttr) backgroundColor = decodeJavaColor(bgAttr);
      gridVisible = rootMeta.getAttribute('gridVisible') !== 'false';
      controlPointsVisible = rootMeta.getAttribute('controlPointsVisible') === 'true';
      sourceImxVersion = rootMeta.getAttribute('MindMapModelVersion') ?? undefined;

      const titleEl = findChildByTag(rootMeta, 'Title');
      if (titleEl) rawTitle = titleEl.getAttribute('value')?.trim() ?? '';

      const authorEl = findChildByTag(rootMeta, 'InitialAuthor');
      if (authorEl) {
        const val = authorEl.getAttribute('value')?.trim();
        if (val) author = val;
      }

      const versionEl = findChildByTag(rootMeta, 'MindMapModelVersion');
      if (!sourceImxVersion && versionEl) {
        sourceImxVersion = versionEl.getAttribute('value')?.trim() || undefined;
      }

      const colorOptEl = findChildByTag(rootMeta, 'ColorOption');
      if (colorOptEl) {
        const parsedColors: string[] = [];
        for (const cEl of Array.from(colorOptEl.children)) {
          const code = cEl.getAttribute('code');
          if (code) parsedColors.push(decodeJavaColor(code));
        }
        if (parsedColors.length > 0) palette = parsedColors;
      }

      const graphicsOptEl = findChildByTag(rootMeta, 'GraphicsOption');
      if (graphicsOptEl) {
        const btStr = graphicsOptEl.getAttribute('branch_thickness');
        if (btStr) {
          const nums = btStr
            .split(',')
            .map((s) => Number.parseFloat(s.trim()))
            .filter((n) => Number.isFinite(n));
          if (nums.length >= 3) {
            branchThickness = [nums[0]!, nums[1]!, nums[2]!];
          }
        }
      }

      const fontOptEl = findChildByTag(rootMeta, 'FontOption');
      if (fontOptEl) {
        const sizes: number[] = [];
        for (const fEl of Array.from(fontOptEl.children)) {
          const sz = Number.parseFloat(fEl.getAttribute('size') ?? '');
          if (Number.isFinite(sz) && sz > 0) sizes.push(sz);
        }
        if (sizes.length > 0) levelFontSizes = sizes;
      }
    }
  }

  // 2. Разбор mapappmeta.xml
  let initialZoom = 1;
  let organicness = 0;
  if (files['mapappmeta.xml']) {
    const appXml = xmlParser.parseFromString(decoder.decode(files['mapappmeta.xml']), 'text/xml');
    const appRoot = appXml.documentElement;
    if (appRoot) {
      const zoomEl = findChildByTag(appRoot, 'ZoomLevel');
      const z = Number.parseFloat(zoomEl?.getAttribute('value') ?? '1');
      if (Number.isFinite(z) && z > 0) {
        initialZoom = Math.max(0.2, Math.min(3, z));
      }
      const orgEl = findChildByTag(appRoot, 'OrganicLevel');
      const org = Number.parseFloat(orgEl?.getAttribute('value') ?? '0');
      if (Number.isFinite(org)) {
        organicness = Math.max(-2, Math.min(2, org));
      }
    }
  }

  // 3. Разбор графа data.xml
  const dataXml = xmlParser.parseFromString(decoder.decode(dataXmlBytes), 'text/xml');
  const rootEl = findChildByTag(dataXml.documentElement, 'root');
  if (!rootEl) {
    throw new Error('В data.xml не найден корневой контейнер <root>');
  }

  const floatingEls = new Map<string, Element>();
  const branchNodeEls = new Map<string, Element>();
  const branchBoxEls = new Map<string, Element>();
  const branchEdgeEls: Element[] = [];
  const imageEls: Element[] = [];

  for (const el of Array.from(rootEl.children)) {
    const id = el.getAttribute('id');
    if (!id) continue;
    const tag = el.tagName;
    if (tag === 'floatingIdea') floatingEls.set(id, el);
    else if (tag === 'branchNode') branchNodeEls.set(id, el);
    else if (tag === 'branchBox') branchBoxEls.set(id, el);
    else if (tag === 'branch' && el.getAttribute('edge') === '1') branchEdgeEls.push(el);
    else if (tag === 'image' || tag === 'sketch') imageEls.push(el);
  }

  const nodes: Record<string, MindNode> = {};
  const rootIdsWithOrder: Array<{ id: string; order: number }> = [];
  const nodeSortKeys = new Map<string, { order: number; creationOrder: number }>();
  const edgeIdToTargetNodeId = new Map<string, string>();

  // 3.1. Центральные идеи (floatingIdea)
  let rootPaletteIdx = 0;
  for (const [id, el] of floatingEls.entries()) {
    const styleMap = parseMxStyle(el.getAttribute('style'));
    const props = parseCellProperties(el);
    const geomEl = findChildByTag(el, 'mxGeometry');

    const width = parseNumAttr(geomEl, 'width', 220);
    const height = parseNumAttr(geomEl, 'height', 130);
    const topLeftX = parseNumAttr(geomEl, 'x', 0);
    const topLeftY = parseNumAttr(geomEl, 'y', 0);

    const fontStyleMask = Number.parseInt(styleMap['fontStyle'] ?? '0', 10) || 0;
    const imageId = styleMap['image'];
    const validCentralImage = imageId && assetsMeta[imageId] ? imageId : undefined;

    const color = palette[rootPaletteIdx % Math.max(1, palette.length)] ?? '#0088ce';
    rootPaletteIdx += 1;

    nodes[id] = {
      id,
      parentId: null,
      childrenIds: [],
      kind: 'central',
      text: props.text ?? '',
      collapsed: false,
      pinned: props.pinned,
      geometry: {
        x: topLeftX + width / 2,
        y: topLeftY + height / 2,
        width,
        height,
      },
      style: {
        branchColor: color,
        fillColor: normalizeHexColor(styleMap['fillColor'], '#ffffff'),
        fontFamily: styleMap['fontFamily'] || 'Helvetica Neue',
        fontSize: Number.parseFloat(styleMap['fontSize'] ?? '28') || 28,
        bold: (fontStyleMask & 1) !== 0,
        italic: (fontStyleMask & 2) !== 0,
        textColor: normalizeHexColor(styleMap['fontColor'], '#222222'),
      },
      attachments: {
        notesHtml: props.notesHtml,
        links: props.links,
        centralImageAssetId: validCentralImage,
        branchImages: [],
        legacyTask: props.legacyTask,
      },
    };

    rootIdsWithOrder.push({ id, order: props.order });
    nodeSortKeys.set(id, { order: props.order, creationOrder: props.creationOrder });
  }

  // 3.2. Рёбра <branch> -> органические ветки (branchNode) и блоки (branchBox)
  for (const edgeEl of branchEdgeEls) {
    const edgeId = edgeEl.getAttribute('id') ?? '';
    const sourceId = edgeEl.getAttribute('source') ?? '';
    const targetId = edgeEl.getAttribute('target') ?? '';
    if (!sourceId || !targetId) continue;

    const edgeStyle = parseMxStyle(edgeEl.getAttribute('style'));
    const edgeProps = parseCellProperties(edgeEl);
    const controlPoints = parseControlPoints(edgeEl);
    const collapsed = edgeEl.getAttribute('collapsedBranch') === '1';

    if (branchNodeEls.has(targetId)) {
      const targetEl = branchNodeEls.get(targetId)!;
      const geomEl = findChildByTag(targetEl, 'mxGeometry');
      const tipX = parseNumAttr(geomEl, 'x', 0);
      const tipY = parseNumAttr(geomEl, 'y', 0);

      const fontStyleMask = Number.parseInt(edgeStyle['fontStyle'] ?? '0', 10) || 0;
      const branchColor = normalizeHexColor(edgeStyle['strokeColor'], palette[0] ?? '#0088ce');

      nodes[targetId] = {
        id: targetId,
        parentId: sourceId,
        childrenIds: [],
        kind: 'organic',
        text: edgeProps.text ?? '',
        collapsed,
        pinned: edgeProps.pinned,
        geometry: {
          x: tipX,
          y: tipY,
          controlPoints,
        },
        style: {
          branchColor,
          fontFamily: edgeStyle['fontFamily'] || 'Helvetica Neue',
          fontSize: Number.parseFloat(edgeStyle['fontSize'] ?? '18') || 18,
          bold: (fontStyleMask & 1) !== 0,
          italic: (fontStyleMask & 2) !== 0,
          textColor: normalizeHexColor(edgeStyle['fontColor'], '#222222'),
        },
        attachments: {
          notesHtml: edgeProps.notesHtml,
          links: edgeProps.links,
          branchImages: [],
          legacyTask: edgeProps.legacyTask,
        },
      };

      nodeSortKeys.set(targetId, {
        order: edgeProps.order,
        creationOrder: edgeProps.creationOrder,
      });
      if (edgeId) edgeIdToTargetNodeId.set(edgeId, targetId);
    } else if (branchBoxEls.has(targetId)) {
      const boxEl = branchBoxEls.get(targetId)!;
      const boxStyle = parseMxStyle(boxEl.getAttribute('style'));
      const boxProps = parseCellProperties(boxEl);
      const geomEl = findChildByTag(boxEl, 'mxGeometry');

      const width = parseNumAttr(geomEl, 'width', 160);
      const height = parseNumAttr(geomEl, 'height', 46);
      const topLeftX = parseNumAttr(geomEl, 'x', 0);
      const topLeftY = parseNumAttr(geomEl, 'y', 0);

      const fontStyleMask =
        Number.parseInt(boxStyle['fontStyle'] ?? edgeStyle['fontStyle'] ?? '0', 10) || 0;
      const branchColor = normalizeHexColor(
        boxStyle['strokeColor'] ?? edgeStyle['strokeColor'],
        palette[0] ?? '#0088ce',
      );
      const fillColor = normalizeHexColor(boxStyle['fillColor'], lightenHex(branchColor, 0.85));

      const mergedLinks = [...boxProps.links];
      for (const l of edgeProps.links) {
        if (!mergedLinks.some((existing) => existing.id === l.id)) {
          mergedLinks.push(l);
        }
      }

      nodes[targetId] = {
        id: targetId,
        parentId: sourceId,
        childrenIds: [],
        kind: 'box',
        text: boxProps.text ?? edgeProps.text ?? '',
        collapsed,
        pinned: boxProps.pinned || edgeProps.pinned,
        geometry: {
          x: topLeftX + width / 2,
          y: topLeftY + height / 2,
          width,
          height,
          userSized: true,
          controlPoints,
        },
        style: {
          branchColor,
          fillColor,
          fontFamily: boxStyle['fontFamily'] || edgeStyle['fontFamily'] || 'Helvetica Neue',
          fontSize:
            Number.parseFloat(boxStyle['fontSize'] ?? edgeStyle['fontSize'] ?? '18') || 18,
          bold: (fontStyleMask & 1) !== 0,
          italic: (fontStyleMask & 2) !== 0,
          textColor: normalizeHexColor(
            boxStyle['fontColor'] ?? edgeStyle['fontColor'],
            '#222222',
          ),
        },
        attachments: {
          notesHtml: boxProps.notesHtml ?? edgeProps.notesHtml,
          links: mergedLinks,
          branchImages: [],
          legacyTask: boxProps.legacyTask ?? edgeProps.legacyTask,
        },
      };

      const order =
        boxProps.order !== Number.MAX_SAFE_INTEGER ? boxProps.order : edgeProps.order;
      const creationOrder =
        boxProps.creationOrder !== Number.MAX_SAFE_INTEGER
          ? boxProps.creationOrder
          : edgeProps.creationOrder;
      nodeSortKeys.set(targetId, { order, creationOrder });
      if (edgeId) edgeIdToTargetNodeId.set(edgeId, targetId);
    }
  }

  // 3.3. Связывание дерева родитель -> отсортированные childrenIds
  for (const node of Object.values(nodes)) {
    if (node.parentId && nodes[node.parentId]) {
      nodes[node.parentId]!.childrenIds.push(node.id);
    }
  }

  for (const node of Object.values(nodes)) {
    if (node.childrenIds.length > 1) {
      node.childrenIds.sort((a, b) => {
        const ka = nodeSortKeys.get(a);
        const kb = nodeSortKeys.get(b);
        const oa = ka?.order ?? Number.MAX_SAFE_INTEGER;
        const ob = kb?.order ?? Number.MAX_SAFE_INTEGER;
        if (oa !== ob) return oa - ob;
        return (ka?.creationOrder ?? 0) - (kb?.creationOrder ?? 0);
      });
    }
  }

  // 3.4. Привязка вложенных <image> и видимых <sketch>
  for (const imgEl of imageEls) {
    if (imgEl.getAttribute('visible') === '0') continue;
    const parentRef = imgEl.getAttribute('parent') ?? '';
    const styleMap = parseMxStyle(imgEl.getAttribute('style'));
    const assetId = styleMap['image'];
    if (!assetId || !assetsMeta[assetId]) continue;

    const hostNodeId = edgeIdToTargetNodeId.get(parentRef) ?? (nodes[parentRef] ? parentRef : '');
    const hostNode = hostNodeId ? nodes[hostNodeId] : undefined;
    if (!hostNode) continue;

    const imgProps = parseCellProperties(imgEl);
    for (const l of imgProps.links) {
      if (!hostNode.attachments.links.some((existing) => existing.id === l.id)) {
        hostNode.attachments.links.push(l);
      }
    }

    if (hostNode.kind === 'central' && !hostNode.attachments.centralImageAssetId) {
      hostNode.attachments.centralImageAssetId = assetId;
      continue;
    }

    const geomEl = findChildByTag(imgEl, 'mxGeometry');
    const width = parseNumAttr(geomEl, 'width', 128);
    const height = parseNumAttr(geomEl, 'height', 80);
    const offsetEl = geomEl ? findChildByTag(geomEl, 'mxPoint') : undefined;
    const offsetX = parseNumAttr(offsetEl, 'x', 0);
    const offsetY = parseNumAttr(offsetEl, 'y', -height / 2 - 16);
    const rotation = Number.parseFloat(styleMap['rotation'] ?? '0') || 0;

    const branchImg: BranchImage = {
      id: imgEl.getAttribute('id') || createId(),
      assetId,
      width,
      height,
      offsetX,
      offsetY,
      rotation: rotation !== 0 ? rotation : undefined,
    };
    hostNode.attachments.branchImages.push(branchImg);
  }

  rootIdsWithOrder.sort((a, b) => a.order - b.order);
  const rootIds = rootIdsWithOrder.map((r) => r.id);

  // Определение осмысленного названия карты
  const cleanFileName = fileName ? fileName.replace(/\.imx$/i, '').replace(/_/g, ' ').trim() : '';
  const firstRootText = rootIds[0] ? (nodes[rootIds[0]]?.text.trim() ?? '') : '';
  const isGenericTitle =
    !rawTitle ||
    rawTitle.toLowerCase() === 'без заголовка' ||
    rawTitle.toLowerCase() === 'untitled';
  const resolvedTitle = isGenericTitle
    ? cleanFileName || firstRootText || 'Импортированная карта'
    : rawTitle;

  const now = new Date().toISOString();
  const rawDoc: MapDocument = {
    schemaVersion: 1,
    id: createId(),
    meta: {
      title: resolvedTitle,
      author,
      createdAt: now,
      updatedAt: now,
      sourceImxVersion,
    },
    settings: {
      backgroundColor,
      palette,
      branchThickness,
      levelFontSizes,
      gridVisible,
      controlPointsVisible,
      organicness,
    },
    viewport: {
      x: 0,
      y: 0,
      zoom: initialZoom,
    },
    rootIds,
    nodes,
    assets: assetsMeta,
  };

  const normalizedDoc = normalizeCoordinatesAroundOrigin(rawDoc);

  return {
    document: normalizedDoc,
    assetBlobs,
    thumbnailBytes: files['thumbnail.png'],
  };
}
