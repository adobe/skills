import { createOptimizedPicture } from '../../scripts/aem.js';
import loadItems from '../../scripts/load-items.js';

// Authored block, one row per highlighted item; the image is optional (taken from the index):
// | Featured Items |                         |                          |
// | (image)        | link to the item page   | why it is featured (text)|
// Optional first row "Source | /en/items-index.json" to complete missing images.
export default async function decorate(block) {
  const rows = [...block.children];
  const first = rows[0]?.children;
  let source = '';
  if (first?.length === 2 && first[0].textContent.trim().toLowerCase() === 'source') {
    source = new URL(first[1].querySelector('a')?.href || first[1].textContent.trim(), window.location).pathname;
    rows.shift();
  }
  const items = rows.map((row) => {
    const cells = [...row.children];
    const a = row.querySelector('a');
    return {
      path: a ? new URL(a.href).pathname : '',
      title: a?.textContent.trim(),
      picture: row.querySelector('picture'),
      text: cells.find((c) => !c.querySelector('a, picture')),
    };
  }).filter((i) => i.path);

  const index = source && items.some((i) => !i.picture) ? await loadItems(source) : [];

  const ul = document.createElement('ul');
  items.forEach((item) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = item.path;
    const row = index.find((r) => r.path === item.path);
    if (item.picture) a.append(item.picture);
    else if (row?.image) a.append(createOptimizedPicture(row.image, item.title, false, [{ width: '600' }]));
    const body = document.createElement('div');
    body.className = 'featured-items-body';
    const h3 = document.createElement('h3');
    h3.textContent = item.title;
    body.append(h3);
    if (item.text) body.append(...item.text.childNodes);
    a.append(body);
    li.append(a);
    ul.append(li);
  });
  block.replaceChildren(ul);
}
