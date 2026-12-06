// Light along an undersea cable, for the open cable card (cables.js): how long light needs from one landing point to
// the others along the cable's drawn route, and a slowed pulse of light running along it on the map.
// Computed, never measured: the drawn route's length divided by the speed of light in single-mode fibre
// (c / 1.4682, group index), so no equipment, routing or queueing delay is in it. TeleGeography draws routes
// schematically; where its drawing leaves pieces apart (often a land crossing) we join the nearest ends with a straight
// line and the time is "at least". Ported and simplified from the cable mock-up (docs/brand/cables-mock/index.html).
//
// The pulse is drawn on a canvas over the map (like the hijack streaks in netwatch.js), only while a cable card is
// open, and only when animations are allowed (prefs.moving()). The map itself is never asked to repaint for it;
// nothing runs and the canvas is hidden when no cable is open.
import {esc} from './util.js';
import {moving, fpsCap} from './prefs.js';

export const KM_S = 204190;                          // km/s: light in standard single-mode fibre, c / 1.4682
export const msOf = km => km / KM_S * 1000;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const fmt = (n, d = 0) => Number(n).toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d});
const fmtMs = ms => fmt(ms, ms < 10 ? 2 : 1);

function hav(lo1, la1, lo2, la2) {
  const a = la1 * D2R, b = la2 * D2R, dl = (la2 - la1) * D2R, dn = (lo2 - lo1) * D2R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dn / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const merc = la => Math.log(Math.tan(Math.PI / 4 + Math.max(-89.5, Math.min(89.5, la)) * D2R / 2));
const imerc = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * R2D;

// TeleGeography draws routes on a Mercator map, so a straight piece there is a rhumb line (and MapLibre draws it the
// same way, flat or on the globe). Pieces longer than half a degree are split along that line, which gives both the
// length (sum of the small steps) and the points the pulse is drawn through.
function densify(line) {
  const n = line.length, lon = [], lat = [], seg = [], kin = [], segLen = new Float64Array(Math.max(n - 1, 1));
  for (let i = 0; i < n - 1; i++) {
    const [lo1, la1] = line[i], la2 = line[i + 1][1];
    let lo2 = line[i + 1][0];
    if (lo2 - lo1 > 180) lo2 -= 360; else if (lo1 - lo2 > 180) lo2 += 360;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lo2 - lo1), Math.abs(la2 - la1)) / 0.5));
    const y1 = merc(la1), y2 = merc(la2);
    let pl = lo1, pa = la1, acc = 0;
    for (let s = 0; s < steps; s++) {
      const t = s / steps, lo = lo1 + (lo2 - lo1) * t, la = s === 0 || la1 === la2 ? la1 : imerc(y1 + (y2 - y1) * t);
      if (s > 0) acc += hav(pl, pa, lo, la);
      lon.push(lo); lat.push(la); seg.push(i); kin.push(acc); pl = lo; pa = la;
    }
    acc += hav(pl, pa, lo2, la2); segLen[i] = acc;
  }
  lon.push(line[n - 1][0]); lat.push(line[n - 1][1]); seg.push(n - 1); kin.push(0);
  return {lon, lat, seg, kin, segLen};
}

// shortest distances from src; via[v] = km of straight bridges on that shortest way (so a time can say "at least")
function dijkstra(adj, src) {
  const n = adj.length, dist = new Float64Array(n).fill(Infinity), via = new Float64Array(n);
  if (src < 0) return {dist, via};
  dist[src] = 0;
  const hk = [0], hv = [src];
  const sw = (i, j) => { let t = hk[i]; hk[i] = hk[j]; hk[j] = t; t = hv[i]; hv[i] = hv[j]; hv[j] = t; };
  while (hk.length) {
    const k = hk[0], u = hv[0], lk = hk.pop(), lv = hv.pop();
    if (hk.length) {
      hk[0] = lk; hv[0] = lv;
      for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r; if (m === i) break; sw(m, i); i = m; }
    }
    if (k > dist[u]) continue;
    for (const [v, w, br] of adj[u]) {
      const nd = k + w;
      if (nd < dist[v]) {
        dist[v] = nd; via[v] = via[u] + (br ? w : 0);
        hk.push(nd); hv.push(v); for (let i = hk.length - 1; i > 0;) { const p = (i - 1) >> 1; if (hk[p] <= hk[i]) break; sw(p, i); i = p; }
      }
    }
  }
  return {dist, via};
}

