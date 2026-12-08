// Light along an undersea cable, for the open cable card (cables.js): how long light needs from one landing point to
// the others along the cable's drawn route.
// Computed, never measured: the drawn route's length divided by the speed of light in single-mode fibre
// (c / 1.4682, group index), so no equipment, routing or queueing delay is in it. TeleGeography draws routes
// schematically; where its drawing leaves pieces apart (often a land crossing) we join the nearest ends with a straight
// line and the time is "at least". Ported and simplified from the cable mock-up (docs/brand/cables-mock/index.html).
// Nothing moves: a moving pulse along the route was tried and dropped (owner, 2026-12-06: "just make the selected
// wire glow a lil"); the open cable glows softly on the map instead (cables.js).
import {esc} from './util.js';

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
// length (sum of the small steps).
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
  // the drawn pieces as point lists (bridges as great-circle points: drawn dashed on the map)
  const paths = parts.map(p => ({lon: p.dn.lon, lat: p.dn.lat, p}));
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
    paths.push({lon, lat, bridge: b});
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

let showAll = false;
// one row per landing point: its one-way time from the start along the drawn route, and "Times from here"
export function cardHtml(net, opts = {}) {
  const o = net.origin, f = net.far, gap = net.gapKm > 0.5;
  const shown = net.total > 0 ? msOf(net.total) : 0;
  const lands = net.listed ? net.order : [];
  const cut = showAll || lands.length <= 10 ? lands.length : 8;
  const row = (l, k) => {
    const d = net.dist[l.node], ok = isFinite(d), ge = ok && net.via[l.node] > 0.5 ? '≥ ' : '';
    return `<li data-k="${k}" class="${l === o ? 'org' : ''}${ok ? '' : ' off'}">
      <span class="cl-ln"><b>${esc(l.name)}</b><small>${esc(l.country)}${l.off > 25 ? ` · ${fmt(l.off)} km off the drawn route` : ''}</small></span>
      <span class="cl-ms">${ok ? `${ge}${fmtMs(msOf(d))} ms<small>${fmt(d)} km</small>` : 'not joined'}</span>
      ${l === o ? '<span class="cl-start">Start</span>' : ok ? `<button type="button" class="cl-from" data-act="clfrom:${net.lands.indexOf(l)}" title="Count the times from ${esc(l.name)}">Times from here</button>` : '<span></span>'}
    </li>`;
  };
  const [lit, glow] = stripPts(net, net.total);
  const ticks = net.order.filter(l => isFinite(net.dist[l.node])).map(l => { const x = stripX(net, net.dist[l.node]).toFixed(1); return `<line x1="${x}" x2="${x}" y1="${SY - 6}" y2="${SY + 6}"/>`; }).join('');
  const countries = new Set(net.lands.map(l => l.country).filter(Boolean)).size;
  return `<section class="cl" id="cablelight" data-gen="${net.gen}">
    <div class="cl-k">Light, one way <span class="cl-tag">computed, not measured</span></div>
    ${net.total > 0 ? `<div class="cl-num">${gap ? '<span class="cl-ge">≥</span>' : ''}<b>${fmtMs(shown)}</b><i>ms</i></div>
    <div class="cl-sub">${esc(o ? o.name : 'one end')} → ${esc(f ? f.name : 'the far end')} · ${fmt(net.total)} km of drawn route</div>
    ${gap ? `<p class="cl-gap">Includes ${fmt(net.gapKm)} km the drawing leaves out (pieces it shows apart, often a land crossing), bridged here in a straight line: the real route is longer, so the time is at least this.</p>` : ''}
    <svg class="cl-strip" viewBox="0 0 ${SW} 30" preserveAspectRatio="none" aria-hidden="true">
      <line class="cl-base" x1="${X0}" x2="${X1}" y1="${SY}" y2="${SY}"/><g class="cl-ticks">${ticks}</g>
      <polygon class="cl-glow" points="${glow}"/><polygon class="cl-lit" points="${lit}"/>
      <circle class="cl-head" cx="${X1}" cy="${SY}" r="3.2"/>
    </svg>
    <div class="cl-ax"><span>${esc(o ? o.name : '')}</span><span>c ÷ 1.4682 = ${fmt(KM_S)} km/s</span><span>${esc(f ? f.name : '')}</span></div>`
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
  if (m && net.lands[+m[1]]) { setOrigin(net, net.lands[+m[1]]); return true; }
  return false;
}
export const resetCard = () => { showAll = false; };

// map features for the highlight source (cables.js): straight bridges and the landing points, the start marked
export function features(net) {
  const f = net.paths.filter(p => p.bridge).map(p => ({type: 'Feature', geometry: {type: 'LineString', coordinates: p.lon.map((lo, i) => [lo, p.lat[i]])}, properties: {kind: 'gap'}}));
  for (const l of net.lands) f.push({type: 'Feature', geometry: {type: 'Point', coordinates: [l.lon, l.lat]}, properties: {kind: 'land', start: l === net.origin}});
  return f;
}
