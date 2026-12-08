import {
  domPathOf,
  escapeHtmlAttribute,
  escapeHtmlText,
  findFirst,
  getAttr,
  parseHtml,
  textContent,
} from '../../core/html-parser.mjs';
import { FILE_EXTENSION_PATTERN } from '../../core/value-patterns.mjs';

const INTERACTIVE_WIDGET_TAGS = new Set(['iframe', 'canvas', 'form', 'embed', 'object']);
const RICH_TEXT_BLOCK_TAGS = new Set(['p', 'ul', 'ol', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre']);
const INLINE_PHRASING_TAGS = new Set([
  'a', 'strong', 'b', 'em', 'i', 'code', 'span', 'u', 's', 'sub', 'sup', 'br',
  'mark', 'small', 'abbr', 'cite', 'q', 'time',
]);
const VOID_RICH_TEXT_TAGS = new Set(['br', 'hr']);
const STRIPPED_TAGS = new Set(['script', 'style', 'noscript']);
const MAX_LOSS_SUMMARY_LENGTH = 120;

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

export class BodySectionConverter {
  constructor({ sanitizer = new RichTextSanitizer() } = {}) {
    this.sanitizer = sanitizer;
  }

  convert(bodyHtml) {
    if (typeof bodyHtml !== 'string' || bodyHtml.trim() === '') {
      return { mode: 'rich-text', value: '', losses: [] };
    }

    const document = parseHtml(bodyHtml);
    const tokens = [];
    const losses = [];
    this.collectTokens(document, tokens, losses);

    const hasMedia = tokens.some((token) => token.kind === 'image' || token.kind === 'file');
    if (!hasMedia) {
      const value = tokens
        .filter((token) => token.kind === 'html')
        .map((token) => token.html)
        .join('');
      return { mode: 'rich-text', value, losses };
    }

    const sections = this.groupIntoOrderedSections(tokens);
    return { mode: 'sections', sections, losses };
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
      tokens.push({ kind: 'html', html: `<p>${combined}</p>` });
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
          kind: 'table',
          tag: 'table',
          summary: textContent(child).slice(0, MAX_LOSS_SUMMARY_LENGTH),
          domPath: domPathOf(child),
        });
        continue;
      }

      if (INTERACTIVE_WIDGET_TAGS.has(child.tag)) {
        losses.push({
          kind: 'interactive-widget',
          tag: child.tag,
          summary: getAttr(child, 'src') || getAttr(child, 'title') || child.tag,
          domPath: domPathOf(child),
        });
        continue;
      }

      const image = this.extractStandaloneImage(child);
      if (image !== undefined) {
        tokens.push({ kind: 'image', image });
        continue;
      }

      const file = this.extractStandaloneFile(child);
      if (file !== undefined) {
        tokens.push({ kind: 'file', file });
        continue;
      }

      if (RICH_TEXT_BLOCK_TAGS.has(child.tag)) {
        const nestedLossOrMedia = findFirst(
          child,
          (element) => element.tag === 'table' || INTERACTIVE_WIDGET_TAGS.has(element.tag) || element.tag === 'img',
        );
        if (nestedLossOrMedia === undefined) {
          tokens.push({ kind: 'html', html: this.sanitizer.serializeNode(child) });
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
      if (token.kind === 'html') {
        if (current.image !== undefined || current.file !== undefined) {
          flushCurrent();
        }
        current.htmlParts.push(token.html);
      } else if (token.kind === 'image') {
        if (current.image !== undefined) {
          flushCurrent();
        }
        current.image = token.image;
      } else if (token.kind === 'file') {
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

export function convertBodyToSections(bodyHtml) {
  return new BodySectionConverter().convert(bodyHtml);
}