// The cable as a network: every vertex of its drawn pieces is a node, ends within 3 km are one node (TeleGeography
// splits routes at the antimeridian and at branching units). Pieces the drawing leaves apart are joined at their
// nearest ends (up to 900 km) with a straight bridge. Landing points sit at the node nearest to them.
// lines: [[lon, lat], ...] per drawn piece; lands: TeleGeography's landing list with lon/lat (null when not read).
export function buildNet(lines, lands) {
  const nodes = [], grid = new Map();
  const cell = (lon, lat) => [((Math.floor((lon + 180) * 10) % 3600) + 3600) % 3600, Math.floor(lat * 10)];   // lon 180 and -180 share a cell
  const nodeOf = (lon, lat) => {
    const [gx, gy] = cell(lon, lat);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = grid.get(((gx + dx + 3600) % 3600) + ',' + (gy + dy));
      if (a) for (const i of a) if (hav(lon, lat, nodes[i][0], nodes[i][1]) < 3) return i;
    }
    nodes.push([lon, lat]);
    const k = gx + ',' + gy; (grid.get(k) || grid.set(k, []).get(k)).push(nodes.length - 1);
    return nodes.length - 1;
  };
  const parts = [];
  for (const line of lines) {
    if (!line || line.length < 2) continue;
    const nid = new Int32Array(line.length);
    for (let i = 0; i < line.length; i++) nid[i] = nodeOf(line[i][0], line[i][1]);
    parts.push({nid, dn: densify(line)});
  }
  const adj = nodes.map(() => []);
  let drawnKm = 0;
  for (const p of parts) for (let i = 0; i < p.nid.length - 1; i++) {
    const a = p.nid[i], b = p.nid[i + 1], w = p.dn.segLen[i];
    drawnKm += w;
    if (a !== b) { adj[a].push([b, w, 0]); adj[b].push([a, w, 0]); }
  }
  // pieces the drawing leaves apart: join the nearest ends with a straight line (said so on the card)
  const par = nodes.map((_, i) => i);
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  adj.forEach((e, a) => e.forEach(([b]) => { par[find(a)] = find(b); }));
  const bridges = [];
  if (new Set(nodes.map((_, i) => find(i))).size > 1) {
    const cand = [];
    for (const e of new Set(parts.flatMap(p => [p.nid[0], p.nid[p.nid.length - 1]]))) {
      const best = new Map();
      for (let j = 0; j < nodes.length; j++) {
        const rj = find(j); if (rj === find(e)) continue;
        const d = hav(nodes[e][0], nodes[e][1], nodes[j][0], nodes[j][1]);
        const cur = best.get(rj); if (!cur || d < cur.d) best.set(rj, {a: e, b: j, d});
      }
      for (const v of best.values()) cand.push(v);
    }
    cand.sort((x, y) => x.d - y.d);
    for (const k of cand) {
      if (k.d > 900) break;
      const ra = find(k.a), rb = find(k.b);
      if (ra === rb) continue;
      par[ra] = rb; bridges.push(k); adj[k.a].push([k.b, k.d, 1]); adj[k.b].push([k.a, k.d, 1]);
    }
  }
  // landing points as TeleGeography lists them, at the nearest node; without a list, the open ends of the drawing
  const out = [], unplaced = [];
  for (const l of lands || []) {
    if (l.lon == null || l.lat == null || !nodes.length) { unplaced.push(l); continue; }
    let node = -1, off = Infinity;
    for (let i = 0; i < nodes.length; i++) { const d = hav(l.lon, l.lat, nodes[i][0], nodes[i][1]); if (d < off) { off = d; node = i; } }
    out.push({name: String(l.name || '').split(', ')[0], country: l.country || '', lon: l.lon, lat: l.lat, node, off});
  }
  const listed = out.length > 0;
  if (!listed) adj.forEach((e, i) => { if (e.length === 1) out.push({name: 'End of the drawn route', country: '', lon: nodes[i][0], lat: nodes[i][1], node: i, off: 0, anon: true}); });
  // the drawn pieces as point lists for the pulse (bridges as great-circle points), distances filled in by setOrigin
  const paths = parts.map(p => ({lon: p.dn.lon, lat: p.dn.lat, p, d: new Float64Array(p.dn.lon.length)}));
  for (const b of bridges) {
    const [lo1, la1] = nodes[b.a], [lo2, la2] = nodes[b.b], n = 16, lon = [], lat = [];
    const u = (lo, la) => [Math.cos(la * D2R) * Math.cos(lo * D2R), Math.cos(la * D2R) * Math.sin(lo * D2R), Math.sin(la * D2R)];
    const A = u(lo1, la1), B = u(lo2, la2);
    for (let i = 0; i <= n; i++) {
      const t = i / n, v = [0, 1, 2].map(j => A[j] * (1 - t) + B[j] * t);
      let lo = Math.atan2(v[1], v[0]) * R2D;
      if (lon.length) { const pr = lon[lon.length - 1]; while (lo - pr > 180) lo -= 360; while (lo - pr < -180) lo += 360; }
      lon.push(lo); lat.push(Math.atan2(v[2], Math.hypot(v[0], v[1])) * R2D);
    }
    paths.push({lon, lat, bridge: b, d: new Float64Array(n + 1)});
  }
  const net = {nodes, adj, parts, bridges, lands: out, unplaced, listed, paths, drawnKm, gen: 0};
  // start at one end of the longest landing-to-landing run: farthest landing from any landing, twice
  let start = out.length ? out[0] : null;
  if (out.length > 1) {
    const {dist} = dijkstra(adj, start.node);
    let bd = -1; for (const l of out) { const d = dist[l.node]; if (isFinite(d) && d > bd) { bd = d; start = l; } }
  }
  setOrigin(net, start);
  return net;
}

