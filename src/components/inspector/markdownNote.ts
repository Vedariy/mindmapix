// SPDX-License-Identifier: MIT
import DOMPurify from 'dompurify';

export function markdownSource(html = '') {
  if (!/<[a-z][^>]*>/i.test(html)) return html;
  if (html.startsWith('<pre data-md="">') && html.endsWith('</pre>')) {
    return html.slice('<pre data-md="">'.length, -6)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true });
  if (!fragment) return html;
  const read = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    const text = Array.from(node.childNodes, read).join('');
    switch (node.nodeName) {
      case 'BR': return '\n';
      case 'DIV':
      case 'P': return text === '\n' ? text : text + '\n';
      case 'LI': return '- ' + text + '\n';
      case 'STRONG':
      case 'B': return '**' + text + '**';
      case 'EM':
      case 'I': return '*' + text + '*';
      case 'CODE': return '`' + text + '`';
      case 'A': {
        const href = (node as Element).getAttribute('href');
        return href ? '[' + text + '](' + href + ')' : text;
      }
      default: return text;
    }
  };
  return read(fragment).replace(/\n$/, '').replace(/\u00a0/g, ' ');
}

export function markdownNoteHtml(source: string) {
  if (!source) return '';
  const escaped = source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<pre data-md="">' + escaped + '</pre>';
}
