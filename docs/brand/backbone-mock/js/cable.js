// Undersea cables: computed light-time along the drawn route, and the selected cable's soft glow.
// Light-time = drawn route length / 204,190 km/s (c / 1.4682, single-mode fibre). Pieces the drawing leaves apart
// are bridged straight and the time is then a lower bound ("at least").
import {S, D2R, hav, REDUCE} from './util.js';
import {place} from './fx.js';

export let C = [], L = [], META = {};
const landById = new Map(), landGrid = new Map(), isoOf = new Map(), byId = new Map();
export const KMMS = 204.19;   // km of fibre light travels in a millisecond
const merc = la => Math.log(Math.tan(Math.PI / 4 + la * D2R / 2));
const imerc = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;

export function initCables(cj, lj) {
  C = cj.cables; L = lj; META = {read: cj.read, faults_read: cj.faults_read};
  L.forEach((l, i) => { landById.set(l[3], i); const k = Math.floor(l[0]) + ',' + Math.floor(l[1]); (landGrid.get(k) || landGrid.set(k, []).get(k)).push(i); });
  C.forEach((c, i) => { byId.set(c.id, i); c.fault = !!(c.f && c.f.state === 'problem'); if (c.d?.landing) for (const [, , country, iso] of c.d.landing) if (iso && !isoOf.has(country)) isoOf.set(country, iso); });
}
export const cableIndex = id => byId.get(id);

export function densify(flat) {
  const n = flat.length / 2, lon = [], lat = [], seg = [], kin = [], segLen = new Float64Array(Math.max(n - 1, 1));
  for (let i = 0; i < n - 1; i++) {
    const lo1 = flat[2 * i], la1 = flat[2 * i + 1], la2 = flat[2 * i + 3];
    let lo2 = flat[2 * i + 2];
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
  lon.push(flat[2 * n - 2]); lat.push(flat[2 * n - 1]); seg.push(n - 1); kin.push(0);
  return {lon, lat, seg, kin, segLen};
}
function dijkstra(adj, src) {
  const n = adj.length, dist = new Float64Array(n).fill(Infinity);
  if (src < 0) return dist;
  dist[src] = 0;
  const hk = [0], hv = [src];
  const sw = (i, j) => { let t = hk[i]; hk[i] = hk[j]; hk[j] = t; t = hv[i]; hv[i] = hv[j]; hv[j] = t; };
  while (hk.length) {
    const k = hk[0], u = hv[0], lk = hk.pop(), lv = hv.pop();
    if (hk.length) { hk[0] = lk; hv[0] = lv; for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r; if (m === i) break; sw(m, i); i = m; } }
    if (k > dist[u]) continue;
    for (const [v, w] of adj[u]) { const nd = k + w; if (nd < dist[v]) { dist[v] = nd; hk.push(nd); hv.push(v); for (let i = hk.length - 1; i > 0;) { const p = (i - 1) >> 1; if (hk[p] <= hk[i]) break; sw(p, i); i = p; } } }
  }
  return dist;
}
function nearestNode(nodes, lon, lat) { let b = -1, bd = Infinity; for (let i = 0; i < nodes.length; i++) { const d = hav(lon, lat, nodes[i][0], nodes[i][1]); if (d < bd) { bd = d; b = i; } } return [b, bd]; }
function landingsNear(lon, lat, km) {
  const out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const a = landGrid.get((Math.floor(lon) + dx) + ',' + (Math.floor(lat) + dy)); if (a) for (const i of a) if (hav(lon, lat, L[i][0], L[i][1]) <= km) out.push(i); }
  return out;
}
function countryIso(name) { const parts = name.split(', '); for (let k = 1; k < parts.length; k++) { const c = parts.slice(k).join(', '); if (isoOf.has(c)) return [c, isoOf.get(c)]; } return [parts.slice(1).join(', ') || name, '']; }

