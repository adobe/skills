const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title']);

const AUTO_CLOSE_SIBLINGS = {
  li: new Set(['li']),
  dt: new Set(['dt', 'dd']),
  dd: new Set(['dt', 'dd']),
  p: new Set([
    'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset',
    'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr',
    'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul',
  ]),
  option: new Set(['option', 'optgroup']),
  tr: new Set(['tr']),
  td: new Set(['td', 'th']),
  th: new Set(['td', 'th']),
};

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D',
};

export function decodeHtmlEntities(input) {
  if (typeof input !== 'string' || !input.includes('&')) {
    return input || '';
  }
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : full;
  });
}

export function escapeHtmlAttribute(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function escapeHtmlText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function parseAttributes(rawAttributes) {
  const attributes = {};
  if (!rawAttributes || rawAttributes.trim() === '') {
    return attributes;
  }
  const attributePattern = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match = attributePattern.exec(rawAttributes);
  while (match !== null) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] ?? match[3] ?? match[4];
    attributes[name] = rawValue !== undefined ? decodeHtmlEntities(rawValue) : '';
    match = attributePattern.exec(rawAttributes);
  }
  return attributes;
}

function findRawTextClose(html, startIndex, tagName) {
  const closePattern = new RegExp(`</${tagName}\\s*>`, 'gi');
  closePattern.lastIndex = startIndex;
  const match = closePattern.exec(html);
  if (match === null) {
    return { content: html.slice(startIndex), nextIndex: html.length };
  }
  return {
    content: html.slice(startIndex, match.index),
    nextIndex: match.index + match[0].length,
  };
}

function autoCloseIfNeeded(stack, incomingTag) {
  while (stack.length > 1) {
    const top = stack[stack.length - 1];
    const closers = AUTO_CLOSE_SIBLINGS[top.tag];
    if (!closers || !closers.has(incomingTag)) {
      break;
    }
    stack.pop();
  }
}

function closeMatchingTag(stack, closingTag) {
  for (let index = stack.length - 1; index >= 1; index -= 1) {
    if (stack[index].tag === closingTag) {
      stack.length = index;
      return;
    }
  }
}

function readTagEnd(html, startIndex) {
  let quoteCharacter;
  for (let index = startIndex; index < html.length; index += 1) {
    const character = html[index];
    if (quoteCharacter !== undefined) {
      if (character === quoteCharacter) {
        quoteCharacter = undefined;
      }
      continue;
    }
    if (character === '"' || character === '\'') {
      quoteCharacter = character;
    } else if (character === '>') {
      return index;
    }
  }
  return html.length;
}

function pushTextNode(parent, rawText, shouldDecode = true) {
  if (!rawText) {
    return;
  }
  const value = shouldDecode ? decodeHtmlEntities(rawText) : rawText;
  if (value.length > 0) {
    parent.children.push({ type: 'text', value, parent });
  }
}

export class HtmlParser {
  parse(html) {
    const source = typeof html === 'string' ? html : '';
    const root = { type: 'document', children: [] };
    const stack = [root];
    let index = 0;

    while (index < source.length) {
      const lessThanIndex = source.indexOf('<', index);
      if (lessThanIndex === -1) {
        pushTextNode(stack[stack.length - 1], source.slice(index));
        break;
      }
      if (lessThanIndex > index) {
        pushTextNode(stack[stack.length - 1], source.slice(index, lessThanIndex));
      }

      if (source.startsWith('<!--', lessThanIndex)) {
        const endComment = source.indexOf('-->', lessThanIndex + 4);
        index = endComment === -1 ? source.length : endComment + 3;
        continue;
      }

      if (source.startsWith('<!', lessThanIndex) || source.startsWith('<?', lessThanIndex)) {
        const endDeclaration = source.indexOf('>', lessThanIndex + 2);
        index = endDeclaration === -1 ? source.length : endDeclaration + 1;
        continue;
      }

      const greaterThanIndex = readTagEnd(source, lessThanIndex + 1);
      const rawTagText = source.slice(lessThanIndex + 1, greaterThanIndex).trim();
      index = greaterThanIndex + 1;

      if (rawTagText === '') {
        continue;
      }

      if (rawTagText.startsWith('/')) {
        const closingTag = rawTagText.slice(1).trim().split(/\s+/)[0].toLowerCase();
        closeMatchingTag(stack, closingTag);
        continue;
      }

      const selfClosing = rawTagText.endsWith('/');
      const tagBody = selfClosing ? rawTagText.slice(0, -1).trim() : rawTagText;
      const tagMatch = /^([a-zA-Z][a-zA-Z0-9:-]*)(?:\s+([\s\S]*))?$/.exec(tagBody);
      if (tagMatch === null) {
        pushTextNode(stack[stack.length - 1], `<${rawTagText}>`);
        continue;
      }

      const tag = tagMatch[1].toLowerCase();
      const attrs = parseAttributes(tagMatch[2]);
      autoCloseIfNeeded(stack, tag);

      const parent = stack[stack.length - 1];
      const element = { type: 'element', tag, attrs, children: [], parent };
      parent.children.push(element);

      if (VOID_ELEMENTS.has(tag) || selfClosing) {
        continue;
      }

      if (RAW_TEXT_ELEMENTS.has(tag)) {
        const raw = findRawTextClose(source, index, tag);
        pushTextNode(element, raw.content, false);
        index = raw.nextIndex;
        continue;
      }

      stack.push(element);
    }

    return root;
  }
}

