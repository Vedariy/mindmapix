import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../fixtures/imx');

// Генератор валидного цветного PNG (с настоящим CRC32 и zlib IDAT) для демонстрационных .imx ассетов
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);
  const body = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

function generateValidPng(width, height, [rBase, gBase, bBase], noisy = false) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  let seed = (rBase * 31 + gBase * 17 + bBase * 13 + 7) >>> 0;

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < width; x++) {
      const px = rowOff + 1 + x * 4;
      const dx = (x - width / 2) / (width / 2);
      const dy = (y - height / 2) / (height / 2);
      const radial = Math.max(0, 1 - Math.hypot(dx, dy) * 0.65);
      let jitter = 0;
      if (noisy) {
        // Лёгкий градиентный паттерн с детерминированным PRNG для теста мульти-чанковой P2P передачи (>32 КБ)
        seed = (seed * 1664525 + 1013904223) >>> 0;
        jitter = (seed & 0x1f) - 16;
      }
      raw[px] = Math.max(0, Math.min(255, Math.round(rBase * (0.65 + 0.35 * radial) + jitter)));
      raw[px + 1] = Math.max(0, Math.min(255, Math.round(gBase * (0.65 + 0.35 * radial) + jitter)));
      raw[px + 2] = Math.max(0, Math.min(255, Math.round(bBase * (0.65 + 0.35 * radial) + jitter)));
      raw[px + 3] = 255;
    }
  }

  const idatData = deflateSync(raw, { level: noisy ? 1 : 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Uint8Array(
    Buffer.concat([
      sig,
      makePngChunk('IHDR', ihdr),
      makePngChunk('IDAT', idatData),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hexToJavaInt(hex) {
  const clean = hex.replace('#', '');
  const rgb = Number.parseInt(clean, 16) & 0xffffff;
  // В Java Color.getRGB() старший байт альфы = 0xff -> знаковое 32-битное отрицательное число
  return (rgb | 0xff000000) >> 0;
}

function buildPropertiesXml({
  text,
  htmlLabelOnly = false,
  order = 0,
  creationOrder = 0,
  pinned = false,
  notesHtml,
  links = [],
  task,
}) {
  const parts = ['<properties>'];
  if (text !== undefined) {
    if (htmlLabelOnly) {
      parts.push(
        `<property key="com.thinkbuzan.gaia.entities.HTMLLabel"><HTMLLabel>${escapeXml(
          `<html><body><p>${text}</p></body></html>`,
        )}</HTMLLabel></property>`,
      );
    } else {
      parts.push(`<property key="com.thinkbuzan.gaia.cell.text">${escapeXml(text)}</property>`);
    }
  }
  parts.push(`<property key="com.thinkbuzan.gaia.cell.order">${order}</property>`);
  parts.push(`<property key="com.thinkbuzan.gaia.cell.creation.order">${creationOrder}</property>`);
  if (pinned) {
    parts.push(`<property key="com.thinkbuzan.gaia.cell.pinned">true</property>`);
  }
  if (notesHtml) {
    parts.push(
      `<property key="com.thinkbuzan.gaia.cell.notes"><Notes>${escapeXml(
        `<html><body>${notesHtml}</body></html>`,
      )}</Notes></property>`,
    );
  }
  if (links.length > 0) {
    const items = links
      .map(
        (l, idx) =>
          `<item><hyperlink><id>hl-${creationOrder}-${idx}</id><link>${escapeXml(
            l.url,
          )}</link><linkType>${l.kind || 'WEB'}</linkType></hyperlink></item>`,
      )
      .join('');
    parts.push(`<property key="com.thinkbuzan.gaia.cell.hyperlinks">${items}</property>`);
  }
  if (task) {
    parts.push(
      `<property key="com.thinkbuzan.gaia.cell.task"><Task><StartDate>${escapeXml(
        task.startDate || '',
      )}</StartDate><DueDate>${escapeXml(task.dueDate || '')}</DueDate><Priority>${
        task.priority ?? 1
      }</Priority><Completion>${task.completion ?? 0}</Completion></Task></property>`,
    );
  }
  parts.push('</properties>');
  return parts.join('');
}

function buildMapMetaXml({
  title,
  version,
  author = 'mirMindMap Open Demo',
  background = '#ffffff',
  controlPointsVisible = false,
  palette = ['#0088ce', '#92d400', '#ff6e00', '#c50084', '#2526a9', '#00af3f', '#d0103a', '#6e2585'],
}) {
  const colorsXml = palette.map((c) => `<Color code="${hexToJavaInt(c)}" />`).join('');
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<MapMeta Background="${hexToJavaInt(background)}" gridVisible="true" controlPointsVisible="${
      controlPointsVisible ? 'true' : 'false'
    }" MindMapModelVersion="${version}">`,
    `  <Title value="${escapeXml(title)}" />`,
    `  <InitialAuthor value="${escapeXml(author)}" />`,
    `  <MindMapModelVersion value="${version}" />`,
    `  <ColorOption>${colorsXml}</ColorOption>`,
    `  <GraphicsOption branch_thickness="35, 5, 1" />`,
    `  <FontOption>`,
    `    <Font size="26" />`,
    `    <Font size="20" />`,
    `    <Font size="16" />`,
    `    <Font size="14" />`,
    `    <Font size="13" />`,
    `  </FontOption>`,
    `</MapMeta>`,
  ].join('\n');
}

function buildMapAppMetaXml({ zoom = 1.0, organic = 0.25 } = {}) {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<MapAppMeta>`,
    `  <ZoomLevel value="${zoom}" />`,
    `  <OrganicLevel value="${organic}" />`,
    `</MapAppMeta>`,
  ].join('\n');
}

class ImxGraphBuilder {
  constructor() {
    this.cells = [`<mxCell id="0" />`, `<mxCell id="1" parent="0" />`];
    this.assets = {};
    this.seq = 10;
  }

  nextId(prefix) {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  addAsset(assetId, bytes) {
    this.assets[`data/${assetId}`] = bytes;
  }

  addCentral({ x, y, width = 236, height = 126, text, order = 0, imageAssetId, notesHtml, links }) {
    const id = this.nextId('central');
    const imgPart = imageAssetId ? `;image=${imageAssetId}` : '';
    const style = `fillColor=#ffffff;fontColor=#1e293b;fontFamily=Inter;fontSize=24;fontStyle=1${imgPart}`;
    const props = buildPropertiesXml({
      text,
      order,
      creationOrder: this.seq,
      notesHtml,
      links,
    });
    this.cells.push(
      `<floatingIdea id="${id}" parent="1" vertex="1" style="${style}"><mxGeometry as="geometry" x="${
        x - width / 2
      }" y="${y - height / 2}" width="${width}" height="${height}" />${props}</floatingIdea>`,
    );
    return id;
  }

  addOrganic({
    parentId,
    x,
    y,
    text,
    color = '#0088ce',
    order = 0,
    fontSize = 16,
    bold = false,
    collapsed = false,
    pinned = false,
    controlPoints,
    notesHtml,
    links,
    task,
    htmlLabelOnly = false,
  }) {
    const nodeId = this.nextId('bn');
    const edgeId = this.nextId('be');
    this.cells.push(
      `<branchNode id="${nodeId}" parent="1" vertex="1"><mxGeometry as="geometry" x="${x}" y="${y}" /></branchNode>`,
    );

    const cpXml = controlPoints
      ? `<Array as="points"><mxPoint x="${controlPoints[0].t}" y="${controlPoints[0].offset}" /><mxPoint x="${controlPoints[1].t}" y="${controlPoints[1].offset}" /></Array>`
      : '';
    const style = `edgeStyle=branchEdgeStyle;strokeColor=${color};fontColor=#1e293b;fontFamily=Inter;fontSize=${fontSize};fontStyle=${
      bold ? 1 : 0
    }${controlPoints ? ';noEdgeStyle=0' : ''}`;
    const props = buildPropertiesXml({
      text,
      htmlLabelOnly,
      order,
      creationOrder: this.seq,
      pinned,
      notesHtml,
      links,
      task,
    });
    this.cells.push(
      `<branch id="${edgeId}" parent="1" edge="1" source="${parentId}" target="${nodeId}"${
        collapsed ? ' collapsedBranch="1"' : ''
      } style="${style}"><mxGeometry as="geometry" relative="1" x="0.5">${cpXml}</mxGeometry>${props}</branch>`,
    );
    return { nodeId, edgeId };
  }

  addBox({
    parentId,
    x,
    y,
    width = 176,
    height = 54,
    text,
    color = '#0088ce',
    fillColor = '#e0f2fe',
    order = 0,
    fontSize = 15,
    bold = true,
    controlPoints,
    notesHtml,
    links,
    task,
  }) {
    const boxId = this.nextId('bb');
    const edgeId = this.nextId('bbe');
    const boxStyle = `shape=rectangle;rounded=true;fillColor=${fillColor};strokeColor=${color};fontColor=#1e293b;fontFamily=Inter;fontSize=${fontSize};fontStyle=${
      bold ? 1 : 0
    }`;
    const boxProps = buildPropertiesXml({
      text,
      order,
      creationOrder: this.seq,
      notesHtml,
      links,
      task,
    });
    this.cells.push(
      `<branchBox id="${boxId}" parent="1" connectable="1" vertex="1" style="${boxStyle}"><mxGeometry as="geometry" x="${
        x - width / 2
      }" y="${y - height / 2}" width="${width}" height="${height}" />${boxProps}</branchBox>`,
    );

    const cpXml = controlPoints
      ? `<Array as="points"><mxPoint x="${controlPoints[0].t}" y="${controlPoints[0].offset}" /><mxPoint x="${controlPoints[1].t}" y="${controlPoints[1].offset}" /></Array>`
      : '';
    const edgeProps = buildPropertiesXml({ order, creationOrder: this.seq });
    this.cells.push(
      `<branch id="${edgeId}" parent="1" edge="1" source="${parentId}" target="${boxId}" style="edgeStyle=branchEdgeStyle;strokeColor=${color}"><mxGeometry as="geometry" relative="1" x="0.5">${cpXml}</mxGeometry>${edgeProps}</branch>`,
    );
    return { nodeId: boxId, edgeId };
  }

  addAttachedImage({
    parentRef,
    assetId,
    width = 112,
    height = 76,
    offsetX = 0,
    offsetY = -64,
    links,
  }) {
    const imgId = this.nextId('img');
    const props = buildPropertiesXml({ order: 0, creationOrder: this.seq, links });
    this.cells.push(
      `<image id="${imgId}" parent="${parentRef}" vertex="1" style="shape=image;image=${assetId}"><mxGeometry as="geometry" relative="1" x="1.0" width="${width}" height="${height}"><mxPoint as="offset" x="${offsetX}" y="${offsetY}" /></mxGeometry>${props}</image>`,
    );
  }

  addHiddenSketch(parentRef, assetId) {
    const skId = this.nextId('sk');
    this.cells.push(
      `<sketch id="${skId}" parent="${parentRef}" vertex="1" visible="0" style="image=${assetId}"><mxGeometry as="geometry" width="64" height="64" /></sketch>`,
    );
  }

  toArchiveBytes({ metaXml, appMetaXml }) {
    const dataXml = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<mmGraphModel>`,
      `  <root>`,
      ...this.cells.map((c) => `    ${c}`),
      `  </root>`,
      `</mmGraphModel>`,
    ].join('\n');

    const entries = {
      'data.xml': strToU8(dataXml),
      'mapmeta.xml': strToU8(metaXml),
      'mapappmeta.xml': strToU8(appMetaXml),
      'thumbnail.png': generateValidPng(64, 40, [14, 165, 233], false),
      ...this.assets,
    };
    return zipSync(entries, { level: 6 });
  }
}

// 1. Product_Launch_v11.imx (v11.0.0 — 1 Central, 18 Organic, 4 Box)
function createProductLaunchV11() {
  const g = new ImxGraphBuilder();
  // Используем типичное смещение координат iMindMap (около 3200, 1800) для проверки нормализации к (0, 0)
  const cx = 3200;
  const cy = 1800;
  const root = g.addCentral({
    x: cx,
    y: cy,
    text: 'Open-Source Launch',
    notesHtml: '<p><strong>Public Launch Playbook</strong> — positioning, docs, and community.</p>',
    links: [{ url: 'https://opensource.org/licenses/MIT', kind: 'WEB' }],
  });

  // Ветка 1 (вправо-вверх, Box -> Organic/Box смешанная иерархия)
  const bPos = g.addBox({
    parentId: root,
    x: cx + 280,
    y: cy - 190,
    text: '1. Value Proposition',
    color: '#0088ce',
    fillColor: '#e0f2fe',
    order: 0,
    task: { startDate: '2026-01-10', dueDate: '2026-01-25', priority: 1, completion: 100 },
  });
  const p1 = g.addOrganic({
    parentId: bPos.nodeId,
    x: cx + 520,
    y: cy - 260,
    text: 'Local-First Privacy',
    color: '#0088ce',
    order: 0,
    pinned: true,
  });
  g.addOrganic({
    parentId: p1.nodeId,
    x: cx + 730,
    y: cy - 290,
    text: 'Zero Cloud Lock-in',
    color: '#0088ce',
    order: 0,
  });
  g.addOrganic({
    parentId: p1.nodeId,
    x: cx + 730,
    y: cy - 230,
    text: 'Instant Offline IndexedDB',
    color: '#0088ce',
    order: 1,
  });
  g.addBox({
    parentId: bPos.nodeId,
    x: cx + 530,
    y: cy - 150,
    text: 'Legacy .imx Rescue',
    color: '#0088ce',
    fillColor: '#e0f2fe',
    order: 1,
  });

  // Ветка 2 (вправо-вниз)
  const bEng = g.addOrganic({
    parentId: root,
    x: cx + 270,
    y: cy + 175,
    text: '2. Engineering Quality',
    color: '#00af3f',
    bold: true,
    order: 1,
  });
  for (const [idx, label] of [
    'Organic Bezier Geometry',
    'E2EE WebRTC + Yjs Sync',
    'Automated Vitest Suite',
    'GitHub Pages Static CI',
  ].entries()) {
    g.addOrganic({
      parentId: bEng.nodeId,
      x: cx + 520,
      y: cy + 85 + idx * 60,
      text: label,
      color: '#00af3f',
      order: idx,
    });
  }

  // Ветка 3 (влево-вниз)
  const bCom = g.addOrganic({
    parentId: root,
    x: cx - 270,
    y: cy + 175,
    text: '3. Community Channels',
    color: '#ff6e00',
    bold: true,
    order: 2,
  });
  for (const [idx, label] of [
    'Show HN Announcement',
    'r/selfhosted & r/PKMS',
    'Interactive Live Demo',
    'Contributor Guide',
  ].entries()) {
    g.addOrganic({
      parentId: bCom.nodeId,
      x: cx - 520,
      y: cy + 85 + idx * 60,
      text: label,
      color: '#ff6e00',
      order: idx,
    });
  }

  // Ветка 4 (влево-вверх)
  const bDocs = g.addBox({
    parentId: root,
    x: cx - 280,
    y: cy - 185,
    text: '4. Release Checklist',
    color: '#c50084',
    fillColor: '#fce7f3',
    order: 3,
  });
  g.addBox({
    parentId: bDocs.nodeId,
    x: cx - 535,
    y: cy - 255,
    text: 'MIT License & Notice',
    color: '#c50084',
    fillColor: '#fce7f3',
    order: 0,
  });
  for (const [idx, label] of [
    'Bilingual EN / RU Docs',
    'Docker Self-Host Image',
    'Clean Synthetic Fixtures',
    'Semantic v0.1.0 Tag',
  ].entries()) {
    g.addOrganic({
      parentId: bDocs.nodeId,
      x: cx - 530,
      y: cy - 175 + idx * 54,
      text: label,
      color: '#c50084',
      order: idx + 1,
    });
  }

  return g.toArchiveBytes({
    metaXml: buildMapMetaXml({ title: 'Open-Source Product Launch', version: '11.0.0' }),
    appMetaXml: buildMapAppMetaXml({ zoom: 0.95, organic: 0.3 }),
  });
}

// 2. System_Architecture_MultiMap_v10.imx (v10.0.0 — 2 Centrals MultiMaps, 24 Organic, 6 Box, 6 PNGs >45KB, custom Bezier, WEB+FILE links)
function createSystemArchitectureMultiMapV10() {
  const g = new ImxGraphBuilder();

  // 6 бинарных PNG ассетов (1 обложка центра + 5 картинок на ветках; один шумный 112x112 > 42 КБ для P2P 32KB-чанков!)
  g.addAsset('900100', generateValidPng(112, 112, [2, 132, 199], true));
  g.addAsset('900101', generateValidPng(72, 48, [16, 185, 129], false));
  g.addAsset('900102', generateValidPng(72, 48, [245, 158, 11], false));
  g.addAsset('900103', generateValidPng(72, 48, [139, 92, 246], false));
  g.addAsset('900104', generateValidPng(72, 48, [236, 72, 153], false));
  g.addAsset('900105', generateValidPng(72, 48, [59, 130, 246], false));

  const c1x = 2600;
  const c1y = 1600;
  const root1 = g.addCentral({
    x: c1x,
    y: c1y,
    text: 'Local-First Core',
    order: 0,
    imageAssetId: '900100',
    links: [{ url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API', kind: 'WEB' }],
  });

  const quadrantSpecs = [
    {
      title: 'Canvas Geometry',
      color: '#0088ce',
      fill: '#e0f2fe',
      dx: 270,
      dy: -195,
      cp: [
        { t: 0.26, offset: 22.5 },
        { t: 0.58, offset: 18.0 },
      ],
      imgId: '900101',
      url: 'https://www.w3.org/TR/SVG2/',
      items: ['Tapered Bezier Polygons', 'Organic Text Guides', 'Cloud Subtree Hulls', '9 Semantic Box Shapes'],
    },
    {
      title: 'State & History',
      color: '#00af3f',
      fill: '#dcfce7',
      dx: 270,
      dy: 195,
      cp: [
        { t: 0.3, offset: -19.5 },
        { t: 0.62, offset: -15.0 },
      ],
      imgId: '900102',
      url: 'https://immerjs.github.io/immer/',
      items: ['TanStack Reactive Store', 'Immer Inverse Patches', '150-Step Undo / Redo', 'Drag Transactions'],
    },
    {
      title: 'Archive Codecs',
      color: '#ff6e00',
      fill: '#ffedd5',
      dx: -270,
      dy: 195,
      imgId: '900103',
      url: 'file:///docs/imx-format-specification.md',
      linkKind: 'FILE',
      items: ['.imx v7-v11 ZIP Parser', 'Native .omx Bundle', 'Standalone Vector SVG', 'HiDPI 2x PNG & OPML'],
    },
    {
      title: 'Workspace Views',
      color: '#6e2585',
      fill: '#f3e8ff',
      dx: -270,
      dy: -195,
      imgId: '900104',
      url: 'https://tanstack.com/router',
      items: ['Classic Organic Map', 'Compact Speed Pills', '360 Radial Sunburst', 'Fast Capture Bubbles'],
    },
  ];

  quadrantSpecs.forEach((q, qIdx) => {
    const signX = Math.sign(q.dx);
    const branch = g.addOrganic({
      parentId: root1,
      x: c1x + q.dx,
      y: c1y + q.dy,
      text: q.title,
      color: q.color,
      bold: true,
      order: qIdx,
      controlPoints: q.cp,
      links: [{ url: q.url, kind: q.linkKind || 'WEB' }],
    });
    g.addAttachedImage({
      parentRef: branch.edgeId,
      assetId: q.imgId,
      width: 108,
      height: 72,
      offsetX: 0,
      offsetY: -58,
    });

    q.items.forEach((itemText, idx) => {
      if (idx === 0) {
        g.addBox({
          parentId: branch.nodeId,
          x: c1x + q.dx + signX * 245,
          y: c1y + q.dy - 84 + idx * 56,
          text: itemText,
          color: q.color,
          fillColor: q.fill,
          order: idx,
        });
      } else {
        g.addOrganic({
          parentId: branch.nodeId,
          x: c1x + q.dx + signX * 240,
          y: c1y + q.dy - 84 + idx * 56,
          text: itemText,
          color: q.color,
          order: idx,
        });
      }
    });
  });

  // Второй корень MultiMaps — P2P Collaboration Mesh
  const c2x = 4150;
  const c2y = 1600;
  const root2 = g.addCentral({
    x: c2x,
    y: c2y,
    text: 'P2P E2EE Mesh',
    order: 1,
    links: [{ url: 'https://docs.yjs.dev/', kind: 'WEB' }],
  });

  const p2pLeft = g.addBox({
    parentId: root2,
    x: c2x - 260,
    y: c2y - 90,
    text: 'Yjs CRDT Bridge',
    color: '#2526a9',
    fillColor: '#e0e7ff',
    order: 0,
    links: [{ url: 'file:///docs/p2p-webrtc-collaboration-spec.md', kind: 'FILE' }],
  });
  g.addAttachedImage({
    parentRef: p2pLeft.nodeId,
    assetId: '900105',
    width: 108,
    height: 72,
    offsetX: 0,
    offsetY: -62,
  });
  for (const [i, lbl] of [
    'Per-Field Conflict-Free Merge',
    'Isolated Per-User UndoManager',
    '32 KB Chunked Asset Stream',
  ].entries()) {
    g.addOrganic({
      parentId: p2pLeft.nodeId,
      x: c2x - 510,
      y: c2y - 150 + i * 60,
      text: lbl,
      color: '#2526a9',
      order: i,
    });
  }

  const p2pRight = g.addBox({
    parentId: root2,
    x: c2x + 260,
    y: c2y + 80,
    text: 'WebCrypto Transport',
    color: '#d0103a',
    fillColor: '#ffe4e6',
    order: 1,
    links: [{ url: 'https://www.w3.org/TR/WebCryptoAPI/', kind: 'WEB' }],
  });
  for (const [i, lbl] of [
    'AES-GCM-256 Key in #hash',
    'Direct WebRTC DataChannel',
    'Serverless Nostr Fallback',
    'Live Peer Cursors & Follow',
    'Optional Corporate TURN',
  ].entries()) {
    g.addOrganic({
      parentId: p2pRight.nodeId,
      x: c2x + 515,
      y: c2y - 40 + i * 56,
      text: lbl,
      color: '#d0103a',
      order: i,
    });
  }

  return g.toArchiveBytes({
    metaXml: buildMapMetaXml({ title: 'System Architecture (MultiMaps)', version: '10.0.0' }),
    appMetaXml: buildMapAppMetaXml({ zoom: 0.85, organic: 0.25 }),
  });
}

// 3. Research_Notes_v7.imx (v7.0.0 — controlPointsVisible="true", collapsedBranch="1", 6 HTML Notes, Cognitive Architecture flip test)
function createResearchNotesV7() {
  const g = new ImxGraphBuilder();
  g.addAsset('700200', generateValidPng(32, 32, [99, 102, 241], false));

  const cx = 3000;
  const cy = 1900;
  const root = g.addCentral({
    x: cx,
    y: cy,
    text: 'Cognitive Systems Research',
    notesHtml: '<p><strong>Synthesis Map</strong> — structured literature review and hypotheses.</p>',
  });
  // Скрытый скетч (visible="0") — проверяем, что парсер его игнорирует
  g.addHiddenSketch(root, '700200');

  // Ветка справа с 3 дочерними ветками вправо (используется для автотеста зеркального разворота поддерева при переносе через центр!)
  const cogArch = g.addOrganic({
    parentId: root,
    x: cx + 265,
    y: cy - 150,
    text: 'Cognitive Architecture',
    color: '#0088ce',
    bold: true,
    order: 0,
    notesHtml: '<p>Dual-process reasoning and working memory constraints.</p>',
  });
  for (const [idx, lbl] of ['Working Memory Buffers', 'Mental Models & Schemas', 'Analogical Transfer'].entries()) {
    g.addOrganic({
      parentId: cogArch.nodeId,
      x: cx + 520,
      y: cy - 215 + idx * 62,
      text: lbl,
      color: '#0088ce',
      order: idx,
      notesHtml: idx === 0 ? '<p>Chunking reduces intrinsic cognitive load during synthesis.</p>' : undefined,
    });
  }

  // Свёрнутая ветка справа-снизу (collapsedBranch="1")
  const archiveBranch = g.addOrganic({
    parentId: root,
    x: cx + 265,
    y: cy + 155,
    text: 'Archived Experiments',
    color: '#00af3f',
    bold: true,
    collapsed: true,
    order: 1,
    notesHtml: '<p>Collapsed historical baseline trials (expand to inspect).</p>',
  });
  for (const [idx, lbl] of ['Pilot Cohort A (2024)', 'Pilot Cohort B (2025)', 'Eye-Tracking Heatmap'].entries()) {
    g.addOrganic({
      parentId: archiveBranch.nodeId,
      x: cx + 515,
      y: cy + 100 + idx * 56,
      text: lbl,
      color: '#00af3f',
      order: idx,
    });
  }

  // Ветка слева-сверху (с Box-цитатами и HTMLLabel fallback)
  const litBranch = g.addOrganic({
    parentId: root,
    x: cx - 265,
    y: cy - 140,
    text: 'Spatial Hypertext',
    color: '#c50084',
    bold: true,
    order: 2,
    notesHtml: '<p>Spatial arrangement encodes emergent structure before formal taxonomy.</p>',
  });
  g.addBox({
    parentId: litBranch.nodeId,
    x: cx - 530,
    y: cy - 205,
    text: 'Visual proximity lowers recall latency',
    color: '#c50084',
    fillColor: '#fce7f3',
    order: 0,
  });
  g.addBox({
    parentId: litBranch.nodeId,
    x: cx - 530,
    y: cy - 125,
    text: 'Color-coded radiant hierarchy',
    color: '#c50084',
    fillColor: '#fce7f3',
    order: 1,
  });
  g.addOrganic({
    parentId: litBranch.nodeId,
    x: cx - 520,
    y: cy - 55,
    text: 'HTMLLabel Legacy Node',
    color: '#c50084',
    order: 2,
    htmlLabelOnly: true,
  });

  // Ветка слева-снизу
  const synthBranch = g.addOrganic({
    parentId: root,
    x: cx - 265,
    y: cy + 155,
    text: 'Field Observations',
    color: '#ff6e00',
    bold: true,
    order: 3,
    notesHtml: '<p>Rapid bubble capture followed by organic layout structuring.</p>',
  });
  g.addBox({
    parentId: synthBranch.nodeId,
    x: cx - 530,
    y: cy + 115,
    text: 'Divergent -> Convergent Loop',
    color: '#ff6e00',
    fillColor: '#ffedd5',
    order: 0,
  });
  g.addOrganic({
    parentId: synthBranch.nodeId,
    x: cx - 520,
    y: cy + 185,
    text: 'Cross-Branch Synthesis Links',
    color: '#ff6e00',
    order: 1,
  });
  g.addOrganic({
    parentId: synthBranch.nodeId,
    x: cx - 520,
    y: cy + 240,
    text: 'Peer Review Sessions',
    color: '#ff6e00',
    order: 2,
  });

  return g.toArchiveBytes({
    metaXml: buildMapMetaXml({
      title: 'Cognitive Systems Research',
      version: '7.0.0',
      controlPointsVisible: true,
    }),
    appMetaXml: buildMapAppMetaXml({ zoom: 1.0, organic: 0.2 }),
  });
}

mkdirSync(OUT_DIR, { recursive: true });

const demos = [
  ['Product_Launch_v11.imx', createProductLaunchV11()],
  ['System_Architecture_MultiMap_v10.imx', createSystemArchitectureMultiMapV10()],
  ['Research_Notes_v7.imx', createResearchNotesV7()],
];

for (const [name, bytes] of demos) {
  const fullPath = resolve(OUT_DIR, name);
  writeFileSync(fullPath, bytes);
  console.log(`Generated ${name} (${(bytes.byteLength / 1024).toFixed(1)} KB)`);
}
