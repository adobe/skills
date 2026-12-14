// Built by scripts/item-details-auto-block.js from page metadata, not authored:
// one row per key | value, plus settings rows details-labels / details-tags / details-meters
// (copied from the page metadata keys of the same name).
// Tag keys render as chips, meter keys (1-5) as dots; labels are per page, so per language.
const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

export default function decorate(block) {
  const rows = [...block.children].map((r) => [...r.children].map((c) => c.textContent.trim()));
  const cfg = Object.fromEntries(rows.filter(([k]) => k.startsWith('details-')).map(([k, v]) => [k.slice(8), v]));
  const labels = Object.fromEntries(split(cfg.labels).map((kv) => kv.split('=').map((x) => x.trim())));
  const tags = split(cfg.tags);
  const meters = split(cfg.meters);
  const dl = document.createElement('dl');
  rows.filter(([k, v]) => k && v && !k.startsWith('details-')).forEach(([k, v]) => {
    const dt = document.createElement('dt');
    dt.textContent = labels[k] || k.charAt(0).toUpperCase() + k.slice(1);
    const dd = document.createElement('dd');
    if (tags.includes(k)) {
      split(v).forEach((t) => {
        const chip = document.createElement('span');
        chip.className = 'item-details-chip';
        chip.textContent = t;
        dd.append(chip);
      });
    } else if (meters.includes(k)) {
      const n = Math.max(0, Math.min(5, parseInt(v, 10) || 0));
      const m = document.createElement('span');
      m.className = 'item-details-meter';
      m.setAttribute('aria-label', `${n} / 5`);
      m.innerHTML = Array.from({ length: 5 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
      dd.append(m);
    } else dd.textContent = v;
    dl.append(dt, dd);
  });
  block.replaceChildren(dl);
}
