// The parts every World Watch page shares (direction A, owner's pick 28 Nov 2026): the top bar with the mark, the page
// switcher (Map, Connections, Investigate, Sources), the clock, the feeds pill and the Settings button; the fonts.
// Pages without the map poll the light status every 30 s for the pill; the map page feeds it from its own 5 s poll.
export const PAGES = [['/', 'Map'], ['/connections', 'Connections'], ['/lookup', 'Investigate'], ['/feeds', 'Sources']];

// Mona Sans (GitHub, SIL OFL) for headings and the wordmark, B612 and B612 Mono (Airbus, SIL OFL) for text, numbers and
// codes; all from Google Fonts. Loaded once per page.
export const FONTS = 'https://fonts.googleapis.com/css2?family=Mona+Sans:wdth,wght@100..125,400..800&family=B612:ital,wght@0,400;0,700;1,400&family=B612+Mono:wght@400;700&display=swap';
export function loadFonts() {
  if (document.getElementById('pc-fonts')) return;
  const l = document.createElement('link'); l.id = 'pc-fonts'; l.rel = 'stylesheet'; l.href = FONTS; document.head.appendChild(l);
}

// the Footprint mark (docs/brand/porcelain): a globe, Sentinel-2's horizon circle around Munich, Munich as the pupil.
// Colours from --mk-globe / --mk-cap, so it is black on light pages and the dark twin on dark ones.
export const MARK = '<svg viewBox="2 2 60 60" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="var(--mk-globe)"/><path d="M34.7,8.0 L35.0,8.0 L35.4,7.9 L35.7,7.9 L36.0,7.9 L36.4,7.9 L36.7,7.9 L37.0,7.9 L37.4,7.9 L37.7,7.9 L38.0,8.0 L38.4,8.0 L38.7,8.0 L39.0,8.1 L39.4,8.2 L39.7,8.2 L40.0,8.3 L40.4,8.4 L40.7,8.5 L41.0,8.6 L41.3,8.7 L41.7,8.8 L42.0,8.9 L42.3,9.1 L42.6,9.2 L42.9,9.3 L43.3,9.5 L43.6,9.7 L43.9,9.8 L44.2,10.0 L44.5,10.2 L44.8,10.3 L45.0,10.5 L45.3,10.7 L45.6,10.9 L45.9,11.2 L46.1,11.4 L46.4,11.6 L46.7,11.8 L46.9,12.0 L47.2,12.3 L47.4,12.5 L47.6,12.8 L47.9,13.0 L48.1,13.2 L48.3,13.5 L48.5,13.8 L48.7,14.0 L48.9,14.3 L49.1,14.6 L49.3,14.8 L49.4,15.1 L49.6,15.4 L49.8,15.7 L49.9,16.0 L50.0,16.3 L50.2,16.6 L50.3,16.9 L50.4,17.2 L50.5,17.4 L50.6,17.8 L50.7,18.1 L50.8,18.4 L50.9,18.6 L50.9,18.9 L51.0,19.3 L51.0,19.6 L51.1,19.9 L51.1,20.2 L51.1,20.5 L51.1,20.8 L51.1,21.1 L51.1,21.4 L51.1,21.7 L51.1,21.9 L51.1,22.2 L51.0,22.5 L51.0,22.8 L50.9,23.1 L50.9,23.4 L50.8,23.7 L50.7,24.0 L50.6,24.2 L50.5,24.5 L50.4,24.8 L50.3,25.0 L50.2,25.3 L50.0,25.6 L49.9,25.8 L49.7,26.1 L49.6,26.3 L49.4,26.6 L49.2,26.8 L49.1,27.0 L48.9,27.2 L48.7,27.5 L48.5,27.7 L48.3,27.9 L48.1,28.1 L47.8,28.3 L47.6,28.5 L47.4,28.6 L47.1,28.8 L46.9,29.0 L46.6,29.2 L46.4,29.3 L46.1,29.5 L45.9,29.6 L45.6,29.8 L45.3,29.9 L45.0,30.0 L44.7,30.1 L44.4,30.2 L44.1,30.3 L43.8,30.4 L43.5,30.5 L43.2,30.6 L42.9,30.7 L42.6,30.7 L42.3,30.8 L42.0,30.8 L41.6,30.9 L41.3,30.9 L41.0,30.9 L40.6,30.9 L40.3,30.9 L40.0,30.9 L39.6,30.9 L39.3,30.9 L39.0,30.9 L38.6,30.9 L38.3,30.8 L38.0,30.8 L37.6,30.7 L37.3,30.7 L37.0,30.6 L36.6,30.5 L36.3,30.4 L36.0,30.3 L35.6,30.2 L35.3,30.1 L35.0,30.0 L34.7,29.9 L34.4,29.8 L34.0,29.6 L33.7,29.5 L33.4,29.3 L33.1,29.2 L32.8,29.0 L32.5,28.8 L32.2,28.7 L31.9,28.5 L31.6,28.3 L31.3,28.1 L31.1,27.9 L30.8,27.7 L30.5,27.5 L30.3,27.2 L30.0,27.0 L29.8,26.8 L29.5,26.6 L29.3,26.3 L29.0,26.1 L28.8,25.8 L28.6,25.6 L28.4,25.3 L28.2,25.1 L28.0,24.8 L27.8,24.5 L27.6,24.2 L27.4,24.0 L27.2,23.7 L27.1,23.4 L26.9,23.1 L26.8,22.8 L26.6,22.6 L26.5,22.3 L26.4,22.0 L26.2,21.7 L26.1,21.4 L26.1,21.1 L26.0,20.8 L25.9,20.5 L25.8,20.2 L25.7,19.9 L25.7,19.6 L25.6,19.3 L25.6,19.0 L25.6,18.7 L25.5,18.4 L25.5,18.1 L25.5,17.8 L25.5,17.5 L25.5,17.2 L25.6,16.9 L25.6,16.6 L25.6,16.3 L25.7,16.0 L25.7,15.7 L25.8,15.4 L25.9,15.1 L26.0,14.9 L26.1,14.6 L26.2,14.3 L26.3,14.1 L26.4,13.8 L26.5,13.5 L26.6,13.3 L26.8,13.0 L26.9,12.8 L27.1,12.5 L27.2,12.3 L27.4,12.0 L27.6,11.8 L27.8,11.6 L28.0,11.4 L28.2,11.2 L28.4,10.9 L28.6,10.7 L28.8,10.6 L29.1,10.4 L29.3,10.2 L29.5,10.0 L29.8,9.8 L30.0,9.7 L30.3,9.5 L30.6,9.3 L30.8,9.2 L31.1,9.1 L31.4,8.9 L31.7,8.8 L31.9,8.7 L32.2,8.6 L32.5,8.5 L32.8,8.4 L33.1,8.3 L33.5,8.2 L33.8,8.2 L34.1,8.1 L34.4,8.1 L34.7,8.0Z" fill="var(--mk-cap)"/><circle cx="39.12" cy="17.86" r="5.2" fill="var(--mk-globe)"/></svg>';
const GEAR = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="7.6" stroke-width="3.2" stroke-dasharray="2.98 2.99"/><circle cx="12" cy="12" r="6.1" stroke-width="1.6"/><circle cx="12" cy="12" r="2.4" stroke-width="1.6"/></svg>';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

