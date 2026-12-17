// Drawing and measuring on the map: a line (distances), a circle (a range ring) or an area. A finished shape opens as a
// card like anything else on the map: its numbers, "What's inside" (asked from the server, every feed, also layers
// that are off), "Watch this area" (alerts, see alerts.js and watch.py), save, export as GeoJSON, delete.
// Distances are great-circle distances on a sphere of radius 6,371 km (within about 0.5 % of the true Earth); lines
// are drawn along those great circles, so what is drawn is what is measured.
import {$, ago, esc} from './util.js';

const R = 6371.0088, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const SRC = 'ww-draw';
let map = null, ctx = null, tool = null, pts = [], center = null, cursor = null, draft = null, shapes = [], kinds = [], check = null;
const inside = new Map();     // shape key -> {at, data} | {busy} | {error}
let dark = false;

// ---- geometry on the sphere ----
export function km([lon1, lat1], [lon2, lat2]) {
  const p1 = rad(lat1), p2 = rad(lat2), a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function bearing([lon1, lat1], [lon2, lat2]) {
  const p1 = rad(lat1), p2 = rad(lat2), dl = rad(lon2 - lon1);
  return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360;
}
function dest([lon, lat], brg, d) {
  const p1 = rad(lat), l1 = rad(lon), b = rad(brg), a = d / R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(a) + Math.cos(p1) * Math.sin(a) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(a) * Math.cos(p1), Math.cos(a) - Math.sin(p1) * Math.sin(p2));
  return [deg(l2), deg(p2)];
}
// points along the great circle from a to b; longitudes kept continuous (no jump at the date line)
function arc(a, b, n = 32) {
  const d = km(a, b) / R; if (d < 1e-6) return [a, b];
  const [l1, p1, l2, p2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])], out = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2), y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2), z = A * Math.sin(p1) + B * Math.sin(p2);
    let lon = deg(Math.atan2(y, x)); const lat = deg(Math.atan2(z, Math.hypot(x, y)));
    if (out.length) { const prev = out[out.length - 1][0]; while (lon - prev > 180) lon -= 360; while (lon - prev < -180) lon += 360; }
    out.push([lon, lat]);
  }
  return out;
}
const path = list => list.slice(1).reduce((acc, p, i) => { const seg = arc(list[i], p); if (acc.length) { const shift = acc[acc.length - 1][0] - seg[0][0]; return acc.concat(seg.slice(1).map(q => [q[0] + shift, q[1]])); } return seg; }, []);
function ring(c, r, n = 128) { const out = []; for (let i = 0; i <= n; i++) out.push(dest(c, i * 360 / n, r)); for (let i = 1; i < out.length; i++) { while (out[i][0] - out[i - 1][0] > 180) out[i][0] -= 360; while (out[i][0] - out[i - 1][0] < -180) out[i][0] += 360; } return out; }
// area of a ring on the sphere (the formula map libraries use; exact for great-circle edges is close enough here)
function areaKm2(list) {
  let s = 0;
  for (let i = 0; i < list.length; i++) { const a = list[i], b = list[(i + 1) % list.length]; s += rad(b[0] - a[0]) * (2 + Math.sin(rad(a[1])) + Math.sin(rad(b[1]))); }
  return Math.abs(s * R * R / 2);
}
const capKm2 = r => 2 * Math.PI * R * R * (1 - Math.cos(r / R));
const nf = (v, d = 0) => v.toLocaleString('en-GB', {maximumFractionDigits: d, minimumFractionDigits: 0});
const dist = k => k < 10 ? `${nf(k, 2)} km` : `${nf(k, k < 100 ? 1 : 0)} km`;
const nm = k => `${nf(k / 1.852, k < 100 ? 1 : 0)} nm`;
const area = a => a < 10 ? `${nf(a, 2)} km²` : `${nf(a, 0)} km²`;

