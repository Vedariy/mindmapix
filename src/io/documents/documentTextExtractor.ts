// SPDX-License-Identifier: MIT

import { inflateSync, unzipSync, unzlibSync } from 'fflate';

export type ExtractedDocumentFormat = 'markdown' | 'text' | 'docx' | 'pdf' | 'unsupported';

export interface ExtractedDocumentText {
  format: ExtractedDocumentFormat;
  plainText: string;
  charCount: number;
  hasTextLayer: boolean;
}

const PLAIN_TEXT_EXTENSIONS = new Set([
  'txt',
  'log',
  'json',
  'csv',
  'tsv',
  'xml',
  'yaml',
  'yml',
  'ini',
  'js',
  'ts',
  'tsx',
  'jsx',
  'css',
  'html',
  'sql',
  'sh',
  'py',
  'mmd',
  'mermaid',
]);

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

function extractDocxXmlPlainText(bytes: Uint8Array): string {
  try {
    const archive = unzipSync(bytes);
    const docXmlBytes = archive['word/document.xml'];
    if (!docXmlBytes) return '';
    const xml = new TextDecoder('utf-8', { fatal: false }).decode(docXmlBytes);

    const paragraphs: string[] = [];
    const pRegex = /<(?:w:)?p\b[^>]*>([\s\S]*?)<\/(?:w:)?p>/g;
    let pMatch: RegExpExecArray | null;
    while ((pMatch = pRegex.exec(xml)) !== null) {
      const pBody = pMatch[1]!;
      const parts: string[] = [];
      const tokenRegex =
        /<(?:w:)?t\b[^>]*>([\s\S]*?)<\/(?:w:)?t>|<(?:w:)?(tab|br|cr)\b[^>]*\/?>/g;
      let tok: RegExpExecArray | null;
      while ((tok = tokenRegex.exec(pBody)) !== null) {
        if (tok[1] !== undefined) {
          parts.push(decodeXmlEntities(tok[1]));
        } else if (tok[2] === 'tab') {
          parts.push('\t');
        } else {
          parts.push('\n');
        }
      }
      const line = parts.join('').replace(/[ \t]+/g, ' ').trim();
      if (line) {
        paragraphs.push(line);
      }
    }
    return paragraphs.join('\n\n');
  } catch {
    return '';
  }
}

function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (!next) break;
    i += 1;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next >= '0' && next <= '7') {
      let oct = next;
      if (raw[i + 1] && raw[i + 1]! >= '0' && raw[i + 1]! <= '7') {
        oct += raw[i + 1]!;
        i += 1;
        if (raw[i + 1] && raw[i + 1]! >= '0' && raw[i + 1]! <= '7') {
          oct += raw[i + 1]!;
          i += 1;
        }
      }
      out += String.fromCharCode(Number.parseInt(oct, 8));
    } else {
      out += next;
    }
  }
  return out;
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 2) {
    const code = Number.parseInt(clean, 16);
    return Number.isNaN(code) || code === 0 ? '' : String.fromCharCode(code);
  }
  let out = '';
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = Number.parseInt(clean.slice(i, i + 4), 16);
    if (!Number.isNaN(code) && code > 0) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

/**
 * Разбирает секции `beginbfchar`/`endbfchar` и `beginbfrange`/`endbfrange` из PDF `/ToUnicode` CMap.
 * Позволяет извлекать чистую кириллицу и современные Type0/CIDFont PDF без сторонних воркеров.
 */
