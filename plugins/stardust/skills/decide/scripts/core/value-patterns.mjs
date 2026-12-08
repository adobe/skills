export const SDK_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9-]*$/;

export const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T|\s|$)/;
export const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
export const TIME_PATTERN = /^\d{2}:\d{2}(?::\d{2})?$/;
export const INTEGER_PATTERN = /^-?\d+$/;
export const NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;
export const BOOLEAN_PATTERN = /^(?:true|false|yes|no)$/i;
export const URL_PATTERN = /^https?:\/\/\S+$/i;
export const FILE_EXTENSION_PATTERN = /\.(pdf|docx?|xlsx?|pptx?|zip|csv|mp4|webm|mp3|wav)(?:[?#]|$)/i;

export const GENERIC_NAMES = new Set([
  'item', 'items', 'card', 'cards', 'entry', 'entries', 'content', 'contents',
  'block', 'blocks', 'section', 'sections', 'module', 'modules', 'widget', 'widgets',
  'component', 'components', 'element', 'elements', 'container', 'wrapper',
  'main', 'data', 'object', 'list', 'grid', 'row', 'column', 'box', 'panel',
  'tile', 'group', 'thing', 'things', 'unit', 'units', 'slot', 'slots', 'field', 'fields',
]);

const GENERIC_NUMBERED_PATTERN = /^(?:item|card|entry|block|section|module|main|div|col|row|box|slot|field|unit|group)\d+$/i;

const MONTH_NUMBER_BY_NAME = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const MONTH_FIRST_DATE_PATTERN = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/;
const DAY_FIRST_DATE_PATTERN = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/;

function formatValidatedCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return undefined;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() !== month - 1
    || probe.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeIsoDate(rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (trimmed === '') {
    return undefined;
  }

  const isoMatch = ISO_DATE_PATTERN.exec(trimmed);
  if (isoMatch !== null) {
    return formatValidatedCalendarDate(
      Number.parseInt(isoMatch[1], 10),
      Number.parseInt(isoMatch[2], 10),
      Number.parseInt(isoMatch[3], 10),
    );
  }

  const monthFirst = MONTH_FIRST_DATE_PATTERN.exec(trimmed);
  if (monthFirst !== null) {
    const month = MONTH_NUMBER_BY_NAME[monthFirst[1].toLowerCase()];
    if (month !== undefined) {
      return formatValidatedCalendarDate(
        Number.parseInt(monthFirst[3], 10),
        month,
        Number.parseInt(monthFirst[2], 10),
      );
    }
  }

  const dayFirst = DAY_FIRST_DATE_PATTERN.exec(trimmed);
  if (dayFirst !== null) {
    const month = MONTH_NUMBER_BY_NAME[dayFirst[2].toLowerCase()];
    if (month !== undefined) {
      return formatValidatedCalendarDate(
        Number.parseInt(dayFirst[3], 10),
        month,
        Number.parseInt(dayFirst[1], 10),
      );
    }
  }

  return undefined;
}

export function isGenericName(name) {
  const normalized = String(name || '').trim().toLowerCase();
  if (normalized === '') {
    return true;
  }
  return GENERIC_NAMES.has(normalized) || GENERIC_NUMBERED_PATTERN.test(normalized);
}

export function normalizeCorpusText(value) {
  return String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function buildPageCorpus(facts) {
  const corpus = new Map();
  const appendText = (slug, text) => {
    if (!slug || !text) {
      return;
    }
    const existing = corpus.get(slug) || '';
    corpus.set(slug, `${existing} ${normalizeCorpusText(text)}`);
  };

  for (const page of facts?.pages || []) {
    appendText(page.slug, `${page.title || ''} ${page.url || ''}`);
  }
  for (const unit of facts?.units || []) {
    const slotText = (unit.slots || [])
      .flatMap((slot) => [
        slot.value,
        ...(slot.values || []),
        slot.datetime,
        normalizeIsoDate(slot.datetime),
        normalizeIsoDate(slot.value),
        slot.src,
        slot.alt,
        slot.href,
        slot.displayText,
        slot.rawHtml,
      ])
      .filter(Boolean)
      .join(' ');
    appendText(unit.pageSlug, `${slotText} ${unit.bodyHtml || ''}`);
  }
  for (const navigationItem of facts?.hints?.navLabels || []) {
    appendText(navigationItem.pageSlug, `${navigationItem.label || ''} ${navigationItem.href || ''}`);
  }
  for (const declaredType of facts?.hints?.declaredTypes || []) {
    appendText(declaredType.pageSlug, declaredType.type || '');
  }
  return corpus;
}