// ---- what a shape is ----
const key = s => s ? (s.id ? 'shape:' + s.id : 'shape:draft') : null;
const get = id => id === 'shape:draft' ? draft : shapes.find(s => 'shape:' + s.id === id);
const geomOf = s => s.shape;
function measure(g) {
  if (g.type === 'line') {
    const segs = g.coords.slice(1).map((p, i) => ({d: km(g.coords[i], p), b: bearing(g.coords[i], p)}));
    return {total: segs.reduce((n, s) => n + s.d, 0), segs};
  }
  if (g.type === 'circle') return {r: g.radius_km, area: capKm2(g.radius_km), around: 2 * Math.PI * R * Math.sin(g.radius_km / R)};
  const per = g.coords.reduce((n, p, i) => n + km(p, g.coords[(i + 1) % g.coords.length]), 0);
  return {area: areaKm2(g.coords), per};
}
function features() {
  const f = [], add = (s, sel) => {
    const g = geomOf(s), watch = !!s.watch, k = key(s), draftish = !s.id;
    const props = {id: k, watch, draft: draftish, sel};
    if (g.type === 'line') {
      f.push({type: 'Feature', geometry: {type: 'LineString', coordinates: path(g.coords)}, properties: props});
      const m = measure(g); let run = 0;
      g.coords.forEach((p, i) => {
        f.push({type: 'Feature', geometry: {type: 'Point', coordinates: p}, properties: {...props, v: 1}});
        if (i) { run += m.segs[i - 1].d; const mid = arc(g.coords[i - 1], p, 2)[1];
          if (g.coords.length > 2) f.push({type: 'Feature', geometry: {type: 'Point', coordinates: mid}, properties: {...props, label: dist(m.segs[i - 1].d)}}); }
      });
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: g.coords[g.coords.length - 1]}, properties: {...props, label: `${dist(m.total)} · ${nm(m.total)}`, end: true}});
    } else if (g.type === 'circle') {
      const r = ring(g.center, g.radius_km);
      f.push({type: 'Feature', geometry: {type: 'Polygon', coordinates: [r]}, properties: props});
      f.push({type: 'Feature', geometry: {type: 'LineString', coordinates: arc(g.center, dest(g.center, 90, g.radius_km), 8)}, properties: {...props, spoke: true}});
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: g.center}, properties: {...props, v: 1}});
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: dest(g.center, 90, g.radius_km / 2)}, properties: {...props, label: dist(g.radius_km)}});
    } else {
      const closed = [...g.coords, g.coords[0]];
      f.push({type: 'Feature', geometry: {type: 'Polygon', coordinates: [path(closed)]}, properties: props});
      for (const p of g.coords) f.push({type: 'Feature', geometry: {type: 'Point', coordinates: p}, properties: {...props, v: 1}});
      const c = g.coords.reduce((a, p) => [a[0] + p[0] / g.coords.length, a[1] + p[1] / g.coords.length], [0, 0]);
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: c}, properties: {...props, label: area(measure(g).area)}});
    }
    if (s.name && s.id) {
      const at = g.type === 'circle' ? dest(g.center, 0, g.radius_km) : g.coords[0];
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: at}, properties: {...props, label: s.name, name: true}});
    }
  };
  const sel = ctx?.picked()?.id;
  for (const s of shapes) add(s, key(s) === sel);
  if (draft) add(draft, sel === 'shape:draft');
  // the shape being drawn, with the rubber band to the mouse
  if (tool === 'circle' && center) {
    const r = cursor ? km(center, cursor) : 0;
    if (r > 0) { f.push({type: 'Feature', geometry: {type: 'Polygon', coordinates: [ring(center, r)]}, properties: {id: 'live', draft: true}});
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: cursor}, properties: {id: 'live', label: `${dist(r)} · ${nm(r)}`}}); }
    f.push({type: 'Feature', geometry: {type: 'Point', coordinates: center}, properties: {id: 'live', v: 1}});
  } else if (tool && pts.length) {
    const list = cursor ? [...pts, cursor] : pts;
    if (list.length > 1) f.push({type: 'Feature', geometry: {type: 'LineString', coordinates: path(tool === 'polygon' && list.length > 2 ? [...list, list[0]] : list)}, properties: {id: 'live', draft: true}});
    for (const p of pts) f.push({type: 'Feature', geometry: {type: 'Point', coordinates: p}, properties: {id: 'live', v: 1}});
    if (cursor && list.length > 1) {
      const t = list.slice(1).reduce((n, p, i) => n + km(list[i], p), 0);
      f.push({type: 'Feature', geometry: {type: 'Point', coordinates: cursor}, properties: {id: 'live', label: tool === 'polygon' && list.length > 2 ? area(areaKm2(list)) : `${dist(t)} · ${nm(t)}`}});
    }
  }
  return {type: 'FeatureCollection', features: f};
}
const redrawMap = () => map?.getSource(SRC)?.setData(features());