const defaultHtmlParser = new HtmlParser();

export function parseHtml(html) {
  return defaultHtmlParser.parse(html);
}

export function getAttr(node, name) {
  if (!node || node.type !== 'element' || !node.attrs) {
    return undefined;
  }
  const key = String(name).toLowerCase();
  return Object.prototype.hasOwnProperty.call(node.attrs, key) ? node.attrs[key] : undefined;
}

export function getClasses(node) {
  const rawClassList = getAttr(node, 'class');
  if (!rawClassList) {
    return [];
  }
  return rawClassList.split(/\s+/).filter(Boolean);
}

export function textContent(node) {
  if (!node) {
    return '';
  }
  const parts = [];
  const walk = (current) => {
    if (current.type === 'text') {
      parts.push(current.value);
      return;
    }
    if (current.type === 'element' && (current.tag === 'script' || current.tag === 'style')) {
      return;
    }
    for (const child of current.children || []) {
      walk(child);
    }
  };
  walk(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function findAll(node, predicate) {
  const matches = [];
  if (!node) {
    return matches;
  }
  const walk = (current) => {
    if (current.type === 'element' && predicate(current)) {
      matches.push(current);
    }
    for (const child of current.children || []) {
      walk(child);
    }
  };
  walk(node);
  return matches;
}

export function findFirst(node, predicate) {
  if (!node) {
    return undefined;
  }
  const queue = [...(node.children || [])];
  if (node.type === 'element' && predicate(node)) {
    return node;
  }
  while (queue.length > 0) {
    const current = queue.shift();
    if (current.type === 'element') {
      if (predicate(current)) {
        return current;
      }
      for (const child of current.children) {
        queue.push(child);
      }
    }
  }
  return undefined;
}

export function findByTag(node, tagName) {
  const lowerTagName = String(tagName).toLowerCase();
  return findAll(node, (element) => element.tag === lowerTagName);
}

export function outerHtml(node) {
  if (!node) {
    return '';
  }
  if (node.type === 'text') {
    return escapeHtmlText(node.value);
  }
  if (node.type === 'document') {
    return node.children.map((child) => outerHtml(child)).join('');
  }
  const attributePairs = Object.entries(node.attrs || {})
    .map(([attributeName, attributeValue]) => (attributeValue === '' ? attributeName : `${attributeName}="${escapeHtmlAttribute(attributeValue)}"`));
  const openTag = attributePairs.length > 0 ? `<${node.tag} ${attributePairs.join(' ')}>` : `<${node.tag}>`;
  if (VOID_ELEMENTS.has(node.tag)) {
    return openTag;
  }
  const children = RAW_TEXT_ELEMENTS.has(node.tag)
    ? node.children.map((child) => (child.type === 'text' ? child.value : '')).join('')
    : node.children.map((child) => outerHtml(child)).join('');
  return `${openTag}${children}</${node.tag}>`;
}

export function innerHtml(node) {
  if (!node || !node.children) {
    return '';
  }
  return node.children.map((child) => outerHtml(child)).join('');
}

export function domPathOf(node) {
  const segments = [];
  let current = node;
  while (current && current.type === 'element') {
    const classes = getClasses(current);
    const parent = current.parent;
    const sameTagSiblings = parent && parent.children
      ? parent.children.filter((child) => child.type === 'element' && child.tag === current.tag)
      : [];
    let segment = current.tag;
    if (classes.length > 0) {
      segment += `.${classes[0]}`;
    } else if (sameTagSiblings.length > 1) {
      const position = sameTagSiblings.indexOf(current) + 1;
      segment += `:nth-of-type(${position})`;
    }
    segments.unshift(segment);
    if (current.tag === 'main' || current.tag === 'body') {
      break;
    }
    current = parent;
  }
  return segments.join(' > ');
}
