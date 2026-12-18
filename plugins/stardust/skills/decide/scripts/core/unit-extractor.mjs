import {
  domPathOf,
  findAll,
  findByTag,
  findFirst,
  getAttr,
  getClasses,
  innerHtml,
  outerHtml,
  parseHtml,
  textContent,
} from './html-parser.mjs';
import { FILE_EXTENSION_PATTERN, normalizeIsoDate } from './value-patterns.mjs';

const SECTIONING_AND_MAIN_TAGS = new Set(['main', 'article', 'section', 'aside', 'nav']);
const CARD_CANDIDATE_TAGS = new Set(['li', 'article', 'div', 'section']);
const WRAPPER_CANDIDATE_TAGS = new Set(['section', 'div']);
const ALWAYS_EXCLUDED_LANDMARK_TAGS = new Set(['nav', 'aside']);
const EXCLUDED_LANDMARK_ROLES = new Set([
  'banner', 'navigation', 'contentinfo', 'complementary', 'dialog', 'alertdialog',
]);
const CONSENT_PATTERNS = [
  /onetrust/i,
  /cookie/i,
  /consent/i,
  /\bgdpr\b/i,
  /\bcmpbox\b/i,
  /\bqc-cmp\d?\b/i,
  /cybot/i,
  /didomi/i,
  /trustarc/i,
  /optanon/i,
];
const TAG_CONTAINER_CLASS_PATTERN = /\b(?:tag|tags|topic|topics|category|categories|badge|badges|chip|chips|pill|pills|keyword|keywords|label|labels)\b/i;
const SEMANTIC_SLOT_KEYWORDS = new Set([
  'title', 'subtitle', 'eyebrow', 'kicker', 'summary', 'excerpt', 'description', 'lede', 'lead',
  'body', 'content', 'author', 'authors', 'byline', 'date', 'time', 'price', 'cost',
  'location', 'venue', 'category', 'categories', 'tag', 'tags', 'topic', 'topics',
  'badge', 'cta', 'image', 'cover', 'thumbnail', 'avatar', 'duration', 'role', 'organization',
]);
const PROSE_CHILD_TAGS = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'blockquote', 'figure', 'pre']);
const MAX_TAG_TEXT_LENGTH = 50;
const MAX_DATE_TEXT_LENGTH = 40;
const MAX_PRICE_TEXT_LENGTH = 32;
const MIN_SHARED_VALUE_LENGTH = 4;

const UTILITY_CLASS_PATTERNS = [
  /^(?:sm|md|lg|xl|2xl|hover|focus|active|dark|group-hover):/,
  /^(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|gap|space-[xy]|inset|top|right|bottom|left|z)-/,
  /^(?:flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|table|relative|absolute|fixed|sticky|static)$/,
  /^(?:col|row|items|justify|self|place|order|grow|shrink|basis|overflow|object|float|clear)-/,
  /^(?:text|font|leading|tracking|align|whitespace|break|bg|from|via|to|border|divide|ring|rounded|shadow|opacity|cursor|select|transition|duration|ease|animate|scale|rotate|translate)-/,
  /^(?:is|has|js|u)-/,
  /^(?:active|selected|current|open|closed|visible|first|last|odd|even|sr-only|clearfix|container|wrap|wrapper|inner|outer)$/,
  /^css-[a-z0-9]{5,}$/i,
  /^sc-[a-z0-9]{5,}$/i,
  /^_[a-f0-9]{6,}$/i,
  /^[a-z0-9-]+__[a-z0-9-]+--[a-f0-9]{5,}$/i,
  /^[a-z0-9]+_[a-z0-9]+_[a-z0-9]{5,}$/i,
];