// ---- the layer, in the shape every map layer has (main.js) ----
const INK = ['#18181b', '#f4f4f5'], WATCH = ['#0369a1', '#38bdf8'];
const B = k => ['to-boolean', ['get', k]];   // most features lack most flags: a missing one reads as false
export const shapesLayer = {
  id: 'shapes', title: 'Drawn shapes', color: INK, feeds: {}, local: true, layers: ['ww-draw-fill', 'ww-draw-case', 'ww-draw-line', 'ww-draw-dash', 'ww-draw-pt', 'ww-draw-label'],
  addTo(m) {
    map = m;
    m.addSource(SRC, {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
    m.addLayer({id: 'ww-draw-fill', type: 'fill', source: SRC, filter: ['==', ['geometry-type'], 'Polygon'], paint: {'fill-opacity': ['case', B('sel'), 0.12, 0.06]}});
    const dashed = ['any', B('draft'), B('spoke')];   // dashes in their own layer: a data-driven dash pattern is not safe in every MapLibre build
    m.addLayer({id: 'ww-draw-case', type: 'line', source: SRC, filter: ['!=', ['geometry-type'], 'Point'], paint: {'line-width': ['case', B('sel'), 5, 4], 'line-opacity': 0.55}});   // a casing, so the line reads on a photo and on a plain map
    m.addLayer({id: 'ww-draw-line', type: 'line', source: SRC, filter: ['all', ['!=', ['geometry-type'], 'Point'], ['!', dashed]], paint: {'line-width': ['case', B('sel'), 2.4, 1.6]}});
    m.addLayer({id: 'ww-draw-dash', type: 'line', source: SRC, filter: ['all', ['!=', ['geometry-type'], 'Point'], dashed], paint: {'line-width': 1.6, 'line-dasharray': [2, 1.5]}});
    m.addLayer({id: 'ww-draw-pt', type: 'circle', source: SRC, filter: ['==', ['get', 'v'], 1], paint: {'circle-radius': 3.5, 'circle-stroke-width': 1.5}});
    m.addLayer({id: 'ww-draw-label', type: 'symbol', source: SRC, filter: ['has', 'label'],
      layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': ['case', B('name'), 12, 11], 'text-allow-overlap': true,
        'text-offset': ['case', B('end'), ['literal', [0, -1.2]], B('name'), ['literal', [0, -1]], ['literal', [0, 0]]]},
      paint: {'text-halo-width': 1.6}});
  },
  paint(m, d) {
    dark = d;
    const c = ['case', B('watch'), WATCH[+d], INK[+d]];
    m.setPaintProperty('ww-draw-fill', 'fill-color', c);
    m.setPaintProperty('ww-draw-case', 'line-color', d ? '#09090b' : '#ffffff');
    m.setPaintProperty('ww-draw-line', 'line-color', c);
    m.setPaintProperty('ww-draw-dash', 'line-color', c);
    m.setPaintProperty('ww-draw-pt', 'circle-color', d ? '#18181b' : '#ffffff');
    m.setPaintProperty('ww-draw-pt', 'circle-stroke-color', c);
    m.setPaintProperty('ww-draw-label', 'text-color', c);
    m.setPaintProperty('ww-draw-label', 'text-halo-color', d ? '#09090b' : '#ffffff');
  },
  onData() {},
  render() { redrawMap(); },
  count: () => shapes.length,
  rows: () => [],
  owns: id => !!get(id),
  locate(id) { const s = get(id); if (!s) return null; const g = s.shape; return g.type === 'circle' ? g.center : g.coords[0]; },
  ring: () => 0,
  pick: p => { if (tool) return false; },
  select() { redrawMap(); },
  detail(id) { const s = get(id); return s ? card(s) : null; },
  act(name) { act(name); },
};

// ---- the card ----
function card(s) {
  const g = s.shape, m = measure(g), saved = !!s.id, k = key(s), what = {line: 'Measured line', circle: 'Circle', polygon: 'Area'}[g.type];
  let nums = '';
  if (g.type === 'line') {
    nums = `<dt>Length</dt><dd><b>${dist(m.total)}</b> · ${nm(m.total)}</dd><dt>Points</dt><dd>${g.coords.length}</dd>`
      + (m.segs.length > 1 ? `<dt>Legs</dt><dd>${m.segs.map((x, i) => `${i + 1}: ${dist(x.d)}, heading ${nf(x.b)}°`).join('<br>')}</dd>`
        : `<dt>Heading</dt><dd>${nf(m.segs[0].b)}° at the start (great circle)</dd>`);
  } else if (g.type === 'circle') {
    nums = `<dt>Radius</dt><dd><b>${dist(m.r)}</b> · ${nm(m.r)}</dd><dt>Area</dt><dd>${area(m.area)}</dd><dt>Around</dt><dd>${dist(m.around)}</dd>
      <dt>Centre</dt><dd>${g.center[1].toFixed(4)}, ${g.center[0].toFixed(4)}</dd>`;
  } else {
    nums = `<dt>Area</dt><dd><b>${area(m.area)}</b></dd><dt>Around</dt><dd>${dist(m.per)}</dd><dt>Corners</dt><dd>${g.coords.length}</dd>`;
  }
  const ins = g.type === 'line' ? '' : insideHtml(s, k);
  const watch = g.type === 'line' ? '' : watchHtml(s);
  return `<p class="eyebrow">${what} · ${saved ? (s.watch ? 'watching' : 'saved') : 'not saved'}</p><h2>${esc(s.name || what)}</h2>
    <dl>${nums}</dl>
    <p class="links draw-name"><input id="draw-name" type="text" maxlength="80" placeholder="Name it" value="${esc(s.name || '')}" aria-label="Name">
      <button class="btn" data-act="save">${saved ? 'Save' : 'Keep it'}</button></p>
    ${ins}${watch}
    <p class="links"><button class="btn" data-act="export">Export GeoJSON</button> <button class="btn" data-act="${saved ? 'delete' : 'discard'}">${saved ? 'Delete' : 'Discard'}</button></p>
    <p class="source">Measured along great circles on a sphere of radius 6,371 km (within about 0.5 % of the real Earth). nm = nautical miles.
      ${saved ? `Kept on this server (data/watch.db), so it shows on every computer that opens this map. Made ${ago(s.created)}.` : 'Only on this page until you keep it.'}</p>`;
}
const LAYER_TITLE = l => ctx?.title(l) || l;
function insideHtml(s, k) {
  const r = inside.get(k + '|' + JSON.stringify(s.shape));
  let body = '';
  if (!r) body = '<p class="soft">Everything the server holds right now, from every feed, also layers that are switched off.</p>';
  else if (r.busy) body = '<p class="soft">Looking…</p>';
  else if (r.error) body = `<p class="soft">${esc(r.error)}</p>`;
  else {
    const groups = Object.entries(r.data.counts).sort((a, b) => (ctx.order(a[0]) - ctx.order(b[0])) || b[1] - a[1]);
    body = groups.length ? groups.map(([layer, n]) => `<details class="inside-g"><summary><b>${nf(n)}</b> ${esc(LAYER_TITLE(layer))}</summary><ul class="pz-list">${
      (r.data.items[layer] || []).map(it => `<li><a href="#" data-open="${esc(JSON.stringify({layer: it.layer, id: it.id, lon: it.lon, lat: it.lat}))}">${esc(it.title)}</a> <span class="soft">· ${esc(it.sub || '')}</span></li>`).join('')
    }${n > (r.data.items[layer] || []).length ? `<li class="soft">and ${nf(n - r.data.items[layer].length)} more</li>` : ''}</ul></details>`).join('')
      : '<p class="soft">Nothing from our feeds inside it right now.</p>';
    body += `<p class="source">Asked ${ago(r.at / 1000)}. ${esc(r.data.note || '')}</p>`;
  }
  return `<section class="pz" id="draw-inside"><h3>What's inside <button class="btn sm" data-act="inside">${r && !r.busy ? 'Look again' : 'Look'}</button></h3>${body}</section>`;
}
const DEFAULT_KINDS = ['military', 'vip', 'warships', 'unrest', 'spikes', 'hotspots', 'quakes', 'navwarn', 'front'];
function watchHtml(s) {
  const on = new Set(s.id ? (s.kinds.length ? s.kinds : DEFAULT_KINDS) : DEFAULT_KINDS);
  const boxes = kinds.map(k => `<label class="draw-kind" title="${esc(k.note)}"><input type="checkbox" data-kind="${esc(k.id)}"${on.has(k.id) ? ' checked' : ''}> ${esc(k.label)}</label>`).join('');
  const state = s.watch ? (s.watching_since ? `Watching since ${ago(s.watching_since)}; the server looks every minute. New things inside appear under the bell at the top.`
    : 'Watching: the first look notes what is already inside (no alerts for that); from the next minute on, anything new inside is an alert.') : '';
  return `<section class="pz" id="draw-watch"><h3>Watch this area</h3>
    <p class="soft">Alerts when something new appears inside: an event the first time, an aircraft or ship when it enters. Nothing is sent anywhere; the alerts are on this map (and in your browser's notifications if you allow them).</p>
    <div class="draw-kinds">${boxes}</div>
    ${state ? `<p class="soft">${state}${check?.error ? ` <b>Last check failed:</b> ${esc(check.error)}` : ''}</p>` : ''}
    <p class="links">${s.watch ? '<button class="btn" data-act="watch">Save the changes</button> <button class="btn" data-act="unwatch">Stop watching</button>' : '<button class="btn" data-act="watch">Start watching</button>'}</p></section>`;
}

// ---- actions ----
const send = (url, method, body) => fetch(url, {method, headers: {'Content-Type': 'application/json', 'X-WW': '1'}, body: body && JSON.stringify(body)}).then(async r => {
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `The server answered ${r.status}.`); return d;
});
async function save(extra = {}) {
  const id = ctx.picked()?.id, s = get(id); if (!s) return;
  const name = $('#draw-name')?.value.trim() || s.name || '';
  const body = {id: s.id, name, shape: s.shape, watch: s.watch, kinds: s.kinds || [], ...extra};
  try {
    const out = await send('/api/shapes', 'POST', body);
    if (!s.id) draft = null;
    await load();
    ctx.pick({layer: 'shapes', id: 'shape:' + out.id});
  } catch (e) { alertCard(e.message); }
}
function alertCard(text) { const p = document.createElement('p'); p.className = 'soft draw-err'; p.textContent = text; $('#detail')?.append(p); }
async function act(name) {
  const id = ctx.picked()?.id, s = get(id); if (!s) return;
  if (name === 'save') return save();
  if (name === 'discard') { draft = null; ctx.pick(null); redrawMap(); return; }
  if (name === 'delete') {
    if (!$('#detail [data-act="delete"]')?.dataset.sure) { const b = $('#detail [data-act="delete"]'); b.dataset.sure = '1'; b.textContent = 'Delete: are you sure?'; return 'keep'; }
    try { await send('/api/shapes/' + s.id, 'DELETE'); } catch (e) { return alertCard(e.message); }
    await load(); ctx.pick(null); return;
  }
  if (name === 'export') {
    const g = s.shape, geom = g.type === 'line' ? {type: 'LineString', coordinates: g.coords} : g.type === 'polygon' ? {type: 'Polygon', coordinates: [[...g.coords, g.coords[0]]]} : {type: 'Polygon', coordinates: [ring(g.center, g.radius_km, 128)]};
    const fc = {type: 'FeatureCollection', features: [{type: 'Feature', geometry: geom, properties: {name: s.name || null, kind: g.type, ...(g.type === 'circle' ? {center: g.center, radius_km: g.radius_km} : {}), ...measure(g)}}]};
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(fc, null, 1)], {type: 'application/geo+json'}));
    a.download = (s.name || g.type).replace(/[^\w .-]+/g, '_') + '.geojson'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return;
  }
  if (name === 'inside') {
    const k = key(s) + '|' + JSON.stringify(s.shape);
    inside.set(k, {busy: true}); ctx.redraw();
    try { inside.set(k, {at: Date.now(), data: await send('/api/area', 'POST', {shape: s.shape})}); }
    catch (e) { inside.set(k, {error: e.message}); }
    ctx.redraw(); return;
  }
  if (name === 'watch' || name === 'unwatch') {
    const chosen = [...document.querySelectorAll('#draw-watch [data-kind]')].filter(x => x.checked).map(x => x.dataset.kind);
    if (name === 'watch' && !chosen.length) return alertCard('Pick at least one kind of thing to watch.');
    if (name === 'watch' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    return save({watch: name === 'watch', kinds: chosen.length ? chosen : s.kinds});
  }
}

