import {
  domPathOf,
  escapeHtmlAttribute,
  escapeHtmlText,
  findFirst,
  getAttr,
  parseHtml,
  textContent,
} from '../../core/html-parser.mjs';
import { FILE_EXTENSION_PATTERN, normalizeIsoDate } from '../../core/value-patterns.mjs';

const INTERACTIVE_WIDGET_TAGS = new Set(['iframe', 'canvas', 'form', 'embed', 'object']);
const RICH_TEXT_BLOCK_TAGS = new Set(['p', 'ul', 'ol', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre']);
const INLINE_PHRASING_TAGS = new Set([
  'a', 'strong', 'b', 'em', 'i', 'code', 'span', 'u', 's', 'sub', 'sup', 'br',
  'mark', 'small', 'abbr', 'cite', 'q', 'time',
]);
const VOID_RICH_TEXT_TAGS = new Set(['br', 'hr']);
const STRIPPED_TAGS = new Set(['script', 'style', 'noscript']);

const MAX_LOSS_SUMMARY_LENGTH = 120;
const BODY_MODES = Object.freeze({
  RICH_TEXT: 'rich-text',
  SECTIONS: 'sections',
});
const TOKEN_KINDS = Object.freeze({
  HTML: 'html',
  IMAGE: 'image',
  FILE: 'file',
});
const LOSS_KINDS = Object.freeze({
  TABLE: 'table',
  INTERACTIVE_WIDGET: 'interactive-widget',
});

export class RichTextSanitizer {
  serializeNode(node) {
    if (!node) {
      return '';
    }
    if (node.type === 'text') {
      return escapeHtmlText(node.value);
    }
    if (node.type === 'document') {
      return (node.children || []).map((child) => this.serializeNode(child)).join('');
    }
    if (STRIPPED_TAGS.has(node.tag)) {
      return '';
    }
    const attributes = this.allowlistedAttributes(node);
    const openTag = attributes.length > 0 ? `<${node.tag} ${attributes.join(' ')}>` : `<${node.tag}>`;
    if (VOID_RICH_TEXT_TAGS.has(node.tag)) {
      return openTag;
    }
    const inner = (node.children || []).map((child) => this.serializeNode(child)).join('');
    return `${openTag}${inner}</${node.tag}>`;
  }

  allowlistedAttributes(element) {
    if (element.tag !== 'a') {
      return [];
    }
    const pairs = [];
    const href = getAttr(element, 'href');
    const title = getAttr(element, 'title');
    if (href !== undefined && href.trim() !== '') {
      pairs.push(`href="${escapeHtmlAttribute(href.trim())}"`);
    }
    if (title !== undefined && title.trim() !== '') {
      pairs.push(`title="${escapeHtmlAttribute(title.trim())}"`);
    }
    return pairs;
  }

  sanitizeHtml(rawHtml) {
    return this.serializeNode(parseHtml(rawHtml));
  }
}

export class HtmlBodyConverter {
  constructor({ sanitizer = new RichTextSanitizer() } = {}) {
    this.sanitizer = sanitizer;
  }

  convert(bodyHtml) {
    if (typeof bodyHtml !== 'string' || bodyHtml.trim() === '') {
      return { mode: BODY_MODES.RICH_TEXT, value: '', losses: [] };
    }

    const document = parseHtml(bodyHtml);
    const tokens = [];
    const losses = [];
    this.collectTokens(document, tokens, losses);

    const hasMedia = tokens.some((token) => token.kind === TOKEN_KINDS.IMAGE || token.kind === TOKEN_KINDS.FILE);
    if (!hasMedia) {
      const value = tokens
        .filter((token) => token.kind === TOKEN_KINDS.HTML)
        .map((token) => token.html)
        .join('');
      return { mode: BODY_MODES.RICH_TEXT, value, losses };
    }

    const sections = this.groupIntoOrderedSections(tokens);
    return { mode: BODY_MODES.SECTIONS, sections, losses };
  }

  isInlinePhrasingNode(child, siblingCount) {
    if (child.type === 'text') {
      return true;
    }
    if (child.type !== 'element' || !INLINE_PHRASING_TAGS.has(child.tag)) {
      return false;
    }
    if (child.tag === 'a' && siblingCount === 1 && this.extractStandaloneFile(child) !== undefined) {
      return false;
    }
    const nestedDisallowed = findFirst(
      child,
      (element) => element.tag === 'table' || INTERACTIVE_WIDGET_TAGS.has(element.tag) || element.tag === 'img',
    );
    return nestedDisallowed === undefined;
  }

  flushInlineBuffer(inlineBuffer, tokens) {
    if (inlineBuffer.length === 0) {
      return;
    }
    const combined = inlineBuffer.join('').trim();
    inlineBuffer.length = 0;
    if (combined !== '') {
      tokens.push({ kind: TOKEN_KINDS.HTML, html: `<p>${combined}</p>` });
    }
  }

  collectTokens(node, tokens, losses) {
    const children = node.children || [];
    const inlineBuffer = [];

    for (const child of children) {
      if (this.isInlinePhrasingNode(child, children.length)) {
        if (child.type === 'text') {
          inlineBuffer.push(escapeHtmlText(child.value));
        } else {
          inlineBuffer.push(this.sanitizer.serializeNode(child));
        }
        continue;
      }

      this.flushInlineBuffer(inlineBuffer, tokens);

      if (child.type !== 'element' || STRIPPED_TAGS.has(child.tag)) {
        continue;
      }

      if (child.tag === 'table') {
        losses.push({
          kind: LOSS_KINDS.TABLE,
          tag: 'table',
          summary: textContent(child).slice(0, MAX_LOSS_SUMMARY_LENGTH),
          domPath: domPathOf(child),
        });
        continue;
      }

      if (INTERACTIVE_WIDGET_TAGS.has(child.tag)) {
        losses.push({
          kind: LOSS_KINDS.INTERACTIVE_WIDGET,
          tag: child.tag,
          summary: getAttr(child, 'src') || getAttr(child, 'title') || child.tag,
          domPath: domPathOf(child),
        });
        continue;
      }

      const image = this.extractStandaloneImage(child);
      if (image !== undefined) {
        tokens.push({ kind: TOKEN_KINDS.IMAGE, image });
        continue;
      }

      const file = this.extractStandaloneFile(child);
      if (file !== undefined) {
        tokens.push({ kind: TOKEN_KINDS.FILE, file });
        continue;
      }

      if (RICH_TEXT_BLOCK_TAGS.has(child.tag)) {
        const nestedLossOrMedia = findFirst(
          child,
          (element) => element.tag === 'table' || INTERACTIVE_WIDGET_TAGS.has(element.tag) || element.tag === 'img',
        );
        if (nestedLossOrMedia === undefined) {
          tokens.push({ kind: TOKEN_KINDS.HTML, html: this.sanitizer.serializeNode(child) });
          continue;
        }
      }

      this.collectTokens(child, tokens, losses);
    }

    this.flushInlineBuffer(inlineBuffer, tokens);
  }

  buildImageValue(imageElement) {
    const src = (getAttr(imageElement, 'src') || getAttr(imageElement, 'data-src') || '').trim();
    if (src === '') {
      return undefined;
    }
    const alt = (getAttr(imageElement, 'alt') || '').trim();
    const imageValue = { src };
    if (alt !== '') {
      imageValue.alt = alt;
    }
    return imageValue;
  }

  extractStandaloneImage(element) {
    if (element.tag === 'img') {
      return this.buildImageValue(element);
    }
    if (element.tag === 'figure' || element.tag === 'picture') {
      const imageElement = findFirst(element, (node) => node.tag === 'img');
      if (imageElement !== undefined) {
        return this.buildImageValue(imageElement);
      }
    }
    return undefined;
  }

  extractStandaloneFile(element) {
    const anchor = element.tag === 'a'
      ? element
      : (element.tag === 'p' && element.children.length === 1 && element.children[0].tag === 'a'
        ? element.children[0]
        : undefined);
    if (anchor === undefined) {
      return undefined;
    }
    const href = getAttr(anchor, 'href');
    if (href && FILE_EXTENSION_PATTERN.test(href)) {
      return { src: href };
    }
    return undefined;
  }

  groupIntoOrderedSections(tokens) {
    const sections = [];
    let current = { htmlParts: [], image: undefined, file: undefined };

    const flushCurrent = () => {
      const combinedText = current.htmlParts.join('').trim();
      if (combinedText === '' && current.image === undefined && current.file === undefined) {
        return;
      }
      const section = {};
      if (combinedText !== '') {
        section.text = combinedText;
      }
      if (current.image !== undefined) {
        section.image = current.image;
      }
      if (current.file !== undefined) {
        section.file = current.file;
      }
      sections.push(section);
      current = { htmlParts: [], image: undefined, file: undefined };
    };

    for (const token of tokens) {
      if (token.kind === TOKEN_KINDS.HTML) {
        if (current.image !== undefined || current.file !== undefined) {
          flushCurrent();
        }
        current.htmlParts.push(token.html);
      } else if (token.kind === TOKEN_KINDS.IMAGE) {
        if (current.image !== undefined) {
          flushCurrent();
        }
        current.image = token.image;
      } else if (token.kind === TOKEN_KINDS.FILE) {
        if (current.file !== undefined) {
          flushCurrent();
        }
        current.file = token.file;
      }
    }

    flushCurrent();
    return sections;
  }
}

function convertDefaultString(slot) {
  const text = slot.value !== undefined ? String(slot.value).trim() : '';
  return { value: text !== '' ? text : undefined, losses: [] };
}

function convertImage(slot) {
  const src = String(slot.src || slot.value || '').trim();
  if (src === '') {
    return { value: undefined, losses: [] };
  }
  const alt = String(slot.alt || '').trim();
  const imageValue = { src };
  if (alt !== '') {
    imageValue.alt = alt;
  }
  return { value: imageValue, losses: [] };
}

function convertFile(slot) {
  const src = String(slot.src || slot.value || '').trim();
  if (src === '') {
    return { value: undefined, losses: [] };
  }
  return { value: { src }, losses: [] };
}

function convertDate(slot) {
  const normalized = normalizeIsoDate(slot.datetime) || normalizeIsoDate(slot.value);
  return { value: normalized, losses: [] };
}

function convertUrl(slot) {
  const rawUrl = String(slot.href || slot.value || '').trim();
  return { value: rawUrl !== '' ? rawUrl : undefined, losses: [] };
}

function convertInteger(slot) {
  const parsed = Number.parseInt(String(slot.value), 10);
  return { value: Number.isFinite(parsed) ? parsed : undefined, losses: [] };
}

function convertNumber(slot) {
  const parsed = Number.parseFloat(String(slot.value));
  return { value: Number.isFinite(parsed) ? parsed : undefined, losses: [] };
}

function convertBoolean(slot) {
  const lowered = String(slot.value || '').trim().toLowerCase();
  if (lowered === 'true' || lowered === 'yes') {
    return { value: true, losses: [] };
  }
  if (lowered === 'false' || lowered === 'no') {
    return { value: false, losses: [] };
  }
  return { value: undefined, losses: [] };
}

function convertStringList(slot) {
  if (Array.isArray(slot.values)) {
    const cleaned = slot.values.map((entry) => String(entry || '').trim()).filter(Boolean);
    return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
  }
  if (Array.isArray(slot.value)) {
    const cleaned = slot.value.map((entry) => String(entry || '').trim()).filter(Boolean);
    return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
  }
  if (typeof slot.value === 'string') {
    const cleaned = slot.value
      .split(/[,|\n]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
  }
  return { value: undefined, losses: [] };
}

function convertObjectList(slot) {
  if (!Array.isArray(slot.value)) {
    return { value: undefined, losses: [] };
  }
  return { value: slot.value, losses: [] };
}

export class FieldConverterRegistry {
  constructor({ fallbackConverter = convertDefaultString } = {}) {
    this.converters = new Map();
    this.fallbackConverter = fallbackConverter;
  }

  register(kind, converter) {
    if (typeof kind !== 'string' || kind.trim() === '' || typeof converter !== 'function') {
      throw new Error('FieldConverterRegistry.register requires a non-empty kind and converter function');
    }
    this.converters.set(kind, converter);
    return this;
  }

  convert(field, slot) {
    if (slot === undefined) {
      return { value: undefined, losses: [] };
    }
    const converter = this.converters.get(field.kind) || this.fallbackConverter;
    return converter(slot, field);
  }
}

export function createDefaultFieldConverterRegistry({ bodyConverter = new HtmlBodyConverter() } = {}) {
  return new FieldConverterRegistry()
    .register('image', convertImage)
    .register('file', convertFile)
    .register('date', convertDate)
    .register('url', convertUrl)
    .register('video-link', convertUrl)
    .register('integer', convertInteger)
    .register('number', convertNumber)
    .register('boolean', convertBoolean)
    .register('rich-text', (slot) => {
      const htmlInput = slot.rawHtml || slot.value || '';
      const converted = bodyConverter.convert(htmlInput);
      const value = converted.mode === BODY_MODES.RICH_TEXT
        ? converted.value
        : converted.sections.map((section) => section.text || '').join('');
      return { value: value || undefined, losses: converted.losses };
    })
    .register('body-sections', (slot) => {
      const htmlInput = slot.rawHtml || slot.value || '';
      const converted = bodyConverter.convert(htmlInput);
      if (converted.mode === BODY_MODES.SECTIONS) {
        return { value: converted.sections, losses: converted.losses };
      }
      if (converted.value) {
        return { value: [{ text: converted.value }], losses: converted.losses };
      }
      return { value: undefined, losses: converted.losses };
    })
    .register('string-list', convertStringList)
    .register('object-list', convertObjectList);
}