const DATE_TEXT_PATTERN = /\b(?:\d{4}-\d{2}-\d{2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i;
const PRICE_TEXT_PATTERN = /(?:[$€£¥]\s?\d+(?:[.,]\d{2})?|\b\d+(?:[.,]\d{2})?\s?(?:USD|EUR|GBP)\b)/i;
const MAX_SLOT_TEXT_LENGTH = 2000;

export class ClassFilter {
  filterMeaningfulClasses(classNames) {
    return [...new Set(classNames)]
      .filter((className) => className.length > 1)
      .filter((className) => !UTILITY_CLASS_PATTERNS.some((pattern) => pattern.test(className)))
      .sort();
  }

  computeSignature(tagName, meaningfulClasses, slotRoles = []) {
    const baseSignature = meaningfulClasses.length > 0
      ? `${tagName}.${meaningfulClasses.join('.')}`
      : tagName;
    if (meaningfulClasses.length > 0 || slotRoles.length === 0) {
      return baseSignature;
    }
    const compactRoles = [...new Set(slotRoles)].sort().join('+');
    return `${baseSignature}[${compactRoles}]`;
  }
}

const defaultClassFilter = new ClassFilter();

export function filterMeaningfulClasses(classNames) {
  return defaultClassFilter.filterMeaningfulClasses(classNames);
}

export function computeSignature(tagName, meaningfulClasses, slotRoles = []) {
  return defaultClassFilter.computeSignature(tagName, meaningfulClasses, slotRoles);
}

export class LandmarkFilter {
  isInsideSectioningOrMain(element) {
    let current = element?.parent;
    while (current && current.type === 'element') {
      if (SECTIONING_AND_MAIN_TAGS.has(current.tag)) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  isExcludedLandmark(element) {
    if (!element || element.type !== 'element') {
      return false;
    }
    if (ALWAYS_EXCLUDED_LANDMARK_TAGS.has(element.tag)) {
      return true;
    }
    if (element.tag === 'header' || element.tag === 'footer') {
      return !this.isInsideSectioningOrMain(element);
    }
    const role = (getAttr(element, 'role') || '').toLowerCase();
    if (EXCLUDED_LANDMARK_ROLES.has(role)) {
      return true;
    }
    const idAndClass = `${getAttr(element, 'id') || ''} ${getAttr(element, 'class') || ''}`;
    return CONSENT_PATTERNS.some((pattern) => pattern.test(idAndClass));
  }

  isSiteNavigationContainer(element) {
    if (!element || element.type !== 'element') {
      return false;
    }
    if (element.tag === 'nav' || (getAttr(element, 'role') || '').toLowerCase() === 'navigation') {
      return true;
    }
    if (element.tag === 'header' && !this.isInsideSectioningOrMain(element)) {
      return true;
    }
    return false;
  }
}

const defaultLandmarkFilter = new LandmarkFilter();

function isExcludedElement(element) {
  return defaultLandmarkFilter.isExcludedLandmark(element);
}

class SemanticSlotNamer {
  constructor() {
    this.counters = new Map();
  }

  deriveHintFromClasses(element) {
    const meaningfulClasses = filterMeaningfulClasses(getClasses(element));
    for (const className of meaningfulClasses) {
      const bemIndex = className.lastIndexOf('__');
      if (bemIndex !== -1) {
        const bemPart = className.slice(bemIndex + 2).replace(/--.*$/, '').toLowerCase();
        if (bemPart.length >= 2) {
          return bemPart;
        }
      }
      const lower = className.toLowerCase();
      if (SEMANTIC_SLOT_KEYWORDS.has(lower)) {
        return lower;
      }
      const segments = lower.split(/[-_]/).filter(Boolean);
      const lastSegment = segments[segments.length - 1];
      if (lastSegment && SEMANTIC_SLOT_KEYWORDS.has(lastSegment)) {
        return lastSegment;
      }
    }
    return undefined;
  }

  nextSlotId(element, fallbackRole, { allowClassHint = true } = {}) {
    const shouldCheckHint = allowClassHint && element && fallbackRole !== 'heading';
    const classHint = shouldCheckHint ? this.deriveHintFromClasses(element) : undefined;
    const baseName = classHint || fallbackRole;
    const count = (this.counters.get(baseName) || 0) + 1;
    this.counters.set(baseName, count);
    return count === 1 ? baseName : `${baseName}-${count}`;
  }
}

class ProseAndTagDetector {
  detectTagList(element) {
    if (!element || element.type !== 'element' || !['div', 'ul', 'ol', 'p', 'span'].includes(element.tag)) {
      return undefined;
    }
    const elementChildren = (element.children || []).filter(
      (child) => child.type === 'element' && !isExcludedElement(child),
    );
    if (elementChildren.length < 2) {
      return undefined;
    }

    const containerHasTagClass = getClasses(element).some((className) => TAG_CONTAINER_CLASS_PATTERN.test(className));
    const directInlineSiblings = elementChildren.every((child) => child.tag === 'a' || child.tag === 'span');
    const listWrappedInlineSiblings = elementChildren.every((child) => {
      if (child.tag !== 'li') {
        return false;
      }
      const innerElements = (child.children || []).filter((grandchild) => grandchild.type === 'element');
      return innerElements.length === 1 && (innerElements[0].tag === 'a' || innerElements[0].tag === 'span');
    });

    if (!directInlineSiblings && !listWrappedInlineSiblings) {
      return undefined;
    }

    const items = directInlineSiblings
      ? elementChildren
      : elementChildren.map((li) => li.children.find((grandchild) => grandchild.type === 'element'));

    const hasNestedStructure = items.some(
      (item) => findFirst(item, (descendant) => /^(h[1-6]|p|img|figure|ul|ol|div)$/.test(descendant.tag)) !== undefined,
    );
    if (hasNestedStructure) {
      return undefined;
    }

    const values = items.map((item) => textContent(item)).filter(Boolean);
    if (values.length < 2 || values.some((value) => value.length > MAX_TAG_TEXT_LENGTH)) {
      return undefined;
    }

    const sharedClassSets = items.map((item) => filterMeaningfulClasses(getClasses(item)).join('.'));
    const allShareClass = sharedClassSets[0] !== '' && sharedClassSets.every((signature) => signature === sharedClassSets[0]);
    if (!allShareClass && !containerHasTagClass) {
      return undefined;
    }

    return { values: [...new Set(values)] };
  }

  isCohesiveProseContainer(element) {
    if (!element || element.type !== 'element' || !['div', 'section'].includes(element.tag)) {
      return false;
    }
    if (findFirst(element, (node) => node.tag === 'h1') !== undefined) {
      return false;
    }
    const elementChildren = (element.children || []).filter(
      (child) => child.type === 'element' && !isExcludedElement(child),
    );
    const paragraphCount = elementChildren.filter((child) => child.tag === 'p').length;
    if (paragraphCount >= 2) {
      return true;
    }
    if (paragraphCount >= 1) {
      const hasMixedProse = elementChildren.some(
        (child) => child.tag !== 'p' && PROSE_CHILD_TAGS.has(child.tag),
      );
      if (hasMixedProse) {
        return true;
      }
    }
    return false;
  }
}

const defaultProseAndTagDetector = new ProseAndTagDetector();

function normalizeUrlPath(href, pageUrl) {
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
    return undefined;
  }
  try {
    const resolved = new URL(href, pageUrl);
    return `${resolved.origin}${resolved.pathname.replace(/\/+$/, '') || '/'}`;
  } catch {
    return undefined;
  }
}

function normalizeTextKey(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

class EvidenceRegistrar {
  constructor() {
    this.records = [];
    this.counter = 0;
  }

  add({ layer, pageSlug, pageUrl, domPath, value, detail }) {
    this.counter += 1;
    const id = `ev-${layer.slice(0, 3)}-${this.counter}`;
    const record = { id, layer, pageSlug, pageUrl };
    if (domPath !== undefined) {
      record.domPath = domPath;
    }
    if (value !== undefined) {
      record.value = value;
    }
    if (detail !== undefined) {
      record.detail = detail;
    }
    this.records.push(record);
    return id;
  }

  all() {
    return this.records;
  }
}

export class SlotExtractor {
  constructor({
    landmarkFilter = defaultLandmarkFilter,
    proseAndTagDetector = defaultProseAndTagDetector,
  } = {}) {
    this.landmarkFilter = landmarkFilter;
    this.proseAndTagDetector = proseAndTagDetector;
  }

  extract(element, pageMetadata, registrar, { skipElementSet = new Set(), isDetailUnit = false } = {}) {
    const context = {
      rootElement: element,
      pageMetadata,
      registrar,
      skipElementSet,
      isDetailUnit,
      slotNamer: new SemanticSlotNamer(),
      slots: [],
      links: [],
      sharedValues: [],
    };
    this.walkNode(element, context);
    return {
      slots: context.slots,
      links: context.links,
      sharedValues: [...new Set(context.sharedValues)],
    };
  }

  pushSlot(context, slot) {
    const evidenceId = context.registrar.add({
      layer: 'structural',
      pageSlug: context.pageMetadata.slug,
      pageUrl: context.pageMetadata.url,
      domPath: slot.domPath,
      value: slot.value,
      detail: `${slot.role} slot`,
    });
    context.slots.push({ ...slot, evidenceId });
  }

  collectDescendantLinks(context, container) {
    for (const anchor of findByTag(container, 'a')) {
      const href = getAttr(anchor, 'href');
      if (href) {
        context.links.push({
          label: textContent(anchor),
          href,
          normalizedUrl: normalizeUrlPath(href, context.pageMetadata.url),
        });
      }
    }
  }

  walkNode(node, context) {
    if (node !== context.rootElement && (this.landmarkFilter.isExcludedLandmark(node) || context.skipElementSet.has(node))) {
      return;
    }
    if (node.type !== 'element') {
      return;
    }
    if (node !== context.rootElement && this.tryExtractContainerSlot(node, context)) {
      return;
    }
    if (this.tryExtractLeafSlot(node, context)) {
      return;
    }
    if (context.isDetailUnit && node === context.rootElement && this.tryExtractDirectProseBody(node, context)) {
      return;
    }
    for (const child of node.children || []) {
      this.walkNode(child, context);
    }
  }

  tryExtractContainerSlot(node, context) {
    const tagList = this.proseAndTagDetector.detectTagList(node);
    if (tagList !== undefined) {
      this.pushSlot(context, {
        slotId: context.slotNamer.nextSlotId(node, 'tag-list'),
        role: 'tag-list',
        tag: node.tag,
        values: tagList.values,
        value: tagList.values.join(', '),
        domPath: domPathOf(node),
      });
      this.collectDescendantLinks(context, node);
      return true;
    }
    if (context.isDetailUnit && this.proseAndTagDetector.isCohesiveProseContainer(node)) {
      const bodyText = textContent(node);
      if (bodyText) {
        this.pushSlot(context, {
          slotId: context.slotNamer.nextSlotId(node, 'body'),
          role: 'body',
          tag: node.tag,
          value: bodyText.slice(0, MAX_SLOT_TEXT_LENGTH),
          rawHtml: innerHtml(node),
          domPath: domPathOf(node),
        });
        this.collectDescendantLinks(context, node);
      }
      return true;
    }
    return false;
  }

  tryExtractLeafSlot(node, context) {
    if (/^h[1-6]$/.test(node.tag)) {
      this.extractHeadingSlot(node, context);
      return true;
    }
    if (node.tag === 'img') {
      this.extractImageSlot(node, context);
      return true;
    }
    if (node.tag === 'time') {
      this.extractTimeSlot(node, context);
      return true;
    }
    if (node.tag === 'span') {
      return this.tryExtractSpanDateSlot(node, context);
    }
    if (node.tag === 'a') {
      this.extractAnchorSlot(node, context);
      return true;
    }
    if (node.tag === 'p' || node.tag === 'blockquote') {
      this.extractParagraphSlot(node, context);
      return true;
    }
    if (node.tag === 'dl') {
      this.extractDefinitionListSlots(node, context);
      return true;
    }
    return false;
  }

  extractHeadingSlot(node, context) {
    const value = textContent(node);
    if (!value) {
      return;
    }
    const anchor = findFirst(node, (child) => child.tag === 'a');
    const href = anchor ? getAttr(anchor, 'href') : undefined;
    this.pushSlot(context, {
      slotId: context.slotNamer.nextSlotId(node, 'heading'),
      role: 'heading',
      tag: node.tag,
      value,
      href,
      domPath: domPathOf(node),
    });
    context.sharedValues.push(value);
    if (href) {
      context.links.push({
        label: value,
        href,
        normalizedUrl: normalizeUrlPath(href, context.pageMetadata.url),
      });
    }
  }

  extractImageSlot(node, context) {
    const src = getAttr(node, 'src') || getAttr(node, 'data-src');
    if (!src) {
      return;
    }
    this.pushSlot(context, {
      slotId: context.slotNamer.nextSlotId(node, 'image'),
      role: 'image',
      tag: 'img',
      value: src,
      src,
      alt: getAttr(node, 'alt') || '',
      domPath: domPathOf(node),
    });
    context.sharedValues.push(src);
  }

  extractTimeSlot(node, context) {
    const datetimeAttribute = (getAttr(node, 'datetime') || '').trim();
    const displayText = textContent(node);
    const isoDate = normalizeIsoDate(datetimeAttribute) || normalizeIsoDate(displayText);
    const resolvedValue = isoDate || datetimeAttribute || displayText;
    if (!resolvedValue) {
      return;
    }
    const slot = {
      slotId: context.slotNamer.nextSlotId(node, 'date', { allowClassHint: false }),
      role: 'date',
      tag: 'time',
      value: resolvedValue,
      displayText,
      domPath: domPathOf(node),
    };
    if (datetimeAttribute !== '') {
      slot.datetime = datetimeAttribute;
    }
    this.pushSlot(context, slot);
  }

  tryExtractSpanDateSlot(node, context) {
    const hasBlockDescendant = findFirst(
      node,
      (descendant) => /^(div|p|section|article|ul|ol|li|h[1-6]|figure|img|a|time)$/.test(descendant.tag),
    ) !== undefined;
    if (hasBlockDescendant) {
      return false;
    }
    const spanText = textContent(node);
    if (!spanText || spanText.length > MAX_DATE_TEXT_LENGTH || !DATE_TEXT_PATTERN.test(spanText)) {
      return false;
    }
    const isoDate = normalizeIsoDate(spanText);
    if (isoDate === undefined) {
      return false;
    }
    this.pushSlot(context, {
      slotId: context.slotNamer.nextSlotId(node, 'date'),
      role: 'date',
      tag: 'span',
      value: isoDate,
      displayText: spanText,
      domPath: domPathOf(node),
    });
    return true;
  }

  extractAnchorSlot(node, context) {
    const href = getAttr(node, 'href');
    const value = textContent(node);
    if (href && FILE_EXTENSION_PATTERN.test(href)) {
      this.pushSlot(context, {
        slotId: context.slotNamer.nextSlotId(node, 'file'),
        role: 'file',
        tag: 'a',
        value: value || href,
        src: href,
        domPath: domPathOf(node),
      });
      return;
    }
    if (!href) {
      return;
    }
    context.links.push({
      label: value,
      href,
      normalizedUrl: normalizeUrlPath(href, context.pageMetadata.url),
    });
    if (value) {
      this.pushSlot(context, {
        slotId: context.slotNamer.nextSlotId(node, 'link'),
        role: 'link',
        tag: 'a',
        value,
        href,
        domPath: domPathOf(node),
      });
    }
  }

  extractParagraphSlot(node, context) {
    const value = textContent(node);
    if (!value) {
      return;
    }
    let role = 'text';
    if (DATE_TEXT_PATTERN.test(value) && value.length <= MAX_DATE_TEXT_LENGTH) {
      role = 'date';
    } else if (PRICE_TEXT_PATTERN.test(value) && value.length <= MAX_PRICE_TEXT_LENGTH) {
      role = 'price';
    }
    this.pushSlot(context, {
      slotId: context.slotNamer.nextSlotId(node, role),
      role,
      tag: node.tag,
      value: value.slice(0, MAX_SLOT_TEXT_LENGTH),
      rawHtml: innerHtml(node),
      domPath: domPathOf(node),
    });
    this.collectDescendantLinks(context, node);
  }

  extractDefinitionListSlots(node, context) {
    const terms = findByTag(node, 'dt');
    const definitions = findByTag(node, 'dd');
    const pairCount = Math.min(terms.length, definitions.length);
    for (let index = 0; index < pairCount; index += 1) {
      const label = textContent(terms[index]);
      const value = textContent(definitions[index]);
      if (label && value) {
        this.pushSlot(context, {
          slotId: context.slotNamer.nextSlotId(definitions[index], 'meta'),
          role: 'meta',
          tag: 'dd',
          label,
          value,
          domPath: domPathOf(definitions[index]),
        });
      }
    }
  }

  tryExtractDirectProseBody(node, context) {
    const directChildren = (node.children || []).filter(
      (child) => child.type === 'element'
        && !this.landmarkFilter.isExcludedLandmark(child)
        && !context.skipElementSet.has(child),
    );
    const directParagraphCount = directChildren.filter((child) => child.tag === 'p').length;
    if (directParagraphCount < 2) {
      return false;
    }
    const directProseNodes = [];
    for (const child of directChildren) {
      if (PROSE_CHILD_TAGS.has(child.tag) && this.proseAndTagDetector.detectTagList(child) === undefined) {
        directProseNodes.push(child);
        continue;
      }
      this.walkNode(child, context);
    }
    if (directProseNodes.length > 0) {
      const combinedHtml = directProseNodes.map((proseNode) => outerHtml(proseNode)).join('');
      const combinedText = directProseNodes.map((proseNode) => textContent(proseNode)).filter(Boolean).join(' ');
      if (combinedText) {
        this.pushSlot(context, {
          slotId: context.slotNamer.nextSlotId(undefined, 'body'),
          role: 'body',
          tag: node.tag,
          value: combinedText.slice(0, MAX_SLOT_TEXT_LENGTH),
          rawHtml: combinedHtml,
          domPath: domPathOf(directProseNodes[0]),
        });
        for (const proseNode of directProseNodes) {
          this.collectDescendantLinks(context, proseNode);
        }
      }
    }
    return true;
  }
}

const defaultSlotExtractor = new SlotExtractor();

function isStructuredCardItem(element) {
  if (!CARD_CANDIDATE_TAGS.has(element.tag)) {
    return false;
  }
  const hasHeading = findFirst(element, (node) => /^h[1-6]$/.test(node.tag)) !== undefined;
  const hasImage = findFirst(element, (node) => node.tag === 'img') !== undefined;
  const hasParagraph = findFirst(element, (node) => node.tag === 'p') !== undefined;
  const hasTime = findFirst(element, (node) => node.tag === 'time') !== undefined;
  const hasLink = findFirst(element, (node) => node.tag === 'a') !== undefined;
  const signalCount = [hasHeading, hasImage, hasParagraph, hasTime, hasLink].filter(Boolean).length;
  return signalCount >= 2;
}

function getPrimaryHeadingTag(element) {
  const heading = findFirst(element, (node) => /^h[1-6]$/.test(node.tag));
  return heading?.tag;
}

function isBareSectionPageBand(tag, meaningfulClasses, items) {
  if (tag !== 'section' || meaningfulClasses.length > 0) {
    return false;
  }
  const nonEmptyIds = items
    .map((item) => (getAttr(item, 'id') || '').trim())
    .filter(Boolean);
  const distinctIdCount = new Set(nonEmptyIds).size;
  if (distinctIdCount >= 2 || (nonEmptyIds.length > 0 && distinctIdCount === nonEmptyIds.length)) {
    return true;
  }
  const headingTags = new Set(items.map((item) => getPrimaryHeadingTag(item)).filter(Boolean));
  return headingTags.has('h1') && headingTags.size > 1;
}

function isWrapperContainerGroup(tag, items, childContainersByNode) {
  if (!WRAPPER_CANDIDATE_TAGS.has(tag)) {
    return false;
  }
  return items.some((item) => (childContainersByNode.get(item) || []).length > 0);
}

function collectRepeatedContainers(node, insideProseOrArticle) {
  if (node.type !== 'element' || isExcludedElement(node)) {
    return [];
  }
  if (defaultProseAndTagDetector.detectTagList(node) !== undefined) {
    return [];
  }

  const nextInsideProse = node.tag === 'section'
    ? false
    : (insideProseOrArticle || node.tag === 'article' || defaultProseAndTagDetector.isCohesiveProseContainer(node));

  const elementChildren = node.children.filter((child) => child.type === 'element' && !isExcludedElement(child));
  const childContainersByNode = new Map();
  for (const child of elementChildren) {
    childContainersByNode.set(child, collectRepeatedContainers(child, nextInsideProse));
  }

  const matchedContainers = [];
  const matchedItems = new Set();

  if (!nextInsideProse && elementChildren.length >= 2) {
    const groups = new Map();
    for (const child of elementChildren) {
      if (!isStructuredCardItem(child)) {
        continue;
      }
      const meaningful = filterMeaningfulClasses(getClasses(child));
      const childSignature = `${child.tag}.${meaningful.join('.')}`;
      const existing = groups.get(childSignature) || {
        tag: child.tag,
        meaningfulClasses: meaningful,
        items: [],
      };
      existing.items.push(child);
      groups.set(childSignature, existing);
    }

    for (const group of groups.values()) {
      if (group.items.length < 2) {
        continue;
      }
      if (isBareSectionPageBand(group.tag, group.meaningfulClasses, group.items)) {
        continue;
      }
      if (isWrapperContainerGroup(group.tag, group.items, childContainersByNode)) {
        continue;
      }
      matchedContainers.push({ parent: node, items: group.items });
      for (const item of group.items) {
        matchedItems.add(item);
      }
    }
  }

  const containers = [...matchedContainers];
  for (const child of elementChildren) {
    if (!matchedItems.has(child)) {
      containers.push(...(childContainersByNode.get(child) || []));
    }
  }
  return containers;
}

function findRepeatedSiblingContainers(root) {
  return collectRepeatedContainers(root, false);
}

function extractOgImage(document) {
  let src;
  let alt;
  for (const meta of findByTag(document, 'meta')) {
    const property = (getAttr(meta, 'property') || getAttr(meta, 'name') || '').toLowerCase();
    const content = getAttr(meta, 'content');
    if (property === 'og:image' && content) {
      src = content.trim();
    } else if (property === 'og:image:alt' && content) {
      alt = content.trim();
    }
  }
  if (!src) {
    return undefined;
  }
  return { src, alt: alt || '' };
}

function buildUnitRecord({
  element,
  kind,
  pageMetadata,
  unitIndex,
  registrar,
  parentSignature,
  skipElementSet,
  openGraphImage,
  slotExtractor = defaultSlotExtractor,
}) {
  const meaningfulClasses = filterMeaningfulClasses(getClasses(element));
  const isDetailUnit = kind === 'page-detail';
  const { slots, links, sharedValues } = slotExtractor.extract(
    element,
    pageMetadata,
    registrar,
    { skipElementSet, isDetailUnit },
  );

  if (isDetailUnit && openGraphImage !== undefined) {
    const alreadyHasSameImage = slots.some(
      (slot) => slot.role === 'image'
        && (slot.src === openGraphImage.src
          || normalizeUrlPath(slot.src, pageMetadata.url) === normalizeUrlPath(openGraphImage.src, pageMetadata.url)),
    );
    if (!alreadyHasSameImage) {
      const evidenceId = registrar.add({
        layer: 'declared',
        pageSlug: pageMetadata.slug,
        pageUrl: pageMetadata.url,
        domPath: 'head > meta[property="og:image"]',
        value: openGraphImage.src,
        detail: 'og:image meta slot',
      });
      slots.push({
        slotId: 'og-image',
        role: 'image',
        tag: 'meta',
        value: openGraphImage.src,
        src: openGraphImage.src,
        alt: openGraphImage.alt,
        domPath: 'head > meta[property="og:image"]',
        evidenceId,
      });
    }
  }

  if (slots.length === 0) {
    return undefined;
  }
  const slotRoles = slots.map((slot) => slot.role);
  const signature = computeSignature(element.tag, meaningfulClasses, slotRoles);
  const domPath = domPathOf(element);
  const unitId = `${pageMetadata.slug}:u${unitIndex}`;
  const evidenceId = registrar.add({
    layer: 'structural',
    pageSlug: pageMetadata.slug,
    pageUrl: pageMetadata.url,
    domPath,
    detail: `${kind} unit ${signature}`,
  });

  const record = {
    unitId,
    pageSlug: pageMetadata.slug,
    pageUrl: pageMetadata.url,
    kind,
    tag: element.tag,
    meaningfulClasses,
    signature,
    domPath,
    evidenceId,
    slots,
    links,
    sharedValues,
    bodyHtml: innerHtml(element),
  };
  if (parentSignature !== undefined) {
    record.parentSignature = parentSignature;
  }
  return record;
}

function extractUnitsFromPageData(pageMetadata, pageData, registrar) {
  const units = [];
  const mainLandmark = (pageData.landmarks || []).find((landmark) => landmark.tag === 'main' || landmark.role === 'main');
  const sections = mainLandmark?.children || [];
  let index = 0;

  for (const section of sections) {
    const tag = section.tag || 'section';
    const meaningfulClasses = filterMeaningfulClasses(section.classes || []);
    const slots = [];
    for (const paragraph of section.body || []) {
      const value = String(paragraph || '').trim();
      if (value) {
        const evidenceId = registrar.add({
          layer: 'structural',
          pageSlug: pageMetadata.slug,
          pageUrl: pageMetadata.url,
          domPath: `main > ${tag}`,
          value,
          detail: 'pageData body slot',
        });
        slots.push({
          slotId: slots.length === 0 ? 'text' : `text-${slots.length + 1}`,
          role: 'text',
          tag: 'p',
          value,
          domPath: `main > ${tag}`,
          evidenceId,
        });
      }
    }
    if (slots.length === 0 && section.innerTextSummary) {
      const value = String(section.innerTextSummary).trim();
      const evidenceId = registrar.add({
        layer: 'structural',
        pageSlug: pageMetadata.slug,
        pageUrl: pageMetadata.url,
        domPath: `main > ${tag}`,
        value,
        detail: 'pageData summary slot',
      });
      slots.push({
        slotId: 'text',
        role: 'text',
        tag: 'p',
        value,
        domPath: `main > ${tag}`,
        evidenceId,
      });
    }
    if (slots.length === 0) {
      continue;
    }
    index += 1;
    const signature = computeSignature(tag, meaningfulClasses, slots.map((slot) => slot.role));
    const evidenceId = registrar.add({
      layer: 'structural',
      pageSlug: pageMetadata.slug,
      pageUrl: pageMetadata.url,
      domPath: `main > ${tag}`,
      detail: `section unit ${signature}`,
    });
    units.push({
      unitId: `${pageMetadata.slug}:u${index}`,
      pageSlug: pageMetadata.slug,
      pageUrl: pageMetadata.url,
      kind: 'section',
      tag,
      meaningfulClasses,
      signature,
      domPath: `main > ${tag}`,
      evidenceId,
      slots,
      links: [],
      sharedValues: slots.map((slot) => slot.value),
      bodyHtml: '',
    });
  }

  return units;
}

export class SiteHintCollector {
  constructor({ landmarkFilter = defaultLandmarkFilter } = {}) {
    this.landmarkFilter = landmarkFilter;
  }

  collectNavigationLabels(document, pageMetadata, registrar) {
    const labels = [];
    const navigationNodes = findAll(
      document,
      (element) => this.landmarkFilter.isSiteNavigationContainer(element),
    );
    for (const navigationNode of navigationNodes) {
      for (const anchor of findByTag(navigationNode, 'a')) {
        const label = textContent(anchor);
        const href = getAttr(anchor, 'href');
        if (label && href) {
          const evidenceId = registrar.add({
            layer: 'semantic',
            pageSlug: pageMetadata.slug,
            pageUrl: pageMetadata.url,
            domPath: domPathOf(anchor),
            value: label,
            detail: `nav link ${href}`,
          });
          labels.push({ label, href, pageSlug: pageMetadata.slug, evidenceId });
        }
      }
    }
    return labels;
  }

  collectDeclaredTypes(document, pageMetadata, registrar) {
    const declared = [];
    for (const script of findByTag(document, 'script')) {
      if ((getAttr(script, 'type') || '').toLowerCase() !== 'application/ld+json') {
        continue;
      }
      const raw = (script.children || []).map((child) => child.value || '').join('');
      try {
        const parsed = JSON.parse(raw);
        const nodes = Array.isArray(parsed)
          ? parsed
          : (Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]);
        for (const item of nodes) {
          const types = Array.isArray(item?.['@type']) ? item['@type'] : [item?.['@type']];
          for (const typeName of types.filter(Boolean)) {
            const evidenceId = registrar.add({
              layer: 'declared',
              pageSlug: pageMetadata.slug,
              pageUrl: pageMetadata.url,
              value: String(typeName),
              detail: 'json-ld @type',
            });
            declared.push({ source: 'json-ld', type: String(typeName), pageSlug: pageMetadata.slug, evidenceId });
          }
        }
      } catch {
        // Malformed JSON-LD is skipped without stopping extraction.
      }
    }

    for (const meta of findByTag(document, 'meta')) {
      const property = (getAttr(meta, 'property') || '').toLowerCase();
      const content = getAttr(meta, 'content');
      if (property === 'og:type' && content) {
        const evidenceId = registrar.add({
          layer: 'declared',
          pageSlug: pageMetadata.slug,
          pageUrl: pageMetadata.url,
          value: content,
          detail: 'og:type',
        });
        declared.push({ source: 'og-type', type: content, pageSlug: pageMetadata.slug, evidenceId });
      }
    }

    const body = findFirst(document, (element) => element.tag === 'body');
    if (body) {
      for (const className of getClasses(body)) {
        const match = /^(?:single|post-type|page-template)-([a-z0-9-]+)$/i.exec(className);
        if (match) {
          const evidenceId = registrar.add({
            layer: 'declared',
            pageSlug: pageMetadata.slug,
            pageUrl: pageMetadata.url,
            value: match[1],
            detail: `body class ${className}`,
          });
          declared.push({ source: 'cms-class', type: match[1], pageSlug: pageMetadata.slug, evidenceId });
        }
      }
    }

    return declared;
  }

  collectFeeds(document) {
    const feeds = [];
    for (const link of findByTag(document, 'link')) {
      const relationship = (getAttr(link, 'rel') || '').toLowerCase();
      const type = (getAttr(link, 'type') || '').toLowerCase();
      const href = getAttr(link, 'href');
      if (relationship.includes('alternate') && (type.includes('rss') || type.includes('atom')) && href) {
        feeds.push(href);
      }
    }
    return feeds;
  }

  collectListingSignals(document, pageMetadata, repeatedCount, registrar) {
    const hasPagination = findFirst(
      document,
      (element) => (getAttr(element, 'rel') || '').toLowerCase() === 'next'
        || getClasses(element).some((className) => /paginat|pager/i.test(className))
        || (element.tag === 'a' && /[?&]page=\d+/i.test(getAttr(element, 'href') || '')),
    ) !== undefined;
    const hasFilters = findFirst(
      document,
      (element) => element.tag === 'select'
        || getAttr(element, 'data-filter') !== undefined
        || getClasses(element).some((className) => /\bfilter\b/i.test(className)),
    ) !== undefined;
    if (repeatedCount === 0 && !hasPagination && !hasFilters) {
      return undefined;
    }
    const evidenceId = registrar.add({
      layer: 'relational',
      pageSlug: pageMetadata.slug,
      pageUrl: pageMetadata.url,
      detail: `listing signals repeated=${repeatedCount} pagination=${hasPagination} filters=${hasFilters}`,
    });
    return {
      pageSlug: pageMetadata.slug,
      repeatedGroups: repeatedCount,
      hasPagination,
      hasFilters,
      evidenceId,
    };
  }

  collectUrlPatterns(pages, registrar) {
    const buckets = new Map();
    for (const page of pages) {
      let pathname = '/';
      try {
        pathname = new URL(page.url).pathname;
      } catch {
        pathname = `/${page.slug}`;
      }
      const segments = pathname.split('/').filter(Boolean);
      if (segments.length < 2) {
        continue;
      }
      const prefix = segments.slice(0, -1).join('/');
      const pattern = `/${prefix}/<slug>`;
      const entry = buckets.get(pattern) || { pattern, count: 0, slugs: [] };
      entry.count += 1;
      entry.slugs.push(page.slug);
      buckets.set(pattern, entry);
    }
    const patterns = [];
    for (const entry of buckets.values()) {
      const evidenceId = registrar.add({
        layer: 'structural',
        pageSlug: entry.slugs[0],
        pageUrl: pages.find((page) => page.slug === entry.slugs[0])?.url || '',
        value: entry.pattern,
        detail: `${entry.count} pages match URL pattern`,
      });
      patterns.push({ ...entry, evidenceId });
    }
    return patterns.sort((left, right) => right.count - left.count || left.pattern.localeCompare(right.pattern));
  }
}

export class RelationalLinkDetector {
  detect(units, pages, registrar) {
    const pageByNormalizedUrl = new Map();
    for (const page of pages) {
      const normalizedUrl = normalizeUrlPath(page.url, page.url);
      if (normalizedUrl) {
        pageByNormalizedUrl.set(normalizedUrl, page);
      }
    }

    const unitsByPage = new Map();
    for (const unit of units) {
      const list = unitsByPage.get(unit.pageSlug) || [];
      list.push(unit);
      unitsByPage.set(unit.pageSlug, list);
    }

    const results = [];
    const seenPairs = new Set();

    for (const sourceUnit of units) {
      const sourceNormalizedValues = new Map(
        sourceUnit.sharedValues
          .filter((value) => value.length >= MIN_SHARED_VALUE_LENGTH)
          .map((value) => [normalizeTextKey(value), value]),
      );

      for (const link of sourceUnit.links || []) {
        const targetPage = link.normalizedUrl ? pageByNormalizedUrl.get(link.normalizedUrl) : undefined;
        if (!targetPage || targetPage.slug === sourceUnit.pageSlug) {
          continue;
        }
        const targetUnits = unitsByPage.get(targetPage.slug) || [];
        const targetUnit = targetUnits.find((unit) => unit.kind === 'page-detail') || targetUnits[0];
        if (!targetUnit) {
          continue;
        }
        const pairKey = `${sourceUnit.unitId}->${targetUnit.unitId}`;
        if (seenPairs.has(pairKey)) {
          continue;
        }
        seenPairs.add(pairKey);

        const sharedValues = [];
        for (const targetValue of targetUnit.sharedValues || []) {
          const key = normalizeTextKey(targetValue);
          if (sourceNormalizedValues.has(key)) {
            sharedValues.push(sourceNormalizedValues.get(key));
          }
        }
        const matchReasons = ['href-link'];
        if (sharedValues.length > 0) {
          matchReasons.push('shared-value');
        }
        const evidenceId = registrar.add({
          layer: 'relational',
          pageSlug: sourceUnit.pageSlug,
          pageUrl: sourceUnit.pageUrl,
          domPath: sourceUnit.domPath,
          value: link.href,
          detail: `links to ${targetUnit.unitId}`,
        });
        results.push({
          sourceUnitId: sourceUnit.unitId,
          sourcePageSlug: sourceUnit.pageSlug,
          targetUnitId: targetUnit.unitId,
          targetPageSlug: targetUnit.pageSlug,
          href: link.href,
          matchReasons,
          sharedValues,
          evidenceId,
        });
      }
    }

    return results;
  }
}

export class UnitExtractor {
  constructor({
    classFilter = defaultClassFilter,
    landmarkFilter = defaultLandmarkFilter,
    slotExtractor = defaultSlotExtractor,
    hintCollector = new SiteHintCollector({ landmarkFilter }),
    relationalLinkDetector = new RelationalLinkDetector(),
  } = {}) {
    this.classFilter = classFilter;
    this.landmarkFilter = landmarkFilter;
    this.slotExtractor = slotExtractor;
    this.hintCollector = hintCollector;
    this.relationalLinkDetector = relationalLinkDetector;
  }

  extractPageUnits(page, registrar, hintAccumulator) {
    const pageMetadata = { slug: page.slug, url: page.url };
    const pageUnits = [];
    let unitIndex = 0;

    if (typeof page.html !== 'string' || page.html.trim() === '') {
      return page.pageData ? extractUnitsFromPageData(pageMetadata, page.pageData, registrar) : [];
    }

    const document = parseHtml(page.html);
    hintAccumulator.navLabels.push(...this.hintCollector.collectNavigationLabels(document, pageMetadata, registrar));
    hintAccumulator.declaredTypes.push(...this.hintCollector.collectDeclaredTypes(document, pageMetadata, registrar));
    for (const feed of this.hintCollector.collectFeeds(document)) {
      hintAccumulator.feeds.add(feed);
    }

    const mainRoot = findFirst(
      document,
      (element) => element.tag === 'main' || (getAttr(element, 'role') || '').toLowerCase() === 'main',
    ) || findFirst(document, (element) => element.tag === 'body') || document;
    const openGraphImage = extractOgImage(document);

    const repeatedContainers = findRepeatedSiblingContainers(mainRoot);
    const repeatedElements = new Set();
    for (const container of repeatedContainers) {
      const parentSignature = this.classFilter.computeSignature(
        container.parent.tag,
        this.classFilter.filterMeaningfulClasses(getClasses(container.parent)),
      );
      for (const item of container.items) {
        repeatedElements.add(item);
        unitIndex += 1;
        const record = buildUnitRecord({
          element: item,
          kind: 'repeated-item',
          pageMetadata,
          unitIndex,
          registrar,
          parentSignature,
          slotExtractor: this.slotExtractor,
        });
        if (record !== undefined) {
          pageUnits.push(record);
        }
      }
    }

    const topBlocks = mainRoot.children.filter(
      (child) => child.type === 'element' && !this.landmarkFilter.isExcludedLandmark(child),
    );
    const mergedDetailSet = this.tryExtractMergedMainDetail({
      mainRoot,
      topBlocks,
      repeatedElements,
      repeatedContainers,
      pageMetadata,
      registrar,
      openGraphImage,
      nextUnitIndex: () => { unitIndex += 1; return unitIndex; },
      pageUnits,
    });

    for (const block of topBlocks) {
      if (repeatedElements.has(block) || mergedDetailSet.has(block)) {
        continue;
      }
      const hasH1 = findFirst(block, (node) => node.tag === 'h1') !== undefined;
      const isArticleOrDetail = block.tag === 'article' || (hasH1 && topBlocks.length <= 2);
      const containsRepeated = repeatedContainers.some(
        (container) => container.parent === block || findFirst(block, (node) => node === container.parent) !== undefined,
      );
      if (containsRepeated && !isArticleOrDetail) {
        continue;
      }
      const kind = isArticleOrDetail ? 'page-detail' : 'section';
      unitIndex += 1;
      const record = buildUnitRecord({
        element: block,
        kind,
        pageMetadata,
        unitIndex,
        registrar,
        openGraphImage: kind === 'page-detail' ? openGraphImage : undefined,
        slotExtractor: this.slotExtractor,
      });
      if (record !== undefined) {
        pageUnits.push(record);
      }
    }

    const signal = this.hintCollector.collectListingSignals(document, pageMetadata, repeatedContainers.length, registrar);
    if (signal !== undefined) {
      hintAccumulator.listingSignals.push(signal);
    }

    return pageUnits;
  }

  tryExtractMergedMainDetail({
    mainRoot,
    topBlocks,
    repeatedElements,
    repeatedContainers,
    pageMetadata,
    registrar,
    openGraphImage,
    nextUnitIndex,
    pageUnits,
  }) {
    const mergedDetailSet = new Set();
    const hasDirectArticle = topBlocks.some((block) => block.tag === 'article');
    const detailChildren = topBlocks.filter(
      (block) => block.tag !== 'section'
        && !repeatedElements.has(block)
        && !repeatedContainers.some(
          (container) => container.parent === block || findFirst(block, (node) => node === container.parent) !== undefined,
        ),
    );
    const detailHeadingCount = detailChildren.filter(
      (child) => findFirst(child, (node) => node.tag === 'h1') !== undefined,
    ).length;
    const shouldMergeMainDetail = !hasDirectArticle
      && detailHeadingCount === 1
      && detailChildren.length >= 2
      && detailChildren.some(
        (child) => child.tag === 'header'
          || defaultProseAndTagDetector.isCohesiveProseContainer(child)
          || child.tag === 'p',
      );

    if (!shouldMergeMainDetail) {
      return mergedDetailSet;
    }

    const skipElementSet = new Set(topBlocks.filter((block) => !detailChildren.includes(block)));
    for (const child of detailChildren) {
      mergedDetailSet.add(child);
    }
    const detailRecord = buildUnitRecord({
      element: mainRoot,
      kind: 'page-detail',
      pageMetadata,
      unitIndex: nextUnitIndex(),
      registrar,
      skipElementSet,
      openGraphImage,
      slotExtractor: this.slotExtractor,
    });
    if (detailRecord !== undefined) {
      pageUnits.push(detailRecord);
    }
    return mergedDetailSet;
  }

  extractSiteFacts(capture) {
    const pages = capture.pages || [];
    const registrar = new EvidenceRegistrar();
    const units = [];
    const pageSummaries = [];
    const hintAccumulator = {
      navLabels: [],
      declaredTypes: [],
      feeds: new Set(),
      listingSignals: [],
    };

    for (const page of pages) {
      const pageUnits = this.extractPageUnits(page, registrar, hintAccumulator);
      units.push(...pageUnits);
      pageSummaries.push({
        slug: page.slug,
        url: page.url,
        title: page.pageData?.title || '',
        hasHtml: typeof page.html === 'string' && page.html.trim() !== '',
        unitCount: pageUnits.length,
      });
    }

    const signatureGroups = new Map();
    for (const unit of units) {
      const list = signatureGroups.get(unit.signature) || [];
      list.push(unit.unitId);
      signatureGroups.set(unit.signature, list);
    }

    const uniqueNavMap = new Map();
    for (const item of hintAccumulator.navLabels) {
      const key = `${item.label.toLowerCase()}|${item.href}`;
      if (!uniqueNavMap.has(key)) {
        uniqueNavMap.set(key, item);
      }
    }

    const urlPatterns = this.hintCollector.collectUrlPatterns(pages, registrar);
    const relationalLinks = this.relationalLinkDetector.detect(units, pages, registrar);

    return {
      pages: pageSummaries,
      units,
      signatureGroups: [...signatureGroups.entries()].map(([signature, unitIds]) => ({
        signature,
        count: unitIds.length,
        unitIds,
      })),
      relationalLinks,
      hints: {
        urlPatterns,
        navLabels: [...uniqueNavMap.values()],
        declaredTypes: hintAccumulator.declaredTypes,
        feeds: [...hintAccumulator.feeds].sort(),
        listingSignals: hintAccumulator.listingSignals,
        stardustHints: {
          pageTypes: capture.designContext?.pageTypes || [],
          modules: (capture.migration?.modules || []).map((moduleEntry) => moduleEntry.id).filter(Boolean),
        },
      },
      evidence: registrar.all(),
      runtime: {
        status: 'unknown',
        reason: 'runtime probe not run',
        pages: {},
      },
    };
  }

  mergeRuntimeFacts(facts, runtimeResult) {
    const evidence = [...(facts.evidence || [])];
    let counter = evidence.length;

    for (const [pageSlug, pageProbe] of Object.entries(runtimeResult.pages || {})) {
      counter += 1;
      evidence.push({
        id: `ev-run-${counter}`,
        layer: 'runtime',
        pageSlug,
        pageUrl: facts.pages.find((page) => page.slug === pageSlug)?.url || '',
        detail: `serverHtml=${pageProbe.serverHtml?.status || 'unknown'} twoRead=${pageProbe.twoRead?.status || 'unknown'} changed=${Boolean(pageProbe.twoRead?.changedBetweenReads)}`,
      });
    }

    return {
      ...facts,
      evidence,
      runtime: runtimeResult,
    };
  }
}

export function extractSiteFacts(capture) {
  return new UnitExtractor().extractSiteFacts(capture);
}

export function mergeRuntimeFacts(facts, runtimeResult) {
  return new UnitExtractor().mergeRuntimeFacts(facts, runtimeResult);
}