// ---- drawing ----
function hint(text) { const h = $('#drawhint'); if (!h) return; h.hidden = !text; h.textContent = text || ''; }
const HINT = {line: 'Click to add points · double-click or Enter to finish · Backspace removes the last · Esc stops',
  circle: 'Click the centre, then click again at the edge · Esc stops', polygon: 'Click the corners · double-click or Enter to close the area · Backspace removes the last · Esc stops'};
export function startTool(t) {
  if (tool === t) return stopTool();
  tool = t; pts = []; center = null; cursor = null;
  map.doubleClickZoom.disable(); map.getCanvas().style.cursor = 'crosshair';
  hint(HINT[t]); buttons(); redrawMap();
}
export function stopTool() {
  if (!tool) return false;
  tool = null; pts = []; center = null; cursor = null;
  map.doubleClickZoom.enable(); map.getCanvas().style.cursor = '';
  hint(''); buttons(); redrawMap(); return true;
}
export const drawing = () => !!tool;
function finish() {
  if (tool === 'line' && pts.length >= 2) draft = {name: '', shape: {type: 'line', coords: pts.map(p => p.map(v => +v.toFixed(5)))}};
  else if (tool === 'polygon' && pts.length >= 3) draft = {name: '', shape: {type: 'polygon', coords: pts.map(p => p.map(v => +v.toFixed(5)))}};
  else if (tool === 'circle' && center && cursor && km(center, cursor) > 0.01) draft = {name: '', shape: {type: 'circle', center: center.map(v => +v.toFixed(5)), radius_km: +km(center, cursor).toFixed(3)}};
  else return;
  stopTool();
  ctx.pick({layer: 'shapes', id: 'shape:draft'});
  redrawMap();
}
const norm = ll => [((ll.lng + 540) % 360) - 180, ll.lat];
function onClick(e) {
  if (!tool) return;
  const p = norm(e.lngLat);
  if (tool === 'circle') { if (!center) { center = p; } else { cursor = p; finish(); } redrawMap(); return; }
  const last = pts[pts.length - 1];
  if (last) { const a = map.project(last), b = e.point; if (Math.hypot(a.x - b.x, a.y - b.y) < 4) return; }   // the second click of a double-click
  pts.push(p); redrawMap();
}
let moveFrame = 0;
function onMove(e) {
  if (!tool || (!pts.length && !center)) return;
  cursor = norm(e.lngLat);
  if (!moveFrame) moveFrame = requestAnimationFrame(() => { moveFrame = 0; redrawMap(); });
}
function onKey(e) {
  if (!tool || e.target.closest?.('input, textarea')) return;
  if (e.key === 'Enter') { e.preventDefault(); finish(); }
  else if (e.key === 'Backspace') { e.preventDefault(); pts.pop(); if (tool === 'circle') center = null; redrawMap(); }
}