// Links built from outside data (Wikidata, feeds, scraped pages) must be ordinary web links: a javascript: or data: link
// slipped into a source would otherwise run in this page when clicked. One guard for every page (each imports this file);
// the address is resolved the way the browser does (tabs and line breaks dropped) before its scheme is read.
const LINK_OK = new Set(['http:', 'https:', 'mailto:', 'tel:']);
export const webLink = u => typeof u === 'string' && /^https?:\/\/\S/i.test(u.trim());   // an absolute web address
if (typeof document !== 'undefined' && !window.__wwLinkGuard) {
  window.__wwLinkGuard = true;
  const stop = e => {
    const a = e.target.closest?.('a[href], a[*|href]');
    if (!a) return;
    const h = a.getAttribute('href') ?? a.getAttribute('xlink:href');
    let ok = false;
    try { ok = LINK_OK.has(new URL(h, location.href).protocol); } catch (err) { ok = false; }
    if (!ok) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  document.addEventListener('click', stop, true);
  document.addEventListener('auxclick', stop, true);
}

export function suiteNav(active) {
  return `<nav class="wtb-pages" aria-label="World Watch pages">${PAGES.map(([href, label]) =>
    `<a href="${href}"${label === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

// The bar's HTML. ctx: the page's own context (already HTML); search: an <input> (HTML) or ''; folds: side-panel
// buttons beside the mark (left) and beside Settings (right). The feeds pill is a link to Sources except on the map page,
// which opens its own list.
export function topBar({active, ctx = '', search = '', folds = false, feeds = 'link'}) {
  return `<a class="wtb-brand" href="/" aria-label="World Watch, the map">${MARK}<span class="wtb-wm">World Watch</span></a>
${folds ? '<button class="wtb-btn wtb-fold l" id="fold-l" aria-pressed="false" aria-label="Fold the left panel away" title="Fold the left panel away"><i></i></button>' : ''}
${suiteNav(active)}
<div class="wtb-ctx" id="wtb-ctx">${ctx}</div>
<div class="wtb-search" id="wtb-search">${search}</div>
<span class="wtb-clock" id="wtb-clock"></span>
${feeds === 'link' ? '<a class="wtb-feeds" id="wtb-feeds" href="/feeds" title="Every feed, its source and its last answer"><span class="u-dot"></span>Feeds</a>' : '<span id="wtb-feeds-slot"></span>'}
${folds ? '<button class="wtb-btn wtb-fold r" id="fold-r" aria-pressed="false" aria-label="Fold the right panel away" title="Fold the right panel away"><i></i></button>' : ''}
<button class="wtb-btn" id="wtb-gear" aria-label="Settings" title="Settings">${GEAR}</button>`;
}

// "03:08 UTC · 04:08 Munich"
export function startClock(el = document.getElementById('wtb-clock')) {
  if (!el) return;
  const two = n => String(n).padStart(2, '0');
  const draw = () => {
    const d = new Date(), m = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false}).format(d);
    const t = `<b>${two(d.getUTCHours())}:${two(d.getUTCMinutes())}</b> UTC · <b>${m}</b> Munich`;
    if (el.innerHTML !== t) el.innerHTML = t;
  };
  draw(); setInterval(draw, 10000);
}

// the feeds pill's words from /api/status: "37 of 45 ok · 3 failing · 2 late"; optional keys not set up are not counted
// as failing or late
export function feedsSummary(status, down = false) {
  if (down) return '<span class="u-dot failing"></span>Server not answering';
  if (!status) return '<span class="u-dot"></span>Connecting';
  // feeds asked only on request are not counted as ok (the Sources page shows them as "on request"), so every page
  // gives the same numbers
  const f = status.feeds || [], n = s => f.filter(x => x.state === s && (s === 'failing' || !x.req)).length;
  const ok = n('ok'), bad = n('failing'), late = n('late');
  return `<span class="u-dot ok"></span>${ok} of ${f.length} ok` + (bad ? `<span class="sep">·</span><span class="u-dot failing"></span>${bad} failing` : '')
    + (late ? `<span class="sep">·</span><span class="u-dot late"></span>${late} late` : '');
}

// pages without the map: the pill follows the light status every 30 s (and when the tab shows again)
export function watchFeeds(onStatus) {
  const el = document.getElementById('wtb-feeds'); let last = 0;
  const go = async () => {
    if (document.hidden) return;
    try { const r = await fetch('/api/status?lite=1', {cache: 'no-store'}); const s = await r.json(); last = Date.now(); if (el) el.innerHTML = feedsSummary(s); onStatus?.(s); }
    catch (e) { if (el && Date.now() - last > 70000) el.innerHTML = feedsSummary(null, true); }
  };
  go(); setInterval(go, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
}

// a whole page bar in one call, for pages without the map
export async function mountTopBar(el, opts) {
  loadFonts();
  el.classList.add('wtb'); el.innerHTML = topBar(opts);
  startClock(); if ((opts.feeds || 'link') === 'link') watchFeeds(opts.onStatus);
  document.getElementById('wtb-gear')?.addEventListener('click', async () => { const m = await import('./look.js'); m.openSettings(); });
  addEventListener('keydown', async e => { if (e.key === 'Escape') { const m = await import('./look.js'); m.closeSettings(); } });
}
export {esc};