export function parsePdfToUnicodeCMap(cmapText: string, target: Map<string, string>): void {
  const bfcharBlocks = cmapText.match(/beginbfchar[\s\S]*?endbfchar/g) ?? [];
  for (const block of bfcharBlocks) {
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(block)) !== null) {
      const src = m[1]!.toUpperCase();
      const dst = decodeUtf16BeHex(m[2]!);
      if (dst) target.set(src, dst);
    }
  }

  const bfrangeBlocks = cmapText.match(/beginbfrange[\s\S]*?endbfrange/g) ?? [];
  for (const block of bfrangeBlocks) {
    const rangeRegex =
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
    let m: RegExpExecArray | null;
    while ((m = rangeRegex.exec(block)) !== null) {
      const startHex = m[1]!.toUpperCase();
      const endHex = m[2]!.toUpperCase();
      const width = startHex.length;
      const startCode = Number.parseInt(startHex, 16);
      const endCode = Number.parseInt(endHex, 16);
      if (Number.isNaN(startCode) || Number.isNaN(endCode) || endCode < startCode) continue;
      // Защита от аномально больших диапазонов
      const count = Math.min(endCode - startCode + 1, 2048);

      if (m[3] !== undefined) {
        const baseDstHex = m[3]!;
        const baseCode = Number.parseInt(baseDstHex, 16);
        if (Number.isNaN(baseCode)) continue;
        for (let offset = 0; offset < count; offset += 1) {
          const srcKey = (startCode + offset).toString(16).toUpperCase().padStart(width, '0');
          const dstCode = baseCode + offset;
          if (dstCode > 0 && dstCode <= 0x10ffff) {
            target.set(srcKey, String.fromCodePoint(dstCode));
          }
        }
      } else if (m[4] !== undefined) {
        const items = m[4].match(/<([0-9A-Fa-f]+)>/g) ?? [];
        for (let offset = 0; offset < Math.min(count, items.length); offset += 1) {
          const srcKey = (startCode + offset).toString(16).toUpperCase().padStart(width, '0');
          const dst = decodeUtf16BeHex(items[offset]!.slice(1, -1));
          if (dst) target.set(srcKey, dst);
        }
      }
    }
  }
}

function decodePdfHexString(hexRaw: string, toUnicodeMap?: Map<string, string>): string {
  const clean = hexRaw.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = (clean.length % 2 === 1 ? `${clean}0` : clean).toUpperCase();
  if (padded.startsWith('FEFF') && padded.length >= 8) {
    return decodeUtf16BeHex(padded.slice(4));
  }
  if (toUnicodeMap && toUnicodeMap.size > 0) {
    // Сначала пробуем 2-байтовые (4 hex) глиф-коды (CIDFont / Type0), затем 1-байтовые (2 hex)
    if (padded.length % 4 === 0) {
      let mapped = '';
      let hits = 0;
      const chunks = padded.length / 4;
      for (let i = 0; i < padded.length; i += 4) {
        const key4 = padded.slice(i, i + 4);
        const val = toUnicodeMap.get(key4);
        if (val !== undefined) {
          mapped += val;
          hits += 1;
        }
      }
      if (hits > 0 && hits * 2 >= chunks) {
        return mapped;
      }
    }
    let mapped1 = '';
    let hits1 = 0;
    const chunks1 = padded.length / 2;
    for (let i = 0; i < padded.length; i += 2) {
      const key2 = padded.slice(i, i + 2);
      const val = toUnicodeMap.get(key2);
      if (val !== undefined) {
        mapped1 += val;
        hits1 += 1;
      }
    }
    if (hits1 > 0 && hits1 * 2 >= chunks1) {
      return mapped1;
    }
  }
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function extractTextOperatorsFromPdfContent(
  contentLatin1: string,
  toUnicodeMap?: Map<string, string>,
): string[] {
  const fragments: string[] = [];
  const btRegex = /\bBT\b([\s\S]*?)\bET\b/g;
  let btMatch: RegExpExecArray | null;

  const collectFromBlock = (block: string) => {
    const lineParts: string[] = [];
    const opRegex =
      /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*Tj|\[([\s\S]*?)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = opRegex.exec(block)) !== null) {
      const full = m[0]!;
      if (m[1] !== undefined) {
        const decoded = decodePdfHexString(m[1], toUnicodeMap);
        if (decoded.trim()) lineParts.push(decoded);
      } else if (m[2] !== undefined) {
        const arrayBody = m[2];
        const itemRegex = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>/g;
        let item: RegExpExecArray | null;
        let word = '';
        while ((item = itemRegex.exec(arrayBody)) !== null) {
          if (item[1] !== undefined) {
            word += decodePdfLiteralString(item[1]);
          } else if (item[2] !== undefined) {
            word += decodePdfHexString(item[2], toUnicodeMap);
          }
        }
        if (word.trim()) lineParts.push(word);
      } else {
        const closeIdx = full.lastIndexOf(')');
        if (closeIdx > 0) {
          const decoded = decodePdfLiteralString(full.slice(1, closeIdx));
          if (decoded.trim()) lineParts.push(decoded);
        }
      }
    }
    const joined = lineParts.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) fragments.push(joined);
  };

  while ((btMatch = btRegex.exec(contentLatin1)) !== null) {
    collectFromBlock(btMatch[1]!);
  }
  return fragments;
}