// ---- the tool buttons and the list of saved shapes ----
function buttons() {
  for (const b of document.querySelectorAll('#drawbar [data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === tool);
  const n = $('#draw-n'); if (n) n.textContent = shapes.length ? String(shapes.length) : '';
}
function savedList() {
  const ul = $('#draw-list'); if (!ul) return;
  ul.innerHTML = shapes.length ? shapes.map(s => `<li data-sid="${s.id}"><b>${esc(s.name)}</b><span>${{line: 'Line', circle: 'Circle', polygon: 'Area'}[s.shape.type]}${s.watch ? ' · watching' : ''}</span></li>`).join('')
    : '<li class="empty">Nothing kept yet. Draw a line, a circle or an area and press "Keep it".</li>';
}
async function load() {
  try {
    const d = await fetch('/api/shapes', {cache: 'no-store'}).then(r => r.json());
    shapes = d.shapes || []; kinds = d.kinds || []; check = d.check;
  } catch (e) { /* the server is restarting: keep what we had */ }
  buttons(); savedList(); redrawMap(); ctx?.redraw();
}

export function initDraw(c) {
  ctx = c;
  map.on('click', onClick); map.on('mousemove', onMove);
  map.on('dblclick', e => { if (tool) { e.preventDefault(); finish(); } });
  addEventListener('keydown', onKey);
  $('#drawbar')?.addEventListener('click', e => {
    const t = e.target.closest('[data-tool]'); if (t) { startTool(t.dataset.tool); return; }
    if (e.target.closest('#draw-saved')) { const ul = $('#draw-list'); savedList(); ul.hidden = !ul.hidden; $('#draw-saved').setAttribute('aria-expanded', !ul.hidden); }
  });
  $('#draw-list')?.addEventListener('click', e => {
    const li = e.target.closest('li[data-sid]'); if (!li) return;
    $('#draw-list').hidden = true; $('#draw-saved').setAttribute('aria-expanded', 'false');
    ctx.pick({layer: 'shapes', id: 'shape:' + li.dataset.sid}, true);
  });
  addEventListener('click', e => { if (!e.target.closest('#drawbar')) { const ul = $('#draw-list'); if (ul && !ul.hidden) { ul.hidden = true; $('#draw-saved')?.setAttribute('aria-expanded', 'false'); } } });
  // links inside the card ("What's inside") open the item like a click on the map
  $('#detail')?.addEventListener('click', e => {
    const a = e.target.closest('[data-open]'); if (!a) return; e.preventDefault();
    try { ctx.open(JSON.parse(a.dataset.open)); } catch (err) { /* malformed: ignore */ }
  });
  load();
  setInterval(() => { if (!document.hidden && shapes.some(s => s.watch)) load(); }, 60000);
}
export const reloadShapes = load;
