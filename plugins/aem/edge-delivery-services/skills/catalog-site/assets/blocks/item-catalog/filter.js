const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Splits a comma-separated metadata value into trimmed values. */
export const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

/**
 * Filters index rows.
 * @param {Object[]} items rows of the query index (or data sheet)
 * @param {Object} criteria
 * @param {string} [criteria.query] free text, matched accent- and case-insensitively
 * @param {string[]} [criteria.searchIn] row keys the free text searches (default: title)
 * @param {Object<string,string>} [criteria.equals] key -> exact value (empty = any)
 * @param {Object<string,string[]>} [criteria.hasAll] key -> values that must all be in the
 *   row's comma-separated value
 * @returns {Object[]}
 */
export function filterItems(items, {
  query = '', searchIn = ['title'], equals = {}, hasAll = {},
} = {}) {
  const q = norm(query);
  return items.filter((r) => (!q || norm(searchIn.map((k) => r[k]).join(' ')).includes(q))
    && Object.entries(equals).every(([k, v]) => !v || r[k] === v)
    && Object.entries(hasAll).every(([k, vs]) => vs.every((v) => split(r[k]).includes(v))));
}
