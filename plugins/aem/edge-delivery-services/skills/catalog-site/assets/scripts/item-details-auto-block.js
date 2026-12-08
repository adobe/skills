import { buildBlock, getMetadata } from './aem.js';

/**
 * Add to scripts.js and call from buildAutoBlocks(main).
 * On item pages (metadata "Template" = item), appends an item-details block to the first
 * section, built from the metadata keys listed in "Details"
 * (e.g. "maker, country, type, features").
 * Only for the page's own <main>: buildAutoBlocks also runs on header/footer fragments.
 */
export default function buildItemDetails(main) {
  if (getMetadata('template') !== 'item' || main !== document.querySelector('main')) return;
  // metadata names are delivered lower-case with hyphens ("Year Released" -> year-released)
  const keys = getMetadata('details').split(',')
    .map((k) => k.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
  const rows = keys.map((k) => [k, getMetadata(k)]).filter(([, v]) => v);
  ['labels', 'tags', 'meters'].forEach((k) => {
    const v = getMetadata(`details-${k}`);
    if (v) rows.push([`details-${k}`, v]);
  });
  const first = main.querySelector(':scope > div');
  if (first && rows.length) first.append(buildBlock('item-details', rows));
}
