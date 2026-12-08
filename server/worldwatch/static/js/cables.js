// Undersea internet cables; the ones named in fault or repair news are drawn in red
// (SubTel Forum's fault category and our news window, matched to TeleGeography's cable names; see cablefaults.py).
// Routes from TeleGeography's Submarine Cable Map (CC BY-NC-SA: private, non-commercial use), drawn schematically.
// An open cable card also shows the computed light-time along the route (cablelight.js) and the cable glows softly on
// the map; the highlight layers are shown only while a card is open. Nothing moves along it (owner, 2026-12-06).
import {ago, esc} from './util.js';
import {slot} from './map.js';
import * as light from './cablelight.js';

let data = null, info = null, faults = {}, faultInfo = null, names = new Map(), theMap = null;
let selId = null, net = null, isDark = false, mids = new Map();
const EMPTY = {type: 'FeatureCollection', features: []};
// the drawn pieces of one cable (TeleGeography lists some cables as several features)
const linesOf = id => (data?.features || []).filter(f => f.properties.id === id).flatMap(f => f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates]);
const hiLayers = ['ww-cable-hi-halo', 'ww-cable-hi-glow', 'ww-cable-hi', 'ww-cable-gap', 'ww-cable-land'];
// the open cable's own source: its route, the bridged gaps and its landing points (empty and hidden when none is open)
function highlight() {
  const m = theMap; if (!m?.getSource('ww-cable-light')) return;
  const feats = selId ? (data?.features || []).filter(f => f.properties.id === selId).map(f => ({type: 'Feature', geometry: f.geometry, properties: {kind: 'route'}})) : [];
  if (selId && net) feats.push(...light.features(net));
  m.getSource('ww-cable-light').setData(selId ? {type: 'FeatureCollection', features: feats} : EMPTY);
  for (const id of hiLayers) m.setLayoutProperty(id, 'visibility', selId ? 'visible' : 'none');
  colours();
}
// the glow's colour: the theme's accent; red for a cable named in fault news
function colours() {
  const m = theMap; if (!m?.getLayer('ww-cable-hi')) return;
  const bad = faults[selId?.slice(6)]?.state === 'problem';
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || (isDark ? '#0a84ff' : '#007aff');
  const c = bad ? (isDark ? '#ff6b86' : '#d70015') : accent;
  for (const id of ['ww-cable-hi', 'ww-cable-hi-glow', 'ww-cable-hi-halo']) m.setPaintProperty(id, 'line-color', c);
  m.setPaintProperty('ww-cable-hi-glow', 'line-opacity', isDark ? 0.34 : 0.22);
  m.setPaintProperty('ww-cable-hi-halo', 'line-opacity', isDark ? 0.12 : 0.08);
  m.setPaintProperty('ww-cable-gap', 'line-color', c);
  m.setPaintProperty('ww-cable-land', 'circle-color', c);
  m.setPaintProperty('ww-cable-land', 'circle-stroke-color', isDark ? '#000000' : '#ffffff');
}
const day = t => new Date(t * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});