// light starts at this landing: distances, the far end, which way runs over a bridge, the order of the landings
export function setOrigin(net, land) {
  net.origin = land;
  const src = land ? land.node : net.parts.length ? net.parts[0].nid[0] : -1;
  const {dist, via} = dijkstra(net.adj, src);
  net.dist = dist; net.via = via;
  let far = null, fd = 0;
  for (const l of net.lands) { const d = dist[l.node]; if (isFinite(d) && d >= fd && l !== land) { fd = d; far = l; } }
  if (!far) for (let i = 0; i < dist.length; i++) if (isFinite(dist[i]) && dist[i] > fd) fd = dist[i];
  net.far = far; net.total = fd; net.gapKm = far ? via[far.node] : 0;
  const dd = l => isFinite(dist[l.node]) ? dist[l.node] : Infinity;
  net.order = net.lands.slice().sort((a, b) => dd(a) - dd(b) || a.name.localeCompare(b.name));
  // distance from the start of every point the pulse is drawn through
  let maxD = 0;
  for (const path of net.paths) {
    const d = path.d;
    if (path.bridge) {
      const {a, b, d: len} = path.bridge, n = d.length - 1;
      for (let i = 0; i <= n; i++) d[i] = Math.min(dist[a] + len * i / n, dist[b] + len * (1 - i / n));
    } else {
      const {nid, dn} = path.p;
      for (let i = 0; i < d.length; i++) {
        const s = dn.seg[i], na = nid[s];
        d[i] = s >= nid.length - 1 ? dist[na] : Math.min(dist[na] + dn.kin[i], dist[nid[s + 1]] + dn.segLen[s] - dn.kin[i]);
      }
    }
    for (const x of d) if (isFinite(x) && x > maxD) maxD = x;
  }
  net.maxD = Math.max(maxD, fd);
  net.gen++;
}

// ---- the card section ----
const SW = 400, X0 = 5, X1 = SW - 5, SY = 17;
// a line wider towards its head: the outline as SVG polygon points (as in the mock-up's graphs)
function taperPoly(P, wid) {
  const A = [], B = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const h = wid(i) / 2;
    A.push((P[i][0] - ty * h).toFixed(2) + ',' + (P[i][1] + tx * h).toFixed(2));
    B.push((P[i][0] + ty * h).toFixed(2) + ',' + (P[i][1] - tx * h).toFixed(2));
  }
  return A.concat(B.reverse()).join(' ');
}
const stripX = (net, km) => X0 + Math.min(1, km / (net.total || 1)) * (X1 - X0);
function stripPts(net, km) {
  const x = stripX(net, km);
  if (x <= X0 + 0.5) return ['', ''];
  const P = []; for (let i = 0; i <= 28; i++) P.push([X0 + (x - X0) * i / 28, SY]);
  const wd = i => 0.5 + 2.6 * Math.exp(-(x - P[i][0]) / 70);
  return [taperPoly(P, wd), taperPoly(P, i => wd(i) * 3.4)];
}

