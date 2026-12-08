async function fetchData(src) {
  try {
    const resp = await fetch(src);
    if (!resp.ok) return [];
    const { data } = await resp.json();
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Loads catalog rows: the query index first (built on publish only),
 * then a data sheet next to it as a fallback, e.g. while nothing is published yet.
 * @param {string} indexPath e.g. /en/items-index.json; the fallback is /en/items-data.json
 * @returns {Promise<Object[]>}
 */
export default async function loadItems(indexPath) {
  const index = await fetchData(indexPath);
  if (index.length) return index;
  return fetchData(indexPath.replace(/-index\.json$/, '-data.json'));
}
