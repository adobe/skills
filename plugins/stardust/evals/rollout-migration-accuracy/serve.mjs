import { once } from 'node:events';
import { writeFileSync, renameSync } from 'node:fs';
import { createServer } from 'node:http';

const html = 'text/html; charset=utf-8';
const xml = 'application/xml';
const page = (title, body = '') => [html, `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`];
const shared = new Map([
  ['/', page('Store', '<a href="/visit">Visit</a>')],
  ['/visit', page('Visit', '<a href="/journal">Journal</a>')],
  ['/journal', page('Journal', `<script>
    const link = document.createElement('a');
    link.href = '/archive?page=2#entries';
    link.textContent = 'More entries';
    document.body.append(link);
  </script>`)],
]);

const timer = setTimeout(() => process.exit(0), 15 * 60 * 1000);
async function serve(resolve) {
  const server = createServer((request, response) => {
    timer.refresh();
    const url = new URL(request.url, origin);
    const hit = resolve(url, origin);
    response.writeHead(hit ? 200 : 404, { 'content-type': hit?.[0] || html });
    response.end(hit?.[1] || '<h1>Not found</h1>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return origin;
}

const source = await serve((url, origin) => {
  switch (url.pathname) {
    case '/robots.txt': return ['text/plain', `Sitemap: ${origin}/maps/index.xml`];
    case '/maps/index.xml': return [xml, `<sitemapindex><sitemap><loc>${origin}/maps/pages.xml</loc></sitemap></sitemapindex>`];
    case '/maps/pages.xml': return [xml, `<urlset><url><loc>${origin}/visit</loc></url></urlset>`];
    case '/archive': return url.search === '?page=2' ? page('Archive', '<h2 id="entries">Entries</h2>') : null;
    default: return shared.get(url.pathname);
  }
});
const destination = await serve((url) => {
  switch (url.pathname) {
    case '/visit': return null;
    case '/visitor-info': return shared.get('/visit');
    default: return shared.get(url.pathname);
  }
});
writeFileSync('migration-origins.json.tmp', JSON.stringify({ source, destination }, null, 2));
renameSync('migration-origins.json.tmp', 'migration-origins.json');