function tryDecompressFlateStream(rawStream: Uint8Array): Uint8Array | null {
  try {
    return unzlibSync(rawStream);
  } catch {
    try {
      return inflateSync(rawStream);
    } catch {
      return null;
    }
  }
}

function extractPdfPlainText(bytes: Uint8Array): string {
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const contentStreams: string[] = [];
  const toUnicodeMap = new Map<string, string>();

  let searchPos = 0;
  while (searchPos < latin1.length) {
    const streamKeyIdx = latin1.indexOf('stream', searchPos);
    if (streamKeyIdx < 0) break;

    // Убеждаемся, что это не 'endstream'
    if (streamKeyIdx >= 3 && latin1.slice(streamKeyIdx - 3, streamKeyIdx) === 'end') {
      searchPos = streamKeyIdx + 6;
      continue;
    }

    let dataStart = streamKeyIdx + 6;
    if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') {
      dataStart += 2;
    } else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') {
      dataStart += 1;
    } else {
      searchPos = streamKeyIdx + 6;
      continue;
    }

    const endStreamIdx = latin1.indexOf('endstream', dataStart);
    if (endStreamIdx < 0) break;

    let dataEnd = endStreamIdx;
    if (latin1[dataEnd - 2] === '\r' && latin1[dataEnd - 1] === '\n') {
      dataEnd -= 2;
    } else if (latin1[dataEnd - 1] === '\n' || latin1[dataEnd - 1] === '\r') {
      dataEnd -= 1;
    }

    const dictHeader = latin1.slice(Math.max(0, streamKeyIdx - 260), streamKeyIdx);
    const isImageStream = /\/Subtype\s*\/Image\b|\/DCTDecode\b/.test(dictHeader);
    if (!isImageStream && dataEnd > dataStart) {
      const rawSlice = bytes.subarray(dataStart, dataEnd);
      const isFlate = /\/FlateDecode\b/.test(dictHeader);
      const decodedBytes = isFlate ? tryDecompressFlateStream(rawSlice) : rawSlice;
      if (decodedBytes && decodedBytes.byteLength > 0) {
        const streamText = new TextDecoder('latin1').decode(decodedBytes);
        if (streamText.includes('beginbfchar') || streamText.includes('beginbfrange')) {
          parsePdfToUnicodeCMap(streamText, toUnicodeMap);
        }
        if (streamText.includes('BT') && streamText.includes('ET')) {
          contentStreams.push(streamText);
        }
      }
    }

    searchPos = endStreamIdx + 9;
  }

  const collected: string[] = [];
  for (const streamText of contentStreams) {
    collected.push(...extractTextOperatorsFromPdfContent(streamText, toUnicodeMap));
  }
  return collected.join('\n').trim();
}

/**
 * Извлекает чистый текстовый слой из локальных байтов документа (`.md`, `.txt`, `.docx`, `.pdf`)
 * непосредственно в оперативной памяти клиента без отправки бинарных файлов по сети.
 */
export function extractDocumentPlainText(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  maxChars = 14_000,
): ExtractedDocumentText {
  const ext = getExtension(fileName);
  const lowerMime = (mimeType || '').toLowerCase();

  let format: ExtractedDocumentFormat = 'unsupported';
  let rawText = '';

  if (ext === 'md' || ext === 'markdown' || lowerMime.includes('markdown')) {
    format = 'markdown';
    rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } else if (
    ext === 'docx' ||
    ext === 'docs' ||
    lowerMime.includes('wordprocessingml')
  ) {
    format = 'docx';
    rawText = extractDocxXmlPlainText(bytes);
  } else if (ext === 'pdf' || lowerMime === 'application/pdf') {
    format = 'pdf';
    rawText = extractPdfPlainText(bytes);
  } else if (PLAIN_TEXT_EXTENSIONS.has(ext) || lowerMime.startsWith('text/')) {
    format = 'text';
    rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  const normalized = rawText
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const clipped =
    normalized.length > maxChars
      ? `${normalized.slice(0, maxChars - 1).trimEnd()}…`
      : normalized;

  return {
    format,
    plainText: clipped,
    charCount: normalized.length,
    hasTextLayer: clipped.length >= 4,
  };
}