let showAll = false, cardOpts = {};
// one row per landing point: its one-way time from the start along the drawn route, and "Send light from here"
export function cardHtml(net, opts = {}) {
  cardOpts = opts;
  const o = net.origin, f = net.far, still = !moving(), gap = net.gapKm > 0.5;
  const shown = net.total > 0 ? msOf(net.total) : 0;
  const lands = net.listed ? net.order : [];
  const cut = showAll || lands.length <= 10 ? lands.length : 8;
  const row = (l, k) => {
    const d = net.dist[l.node], ok = isFinite(d), ge = ok && net.via[l.node] > 0.5 ? '≥ ' : '';
    return `<li data-k="${k}" class="${l === o ? 'org' : ''}${ok ? '' : ' off'}">
      <span class="cl-ln"><b>${esc(l.name)}</b><small>${esc(l.country)}${l.off > 25 ? ` · ${fmt(l.off)} km off the drawn route` : ''}</small></span>
      <span class="cl-ms">${ok ? `${ge}${fmtMs(msOf(d))} ms<small>${fmt(d)} km</small>` : 'not joined'}</span>
      ${l === o ? '<span class="cl-start">Start</span>' : ok ? `<button type="button" class="cl-from" data-act="clfrom:${net.lands.indexOf(l)}" title="Send light from ${esc(l.name)}">Send light from here</button>` : '<span></span>'}
    </li>`;
  };
  const [lit, glow] = still ? stripPts(net, net.total) : ['', ''];
  const ticks = net.order.filter(l => isFinite(net.dist[l.node])).map(l => { const x = stripX(net, net.dist[l.node]).toFixed(1); return `<line x1="${x}" x2="${x}" y1="${SY - 6}" y2="${SY + 6}"/>`; }).join('');
  const countries = new Set(net.lands.map(l => l.country).filter(Boolean)).size;
  return `<section class="cl" id="cablelight" data-gen="${net.gen}">
    <div class="cl-k">Light, one way <span class="cl-tag">computed, not measured</span>${still ? '' : `<span class="cl-tag" id="cl-slow"></span>`}</div>
    ${net.total > 0 ? `<div class="cl-num">${gap ? '<span class="cl-ge">≥</span>' : ''}<b>${fmtMs(shown)}</b><i>ms</i></div>
    <div class="cl-sub">${esc(o ? o.name : 'one end')} → ${esc(f ? f.name : 'the far end')} · ${fmt(net.total)} km of drawn route</div>
    ${gap ? `<p class="cl-gap">Includes ${fmt(net.gapKm)} km the drawing leaves out (pieces it shows apart, often a land crossing), bridged here in a straight line: the real route is longer, so the time is at least this.</p>` : ''}
    <svg class="cl-strip" viewBox="0 0 ${SW} 30" preserveAspectRatio="none" aria-hidden="true">
      <line class="cl-base" x1="${X0}" x2="${X1}" y1="${SY}" y2="${SY}"/><g class="cl-ticks">${ticks}</g>
      <polygon id="cl-glow" class="cl-glow" points="${glow}"/><polygon id="cl-lit" class="cl-lit" points="${lit}"/>
      <circle id="cl-head" class="cl-head" cx="${still ? X1 : X0}" cy="${SY}" r="3.2"${still ? '' : ' opacity="0"'}/>
    </svg>
    <div class="cl-ax"><span>${esc(o ? o.name : '')}</span><span id="cl-now">${still ? `c ÷ 1.4682 = ${fmt(KM_S)} km/s` : ''}</span><span>${esc(f ? f.name : '')}</span></div>`
    : `<p class="cl-gap">The drawn route is too short or not joined: no time to compute.</p>`}
    ${lands.length ? `<div class="cl-lh">Landings <span>${lands.length} landing point${lands.length === 1 ? '' : 's'}${countries ? `, ${countries} countr${countries === 1 ? 'y' : 'ies'}` : ''} · one-way time from ${esc(o ? o.name : 'the start')}</span></div>
    <ol class="cl-lands">${lands.slice(0, cut).map(row).join('')}</ol>
    ${lands.length > cut ? `<button type="button" class="cl-all" data-act="clall">Show all ${lands.length} landings</button>` : ''}` : ''}
    ${net.unplaced.length ? `<p class="cl-note">${net.unplaced.length} listed landing point${net.unplaced.length === 1 ? ' has' : 's have'} no position in TeleGeography's data: ${net.unplaced.map(l => esc(l.name)).join(' · ')}.</p>` : ''}
    ${!net.listed ? `<p class="cl-note">${esc(opts.landError || 'No landing points listed')}: the time runs between the open ends of the drawn route.</p>` : ''}
  </section>`;
}
export function act(net, name) {
  if (name === 'clall') { showAll = true; return true; }
  const m = /^clfrom:(\d+)$/.exec(name);
  if (m && net.lands[+m[1]]) { setOrigin(net, net.lands[+m[1]]); restart(); return true; }
  return false;
}
export const resetCard = () => { showAll = false; };

// map features for the highlight source (cables.js): straight bridges and the landing points, the start marked
export function features(net) {
  const f = net.paths.filter(p => p.bridge).map(p => ({type: 'Feature', geometry: {type: 'LineString', coordinates: p.lon.map((lo, i) => [lo, p.lat[i]])}, properties: {kind: 'gap'}}));
  for (const l of net.lands) f.push({type: 'Feature', geometry: {type: 'Point', coordinates: [l.lon, l.lat]}, properties: {kind: 'land', start: l === net.origin}});
  return f;
}

// ---- the pulse on the map ----
let theMap = null, cv = null, raf = 0, cur = null, t0 = 0, lastDraw = -1e9, col = {dark: true, rgb: '140,196,255'};
let viewKey = '', viewVer = 0, globe = false, cLon = 0, refs = null;
const STEPS = 22;
const buckets = Array.from({length: STEPS}, () => ({xy: new Float32Array(256), n: 0}));
const trail = {xy: new Float32Array(1024), n: 0};
const push = (b, x1, y1, x2, y2) => {
  if (b.n + 4 > b.xy.length) { const a = new Float32Array(b.xy.length * 2); a.set(b.xy); b.xy = a; }
  b.xy[b.n++] = x1; b.xy[b.n++] = y1; b.xy[b.n++] = x2; b.xy[b.n++] = y2;
};
let sprite = null;
function headSprite(dpr) {
  const key = col.rgb + col.dark + dpr;
  if (sprite?.key === key) return sprite;
  const r = 9, n = Math.ceil(r * 2 * dpr) + 2, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), m = n / 2, gr = g.createRadialGradient(m, m, 0, m, m, r * dpr);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.32, `rgba(${col.rgb},0.9)`); gr.addColorStop(1, `rgba(${col.rgb},0)`);
  g.fillStyle = gr; g.beginPath(); g.arc(m, m, r * dpr, 0, 2 * Math.PI); g.fill();
  return (sprite = {key, c, size: n / dpr});
}
const hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h).trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).join(',') : null; };

export function attach(map) {
  theMap = map;
  cv = document.createElement('canvas');
  cv.className = 'cl-canvas';
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;display:none';
  map.getContainer().appendChild(cv);
}
// the colour of the light: the theme's accent (red for a cable with fault news), read when the look changes
export function setColor(hex, dark) {
  col = {dark, rgb: hexRgb(hex) || (dark ? '140,196,255' : '29,78,216')};
  if (cur && !raf) raf = requestAnimationFrame(frame);
}
// the pace: 3 to 6.5 s from the start to the far end, whatever the length; the card states how much slower that is
const durOf = net => 3000 + 3500 * Math.min(1, net.total / 20000);
export function slowBy(net) { const n = durOf(net) / Math.max(1e-6, msOf(net.total)); const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; }
function restart() { t0 = performance.now() + 250; refs = null; viewKey = ''; if (cur && !raf) raf = requestAnimationFrame(frame); }
export function start(net) { cur = net; restart(); }
export function stop() {
  cur = null; refs = null;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  if (cv) { cv.style.display = 'none'; cv.width = cv.width; }
}
// animations switched on or off while a card is open: the card's section changes too (pace tag, strip), the loop restarts
document.addEventListener('ww-motion', () => {
  const root = document.getElementById('cablelight');
  if (cur && root) { root.outerHTML = cardHtml(cur, cardOpts); refs = null; }
  if (cur && !raf) raf = requestAnimationFrame(frame);
});

// a point of a path on screen (null when behind the globe), worked out once per view and only when needed
function vtx(path, i) {
  if (path.ver !== viewVer) {
    path.ver = viewVer;
    if (!path.ok) { const n = path.lon.length; path.ok = new Int8Array(n); path.sx = new Float32Array(n); path.sy = new Float32Array(n); path.L = new Float64Array(n); } else path.ok.fill(0);
  }
  if (!path.ok[i]) {
    let lon = path.lon[i];
    const lat = path.lat[i];
    if (globe) {
      const hidden = theMap.transform.isLocationOccluded ? theMap.transform.isLocationOccluded({lng: lon, lat}) : false;
      if (hidden) { path.ok[i] = -1; return false; }
    } else lon += 360 * Math.round((cLon - lon) / 360);     // the world copy nearest the middle of the screen
    const s = theMap.project([lon, lat]);
    if (!isFinite(s.x) || !isFinite(s.y)) { path.ok[i] = -1; return false; }
    path.sx[i] = s.x; path.sy[i] = s.y; path.L[i] = lon; path.ok[i] = 1;
  }
  return path.ok[i] === 1;
}

function frame(t) {
  raf = 0;
  if (!theMap || !cv) return;
  const net = cur, go = !!net && net.total > 0 && moving();
  if (go && t - lastDraw < 1000 / fpsCap() - 2) { raf = requestAnimationFrame(frame); return; }   // frame cap (prefs fps)
  lastDraw = t;
  const disp = go ? '' : 'none'; if (cv.style.display !== disp) cv.style.display = disp;          // an empty canvas still costs compositing
  if (!go) { tickCard(net, null); return; }
  const box = theMap.getContainer(), w = box.clientWidth, h = box.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const c = theMap.getCenter(), isGlobe = theMap.getProjection?.()?.type === 'globe';
  const key = [c.lng, c.lat, theMap.getZoom(), theMap.getBearing(), theMap.getPitch(), w, h, isGlobe].join();
  if (key !== viewKey) { viewKey = key; viewVer++; globe = isGlobe; cLon = c.lng; }
  // where the light is: the far end after `dur`, then the tail drains into the ends, a short pause, again
  const dur = durOf(net), speed = net.total / dur, T = net.total * 0.16, drain = T / speed, cycle = dur + drain + 900;
  const el = Math.max(0, t - t0) % cycle, P = el * speed;
  for (const b of buckets) b.n = 0;
  trail.n = 0;
  const heads = [], bw = T / STEPS;
  for (const path of net.paths) {
    const d = path.d;
    for (let i = 0; i < d.length - 1; i++) {
      const d1 = d[i], d2 = d[i + 1], lo = Math.min(d1, d2);
      if (!(lo <= P)) continue;                       // not reached yet (or not joined: Infinity)
      if (!vtx(path, i) || !vtx(path, i + 1)) continue;
      if (!globe && Math.abs(path.L[i] - path.L[i + 1]) > 180) continue;   // a piece across the edge of the world copy
      const ax = path.sx[i], ay = path.sy[i], bx = path.sx[i + 1], by = path.sy[i + 1];
      const at = dv => { const q = d2 === d1 ? 1 : (dv - d1) / (d2 - d1); return [ax + (bx - ax) * q, ay + (by - ay) * q]; };
      const hi = Math.min(Math.max(d1, d2), P);
      const [p1x, p1y] = at(lo), [p2x, p2y] = at(hi);
      push(trail, p1x, p1y, p2x, p2y);                  // the part the light has passed stays lit
      if (Math.max(d1, d2) > P && d1 !== d2) heads.push(at(P));
      const cLo = Math.max(lo, P - T);
      if (cLo < hi) {                                   // the comet: thin far behind, full width at the head
        const k0 = Math.max(0, Math.floor((P - hi) / bw)), k1 = Math.min(STEPS - 1, Math.floor((P - cLo) / bw - 1e-9));
        for (let k = k0; k <= k1; k++) {
          const a = Math.max(cLo, P - bw * (k + 1)), b = Math.min(hi, P - bw * k);
          if (b <= a) continue;
          const [qx, qy] = at(a), [rx, ry] = at(b);
          push(buckets[k], qx, qy, rx, ry);
        }
      }
    }
  }
  const rgb = col.rgb;
  x.lineCap = 'round'; x.lineJoin = 'round';
  x.globalCompositeOperation = col.dark ? 'lighter' : 'source-over';
  const stroke = (b, style, width) => {
    if (!b.n) return;
    x.beginPath();
    for (let i = 0; i < b.n; i += 4) { x.moveTo(b.xy[i], b.xy[i + 1]); x.lineTo(b.xy[i + 2], b.xy[i + 3]); }
    x.strokeStyle = style; x.lineWidth = width; x.stroke();
  };
  stroke(trail, `rgba(${rgb},${col.dark ? 0.55 : 0.75})`, 1.6);
  for (let k = STEPS - 1; k >= 0; k--) {
    const q = 1 - (k + 0.5) / STEPS, a = q ** 1.6, wd = 0.6 + 2.6 * q ** 1.4;
    stroke(buckets[k], `rgba(${rgb},${((col.dark ? 0.2 : 0.34) * a).toFixed(3)})`, wd * 3.2);
    stroke(buckets[k], `rgba(${q > 0.85 ? '255,255,255' : rgb},${(0.35 + 0.65 * a).toFixed(3)})`, wd);   // white-hot at the head
  }
  const sp = headSprite(dpr);
  for (const [hx, hy] of heads) x.drawImage(sp.c, hx - sp.size / 2, hy - sp.size / 2, sp.size, sp.size);
  // a landing point lights up with a widening ring when the light reaches it
  x.lineWidth = 1.5;
  for (const l of net.lands) {
    const dl = net.dist[l.node]; if (!isFinite(dl) || dl > P) continue;
    const age = (P - dl) / speed; if (age > 900) continue;
    if (globe && theMap.transform.isLocationOccluded?.({lng: l.lon, lat: l.lat})) continue;
    let lon = l.lon; if (!globe) lon += 360 * Math.round((cLon - lon) / 360);
    const s = theMap.project([lon, l.lat]), q = age / 900;
    x.strokeStyle = `rgba(${rgb},${(0.9 * (1 - q) ** 1.5).toFixed(3)})`;
    x.beginPath(); x.arc(s.x, s.y, 3 + 15 * (1 - (1 - q) ** 2), 0, 2 * Math.PI); x.stroke();
  }
  x.globalCompositeOperation = 'source-over';
  tickCard(net, Math.min(P, net.total));
  raf = requestAnimationFrame(frame);
}

// the card follows the light: where it is now, its streak in the strip, the landings it has reached
function tickCard(net, km) {
  const root = document.getElementById('cablelight');
  if (!root || !net || +root.dataset.gen !== net.gen) { refs = null; return; }
  if (!refs || refs.root !== root) {
    refs = {root, now: root.querySelector('#cl-now'), lit: root.querySelector('#cl-lit'), glow: root.querySelector('#cl-glow'), head: root.querySelector('#cl-head'),
      slow: root.querySelector('#cl-slow'), rows: [...root.querySelectorAll('.cl-lands li[data-k]')], on: [], txt: ''};
    if (refs.slow) refs.slow.textContent = `light slowed 1:${fmt(slowBy(net))}`;
  }
  if (km == null) return;
  const txt = `light now at ${fmtMs(msOf(km))} ms`;
  if (refs.now && txt !== refs.txt) { refs.now.textContent = txt; refs.txt = txt; }
  const [lit, glow] = stripPts(net, km);
  refs.lit?.setAttribute('points', lit); refs.glow?.setAttribute('points', glow);
  if (refs.head) { refs.head.setAttribute('cx', stripX(net, km).toFixed(1)); refs.head.setAttribute('opacity', km > 0 ? '1' : '0'); }
  for (const r of refs.rows) {
    const l = net.order[+r.dataset.k], on = !!l && (l === net.origin || net.dist[l.node] <= km + 0.01);
    if (refs.on[r.dataset.k] !== on) { refs.on[r.dataset.k] = on; r.classList.toggle('lit', on); }
  }
}