export default {
  id: 'cables', title: 'Cables', color: ['#d70015', '#ff453a'], feeds: {cables: 21600, cable_faults: 1800}, layers: ['ww-cables'],
  about: () => 'Undersea internet cables; red where fault or repair news named them in the last 60 days.',
  addTo(map) {
    theMap = map;
    map.addSource('ww-cables', {type: 'geojson', data: {type: 'FeatureCollection', features: []}, maxzoom: 8, tolerance: 0.8});   // lines only: no need to tile them finer
    const first = slot(map, 'area');   // over the photos, sky pictures and GPS hexagons, under the place names
    map.addLayer({id: 'ww-cables', type: 'line', source: 'ww-cables',
      layout: {'line-sort-key': ['match', ['get', 'state'], 'problem', 2, 'restored', 1, 0]},
      paint: {'line-width': ['interpolate', ['linear'], ['zoom'], 1, ['match', ['get', 'state'], 'problem', 1.8, 'restored', 1.2, 0.6], 6, ['match', ['get', 'state'], 'problem', 3.2, 'restored', 2.2, 1.6]],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, ['match', ['get', 'state'], 'problem', 0.95, 'restored', 0.8, 0.4], 5, ['match', ['get', 'state'], 'problem', 0.95, 'restored', 0.8, 0.75]]}}, first);
    // the open cable, over the others (not clickable: clicks reach ww-cables underneath); hidden while no card is open
    map.addSource('ww-cable-light', {type: 'geojson', data: EMPTY});
    const hidden = {visibility: 'none'}, route = ['==', ['get', 'kind'], 'route'];
    // a soft glow in two widths (a wide faint halo, a narrower brighter band) under the line itself; nothing animates
    const glow = {...hidden, 'line-cap': 'round', 'line-join': 'round'};
    map.addLayer({id: 'ww-cable-hi-halo', type: 'line', source: 'ww-cable-light', filter: route, layout: glow,
      paint: {'line-width': ['interpolate', ['linear'], ['zoom'], 1, 12, 6, 20], 'line-blur': ['interpolate', ['linear'], ['zoom'], 1, 7, 6, 12]}}, first);
    map.addLayer({id: 'ww-cable-hi-glow', type: 'line', source: 'ww-cable-light', filter: route, layout: glow,
      paint: {'line-width': ['interpolate', ['linear'], ['zoom'], 1, 5, 6, 8], 'line-blur': ['interpolate', ['linear'], ['zoom'], 1, 2.5, 6, 4]}}, first);
    map.addLayer({id: 'ww-cable-hi', type: 'line', source: 'ww-cable-light', filter: route, layout: glow,
      paint: {'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 6, 3.2], 'line-opacity': 0.95}}, first);
    map.addLayer({id: 'ww-cable-gap', type: 'line', source: 'ww-cable-light', filter: ['==', ['get', 'kind'], 'gap'], layout: hidden,
      paint: {'line-width': 1.2, 'line-opacity': 0.8, 'line-dasharray': [2, 2]}}, first);
    map.addLayer({id: 'ww-cable-land', type: 'circle', source: 'ww-cable-light', filter: ['==', ['get', 'kind'], 'land'], layout: hidden,
      paint: {'circle-radius': ['case', ['get', 'start'], 5, 3], 'circle-stroke-width': ['case', ['get', 'start'], 2, 1.2]}}, first);
  },
  paint(map, dark) {
    map.setPaintProperty('ww-cables', 'line-color', ['match', ['get', 'state'], 'problem', dark ? '#ff453a' : '#d70015', 'restored', dark ? '#30d158' : '#248a3d', dark ? '#7d8a99' : '#6b7a8c']);
    isDark = dark; colours();
  },
  // a cable card opened or closed: the highlight now, the light-time once the card has the landing points (fill)
  select(id) {
    id = id && names.has(id) ? id : null;
    if (id === selId) return;
    selId = id; net = null; light.resetCard();
    highlight();
  },
  visible(v) { if (!v && selId) this.select(null); },
  act(name) {
    if (!net || !light.act(net, name)) return;
    const el = document.getElementById('cablelight');
    if (el) el.outerHTML = light.cardHtml(net, {landError: net.landError});
    highlight();
  },
  onData(feed, d) {
    if (feed === 'cable_faults') { faults = d.payload.cables || {}; faultInfo = d; }
    else { data = d.payload; info = d; names = new Map(data.features.map(f => [f.properties.id, f.properties.name])); mids = new Map(); }
  },
  render(map) {
    if (!data) return;
    const feats = data.features.map(f => ({...f, properties: {...f.properties, state: faults[f.properties.id.slice(6)]?.state || 'ok'}}));
    map.getSource('ww-cables').setData({type: 'FeatureCollection', features: feats});
  },
  count: () => Object.values(faults).filter(c => c.state === 'problem').length,   // the chip counts the red ones
  rows: () => Object.entries(faults).map(([id, c]) => ({id: 'cable:' + id, time: c.items[0].time, badge: c.state === 'restored' ? '✓' : '⚡',
    title: `${c.name}: ${c.items[0].title}`, meta: `${c.state === 'restored' ? 'Restored' : 'Fault or repair'} · ${c.items[0].source}, ${day(c.items[0].time)}`})),
  // the middle of the whole cable (mean of its points on the sphere, so a trans-Pacific cable lands in the Pacific):
  // a card opened from the list flies there and the whole route is in view
  locate(id) {
    if (mids.has(id)) return mids.get(id);
    const lines = linesOf(id); if (!lines.length) return null;
    let x = 0, y = 0, z = 0;
    for (const l of lines) for (const [lo, la] of l) { const a = lo * Math.PI / 180, b = la * Math.PI / 180; x += Math.cos(b) * Math.cos(a); y += Math.cos(b) * Math.sin(a); z += Math.sin(b); }
    const at = Math.hypot(x, y, z) < 1e-9 ? lines[0][0] : [Math.atan2(y, x) * 180 / Math.PI, Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI];
    mids.set(id, at);
    return at;
  },
  ring: () => 0,
  async fill() {
    const box = document.getElementById('cableabout'); if (!box || box.dataset.done) return;
    box.dataset.done = '1';
    let c; try { c = await fetch('/api/cable/' + box.dataset.cid).then(r => r.json()); } catch (e) { c = {error: 'no answer'}; }
    if (document.getElementById('cableabout') !== box) return;
    if (c.error) { box.innerHTML = `<p class="pic-wait">${esc(c.error)}</p>`; box.dataset.done = ''; return; }
    const lp = c.landing_points || [], id = 'cable:' + box.dataset.cid;
    let section = '';
    if (id === selId) {
      net = light.buildNet(linesOf(id), lp);
      net.landError = c.positions_error || (lp.length ? '' : 'TeleGeography lists no landing points for it');
      section = light.cardHtml(net, {landError: net.landError});
      highlight();
    }
    box.innerHTML = section + `<dl>
      ${c.owners ? `<dt>Owners</dt><dd>${esc(c.owners)}</dd>` : ''}
      ${c.length ? `<dt>Length</dt><dd>${esc(c.length)}</dd>` : ''}
      ${c.rfs ? `<dt>In service since</dt><dd>${esc(c.rfs)}${c.is_planned ? ' <span class="soft">(planned)</span>' : ''}</dd>` : ''}
      ${c.suppliers ? `<dt>Built by</dt><dd>${esc(c.suppliers)}</dd>` : ''}
      ${lp.length && !net?.listed ? `<dt>Lands at</dt><dd>${lp.map(p => esc(p.name)).join(' · ')} <span class="soft">(${lp.length} landing points, ${new Set(lp.map(p => p.country)).size} countries)</span></dd>` : ''}
      ${c.url ? `<dt>Website</dt><dd><a class="link" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.url.replace(/^https?:\/\//, ''))}</a></dd>` : ''}
    </dl>
    <p class="source">Owners, length, landing points and their positions: TeleGeography's Submarine Cable Map (CC BY-NC-SA, private use), read ${c.read ? ago(c.read) : 'just now'}.
      Light-time is computed by us, not measured: the drawn route's length divided by ${light.KM_S.toLocaleString('en-GB')} km/s (light in single-mode glass fibre, c ÷ 1.4682),
      shortest way along the drawing; each landing point sits at the nearest point of the drawn route. Real links add equipment, routing and queueing delay, and the cable's real path differs
      from TeleGeography's schematic drawing.</p>`;
  },
  owns: id => String(id).startsWith('cable:'),
  detail(id) {
    if (!names.has(id)) return null;
    const c = faults[id.slice(6)];
    return `<p class="eyebrow">Undersea cable${c ? ' · ' + (c.state === 'restored' ? 'reported restored' : 'fault or repair reported') : ''}</p><h2>${esc(names.get(id))}</h2>
      ${c ? `<ol class="stories">${c.items.map(i => `<li><span class="st"><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a><span class="by">${esc(i.source)} · ${day(i.time)}</span></span></li>`).join('')}</ol>` : ''}
      <div id="cableabout" data-cid="${esc(id.slice(6))}"><p class="pic-wait">Reading owners and landing points…</p></div>
      <a class="link" href="https://www.submarinecablemap.com/submarine-cable/${esc(id.slice(6))}" target="_blank" rel="noopener">This cable on the Submarine Cable Map</a>
      <p class="source">Marked because a headline names this cable together with a word like fault, cut, damage, repair or outage (SubTel Forum's fault and maintenance news, last 60 days, and our 6-hour news window), matched by name or acronym; read ${ago(faultInfo?.fetched)}. "Restored" when the newest headline says so. No free source states where along a cable the fault is, so the whole route is drawn; TeleGeography draws routes schematically. Cables with no such news are grey; that does not mean they are known to be working.</p>`;
  },
};