const nets = new Map();
export function buildNet(ci) {
  if (nets.has(ci)) return nets.get(ci);
  const c = C[ci], nodes = [], grid = new Map();
  const nodeOf = (lon, lat) => {
    const gx = Math.floor(lon * 10), gy = Math.floor(lat * 10);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const a = grid.get((gx + dx) + ',' + (gy + dy)); if (a) for (const i of a) if (hav(lon, lat, nodes[i][0], nodes[i][1]) < 3) return i; }
    nodes.push([lon, lat]); const k = gx + ',' + gy; (grid.get(k) || grid.set(k, []).get(k)).push(nodes.length - 1); return nodes.length - 1;
  };
  const parts = [];
  for (const flat of c.p) { if (flat.length < 4) continue; const n = flat.length / 2, nid = new Int32Array(n); for (let i = 0; i < n; i++) nid[i] = nodeOf(flat[2 * i], flat[2 * i + 1]); parts.push({flat, nid, dn: densify(flat)}); }
  const adj = nodes.map(() => []);
  for (const p of parts) for (let i = 0; i < p.nid.length - 1; i++) { const a = p.nid[i], b = p.nid[i + 1]; if (a !== b) { adj[a].push([b, p.dn.segLen[i]]); adj[b].push([a, p.dn.segLen[i]]); } }
  const par = nodes.map((_, i) => i), find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  adj.forEach((e, a) => e.forEach(([b]) => { par[find(a)] = find(b); }));
  const bridges = [];
  if (new Set(nodes.map((_, i) => find(i))).size > 1) {
    const ends = new Set(); for (const p of parts) { ends.add(p.nid[0]); ends.add(p.nid[p.nid.length - 1]); }
    const cand = [];
    for (const e of ends) { const best = new Map(); for (let j = 0; j < nodes.length; j++) { const rj = find(j); if (rj === find(e)) continue; const d = hav(nodes[e][0], nodes[e][1], nodes[j][0], nodes[j][1]); const cur = best.get(rj); if (!cur || d < cur.d) best.set(rj, {a: e, b: j, d}); } for (const v of best.values()) cand.push(v); }
    cand.sort((x, y) => x.d - y.d);
    for (const k of cand) { if (k.d > 900) break; const ra = find(k.a), rb = find(k.b); if (ra === rb) continue; par[ra] = rb; bridges.push(k); adj[k.a].push([k.b, k.d]); adj[k.b].push([k.a, k.d]); }
  }
  const lands = [];
  if (c.d?.landing) {
    for (const [id, name, country, iso] of c.d.landing) { const li = landById.get(id); if (li === undefined) continue; const [node, off] = nearestNode(nodes, L[li][0], L[li][1]); lands.push({li, name: name.split(', ')[0], country, iso: iso || '', node, off}); }
  } else {
    const seen = new Set();
    for (const p of parts) for (const k of [0, p.nid.length - 1]) { const nd = nodes[p.nid[k]]; for (const li of landingsNear(nd[0], nd[1], 10)) { if (seen.has(li)) continue; seen.add(li); const [country, iso] = countryIso(L[li][2]); lands.push({li, name: L[li][2].split(', ')[0], country, iso, node: p.nid[k], off: hav(nd[0], nd[1], L[li][0], L[li][1])}); } }
  }
  const net = {ci, nodes, adj, parts, bridges, lands, fromList: !!c.d?.landing};
  let start = lands.length ? lands[0].node : parts.length ? parts[0].nid[0] : -1;
  const far = dist => { let b = null, bd = -1; for (const l of lands) { const d = dist[l.node]; if (isFinite(d) && d > bd) { bd = d; b = l; } } return b; };
  if (lands.length > 1) { const a = far(dijkstra(adj, start)); if (a) start = a.node; }
  setOrigin(net, lands.find(l => l.node === start) || null, start);
  nets.set(ci, net);
  return net;
}
export function setOrigin(net, land, node) {
  net.origin = land; net.originNode = land ? land.node : node;
  net.dist = dijkstra(net.adj, net.originNode);
  let fl = null, fd = 0;
  for (const l of net.lands) { const d = net.dist[l.node]; if (isFinite(d) && d >= fd) { fd = d; fl = l; } }
  if (!fl || fd === 0) for (let i = 0; i < net.dist.length; i++) if (isFinite(net.dist[i]) && net.dist[i] > fd) fd = net.dist[i];
  net.far = fl; net.total = fd;
  net.gapKm = net.bridges.reduce((s, b) => s + (isFinite(net.dist[b.a]) ? b.d : 0), 0);
  const dd = l => isFinite(net.dist[l.node]) ? net.dist[l.node] : Infinity;
  net.order = net.lands.slice().sort((a, b) => dd(a) - dd(b));
  // distance from the start of every drawn point
  for (const p of net.parts) {
    const dn = p.dn, n = p.nid.length, pd = new Float64Array(dn.lon.length);
    for (let j = 0; j < dn.lon.length; j++) {
      const s = dn.seg[j];
      if (s >= n - 1) { pd[j] = net.dist[p.nid[n - 1]]; continue; }
      const a = p.nid[s], b = p.nid[s + 1];
      pd[j] = Math.min(net.dist[a] + dn.kin[j], net.dist[b] + dn.segLen[s] - dn.kin[j]);
    }
    p.pd = pd;
  }
  net.t0 = performance.now() + 500;
}
export const msOf = km => km / KMMS;
// draw the selected cable glowing softly: a wide faint halo, a narrower brighter band, the line itself. Nothing moves
// along it (owner, 6 Dec 2026: "just make the selected wire glow a lil"). Gaps in the drawing are bridged dashed.
export function drawCable(ctx, net, rgbCol, dark) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const runs = [];
  for (const p of net.parts) {
    const scr = []; for (let j = 0; j < p.dn.lon.length; j++) scr.push(place(p.dn.lon[j], p.dn.lat[j], 0));
    runs.push(scr);
  }
  const route = () => {
    ctx.beginPath();
    for (const scr of runs) { let pen = false; for (const q of scr) { if (!q) { pen = false; continue; } if (pen) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); pen = true; } }
  };
  if (dark) ctx.globalCompositeOperation = 'lighter';
  for (const [w, a] of dark ? [[11, 0.06], [6, 0.11], [3, 0.2]] : [[11, 0.05], [6, 0.08], [3, 0.14]]) { route(); ctx.strokeStyle = `rgba(${rgbCol},${a})`; ctx.lineWidth = w; ctx.stroke(); }
  ctx.globalCompositeOperation = 'source-over';
  route(); ctx.strokeStyle = dark ? `rgba(${rgbCol},.95)` : `rgba(${rgbCol},1)`; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.setLineDash([3, 4]); ctx.strokeStyle = `rgba(${rgbCol},.7)`; ctx.lineWidth = 1;
  for (const b of net.bridges) { const a = place(...net.nodes[b.a], 0), c = place(...net.nodes[b.b], 0); if (a && c) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); } }
  ctx.restore();
}
// the cable's points for lighting its card (about 300 of them)
export function cablePoints(ci) {
  const out = [], c = C[ci], ds = c.p.filter(f => f.length >= 4).map(densify);
  const n = ds.reduce((a, d) => a + d.lon.length, 0), step = Math.max(1, Math.ceil(n / 300));
  for (const d of ds) { for (let i = 0; i < d.lon.length; i += step) out.push([d.lon[i], d.lat[i], 0]); out.push([d.lon[d.lon.length - 1], d.lat[d.lat.length - 1], 0]); }
  return out;
}
export const landingName = li => L[li]?.[2] || '';
