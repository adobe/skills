import { createOptimizedPicture, readBlockConfig } from '../../scripts/aem.js';
import { filterItems, split } from './filter.js';
import loadItems from '../../scripts/load-items.js';

// Authored block (key | value rows; values are keys of the index rows):
// | Item Catalog  |                                  |
// | Source        | /en/items-index.json             |
// | Search        | title, maker                     |
// | Filters       | type, country, maker             |
// | Tags          | features                         |
// | Labels        | search=Search…, all=All, type=Type, reset=Reset |
// Labels are optional and per language: authors translate the page, not the code.
const parseLabels = (s) => Object.fromEntries(split(s).map((kv) => kv.split('=').map((x) => x.trim())));
const label = (labels, key) => labels[key] || key.charAt(0).toUpperCase() + key.slice(1);
const sorted = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));

function card(item) {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = item.path;
  if (item.image) a.append(createOptimizedPicture(item.image, item.title, false, [{ width: '400' }]));
  const h3 = document.createElement('h3');
  h3.textContent = item.title;
  a.append(h3);
  li.append(a);
  return li;
}

export default async function decorate(block) {
  const cfg = readBlockConfig(block);
  const filters = split(cfg.filters);
  const tags = split(cfg.tags);
  const searchIn = split(cfg.search || 'title');
  const ph = parseLabels(cfg.labels);
  const source = cfg.source && new URL(cfg.source, window.location).pathname;
  block.textContent = '';

  const items = (await loadItems(source)).sort((a, b) => a.title.localeCompare(b.title));

  const form = document.createElement('form');
  form.className = 'item-catalog-filters';
  const search = document.createElement('input');
  search.type = 'search';
  search.name = 'query';
  search.placeholder = label(ph, 'search');
  search.setAttribute('aria-label', search.placeholder);
  form.append(search);
  filters.forEach((key) => {
    const wrap = document.createElement('label');
    wrap.innerHTML = `<span>${label(ph, key)}</span>`;
    const select = document.createElement('select');
    select.name = key;
    select.append(new Option(label(ph, 'all'), ''));
    sorted(items.map((i) => i[key])).forEach((v) => select.append(new Option(v, v)));
    wrap.append(select);
    form.append(wrap);
  });
  tags.forEach((key) => {
    const set = document.createElement('fieldset');
    set.innerHTML = `<legend>${label(ph, key)}</legend>`;
    sorted(items.flatMap((i) => split(i[key]))).forEach((v) => {
      const l = document.createElement('label');
      l.className = 'item-catalog-tag';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.name = key;
      cb.value = v;
      const span = document.createElement('span');
      span.textContent = v;
      l.append(cb, span);
      set.append(l);
    });
    form.append(set);
  });
  const reset = document.createElement('button');
  reset.type = 'reset';
  reset.textContent = label(ph, 'reset');
  form.append(reset);

  const count = document.createElement('p');
  count.className = 'item-catalog-count';
  count.setAttribute('aria-live', 'polite');
  const list = document.createElement('ul');
  list.className = 'item-catalog-list';

  const render = () => {
    const fd = new FormData(form);
    const result = filterItems(items, {
      query: fd.get('query'),
      searchIn,
      equals: Object.fromEntries(filters.map((k) => [k, fd.get(k)])),
      hasAll: Object.fromEntries(tags.map((k) => [k, fd.getAll(k)])),
    });
    count.textContent = `${result.length} / ${items.length}`;
    list.replaceChildren(...result.map(card));
  };
  form.addEventListener('input', render);
  form.addEventListener('reset', () => setTimeout(render));
  form.addEventListener('submit', (e) => e.preventDefault());

  block.append(form, count, list);
  render();
}
