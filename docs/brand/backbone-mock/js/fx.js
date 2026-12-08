// Everything that moves, drawn on one canvas over the map in the map's own frame: aircraft, ships and satellites with
// their wakes, the selected item's streak, satellite orbits at their true height, the selected cable's glow, the globe's
// blue rim. The map hands us its camera matrix every frame through an invisible custom layer (as the app's space.js
// does), so points at a height land exactly where the engine would put them, and the Earth hides what is behind it.
import {S, D2R, R2D, REDUCE, hexRgb, pal, mapDark} from './util.js';
import {glyphCanvas, turns} from './glyph.js';

const fx = document.getElementById('fx'), halo = document.getElementById('halo');
const ctx = fx.getContext('2d'), hctx = halo.getContext('2d');
let M = null, view = null, W = 0, H = 0, dpr = 1;
export const stats = {frames: 0, ms: 0, last: 0, items: 0, segs: 0};
export const drawn = [];                       // screen positions of the moving things drawn last frame (hit testing)
const R_KM = 6371.0088;
const isGlobe = () => S.map.getProjection?.()?.type === 'globe';

function world(lon, lat, km) {
  const la = lat * D2R, lo = lon * D2R, m = 1 + km / R_KM, c = Math.cos(la);
  return [m * c * Math.sin(lo), m * Math.sin(la), m * c * Math.cos(lo)];
}
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
function camera() {
  if (!M || S.map.transform.isGlobeRendering === false) return null;
  const a0 = [M[0], M[4], M[8]], a1 = [M[1], M[5], M[9]], a2 = [M[3], M[7], M[11]], b = [-M[12], -M[13], -M[15]];
  const c12 = cross(a1, a2), c20 = cross(a2, a0), c01 = cross(a0, a1), D = a0[0] * c12[0] + a0[1] * c12[1] + a0[2] * c12[2];
  if (!D) return null;
  const c = [0, 1, 2].map(k => (b[0] * c12[k] + b[1] * c20[k] + b[2] * c01[k]) / D);
  return {c, cc: c[0] * c[0] + c[1] * c[1] + c[2] * c[2]};
}
function raw(p) {
  const w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15];
  if (!(w > 0)) return null;
  return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / w + 1) / 2 * W, (1 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / w) / 2 * H];
}
// a point at a height -> its place on screen, or null when the Earth is in the way
export function place(lon, lat, km = 0) {
  if (!view) { const q = S.map.project([lon, lat]); return q.x > -400 && q.x < W + 400 && q.y > -400 && q.y < H + 400 ? [q.x, q.y] : null; }
  const p = world(lon, lat, km), c = view.c, dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2];
  const a = dx * dx + dy * dy + dz * dz, bb = 2 * (c[0] * dx + c[1] * dy + c[2] * dz), disc = bb * bb - 4 * a * (view.cc - 1);
  if (disc > 0) { const t = (-bb - Math.sqrt(disc)) / (2 * a); if (t > 0 && t < 0.9995) return null; }
  return raw(p);
}
export const screenOf = pts => pts.map(p => place(p[0], p[1], p[2] || 0)).filter(Boolean);

// ---------- the globe's rim: a blue light along the edge, stronger at the top (as in the video) ----------
let rimImg = null, rimR = 0, rimKey = '';
function disc() {
  if (!view) return null;
  const o = raw([0, 0, 0]); if (!o) return null;
  const c = view.c, L = Math.sqrt(view.cc); if (L <= 1) return null;
  let u = cross(c, [0, 1, 0]); const ul = Math.hypot(...u) || 1; u = u.map(v => v / ul);
  const s = Math.sqrt(1 - 1 / view.cc), q = [c[0] / view.cc + s * u[0], c[1] / view.cc + s * u[1], c[2] / view.cc + s * u[2]];
  const e = raw(q); if (!e) return null;
  return {x: o[0], y: o[1], r: Math.hypot(e[0] - o[0], e[1] - o[1])};
}
function rimImage(r) {
  const key = S.look.scheme + Math.round(Math.log(r) / 0.015);
  if (rimImg && key === rimKey) return rimImg;
  rimKey = key; rimR = r;
  const pad = 2, size = Math.ceil(2 * r + 2 * pad), c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), cx = size / 2;
  const g = x.createRadialGradient(cx, cx, r * 0.68, cx, cx, r);
  const light = S.look.scheme === 'paper';
  const col = light ? '37,99,235' : '70,140,255';
  g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(0.72, `rgba(${col},${light ? 0.03 : 0.05})`); g.addColorStop(0.93, `rgba(${col},${light ? 0.1 : 0.26})`); g.addColorStop(1, `rgba(${light ? '37,99,235' : '150,200,255'},${light ? 0.22 : 0.7})`);
  x.fillStyle = g; x.beginPath(); x.arc(cx, cx, r, 0, Math.PI * 2); x.fill();
  x.globalCompositeOperation = 'destination-in';
  const t = x.createLinearGradient(0, cx - r, 0, cx + r);
  t.addColorStop(0, 'rgba(0,0,0,1)'); t.addColorStop(0.55, 'rgba(0,0,0,.42)'); t.addColorStop(1, 'rgba(0,0,0,.16)');
  x.fillStyle = t; x.fillRect(0, 0, size, size);
  rimImg = c; return c;
}
function drawHalo(d) {
  hctx.setTransform(dpr, 0, 0, dpr, 0, 0); hctx.clearRect(0, 0, W, H);
  if (!d || d.r > Math.max(W, H) * 3) return;
  const light = S.look.scheme === 'paper', porcelain = S.look.scheme === 'porcelain';
  if (porcelain) {   // the icon's contact shadow under a dark globe on a white page
    const g = hctx.createRadialGradient(d.x, d.y + d.r * 0.92, d.r * 0.1, d.x, d.y + d.r * 0.92, d.r * 0.9);
    g.addColorStop(0, 'rgba(30,27,75,.22)'); g.addColorStop(1, 'rgba(30,27,75,0)');
    hctx.fillStyle = g; hctx.fillRect(0, 0, W, H);
  }
  const g = hctx.createRadialGradient(d.x, d.y, d.r * 0.985, d.x, d.y, d.r * (light || porcelain ? 1.07 : 1.17));
  const col = light || porcelain ? '37,99,235' : '60,130,255';
  g.addColorStop(0, `rgba(${col},${light ? 0.22 : porcelain ? 0.35 : 0.42})`); g.addColorStop(0.35, `rgba(${col},${light ? 0.08 : 0.13})`); g.addColorStop(1, `rgba(${col},0)`);
  hctx.fillStyle = g; hctx.beginPath(); hctx.arc(d.x, d.y, d.r * 1.2, 0, Math.PI * 2); hctx.fill();
}

// ---------- streaks: thin at the oldest point, full width at "now" ----------
// pts: [[x, y] | null, ...] oldest first; f: fraction 0..1 of each point (by time); the polygon follows the line
function ribbon(run, w0, w1, pow = 1.6) {
  const n = run.length, L = [], R = [];
  for (let i = 0; i < n; i++) {
    const [x, y, f] = run[i], a = run[Math.max(0, i - 1)], b = run[Math.min(n - 1, i + 1)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const w = (w0 + (w1 - w0) * Math.pow(f, pow)) / 2;
    L.push(x + nx * w, y + ny * w); R.push(x - nx * w, y - ny * w);
  }
  ctx.beginPath(); ctx.moveTo(L[0], L[1]);
  for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
  for (let i = R.length - 2; i >= 0; i -= 2) ctx.lineTo(R[i], R[i + 1]);
  ctx.closePath();
}
function runs(pts) {           // split where the Earth hides the line or a step jumps across the screen
  const out = []; let cur = [];
  for (const p of pts) {
    if (!p) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const q = cur[cur.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) > Math.max(W, H) * 0.5) { if (cur.length > 1) out.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
// a wake for every moving thing: one filled ribbon per thing, alpha rising from tail to head (one gradient)
function wake(run, rgb, w0, w1, a0, a1) {
  const t = run[0], h = run[run.length - 1];
  if (Math.hypot(h[0] - t[0], h[1] - t[1]) < 2) return;
  const g = ctx.createLinearGradient(t[0], t[1], h[0], h[1]);
  g.addColorStop(0, `rgba(${rgb},${a0})`); g.addColorStop(1, `rgba(${rgb},${a1})`);
  ribbon(run, w0, w1); ctx.fillStyle = g; ctx.fill(); stats.segs += run.length;
}
// the selected item's streak: drawn piece by piece so brightness follows the time exactly, with a soft glow below
export function streak(pts3d, rgb, {w0 = 0.6, w1 = 3.4, glow = true, a0 = 0.12, a1 = 1} = {}) {
  const sc = pts3d.map(p => { const q = place(p[0], p[1], p[2] || 0); return q ? [q[0], q[1], p[3]] : null; });
  const dark = mapDark();
  for (const run of runs(sc)) {
    if (glow && dark) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(run[0][0], run[0][1], run[run.length - 1][0], run[run.length - 1][1]);
      g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},.22)`);
      ribbon(run, w0 * 3, w1 * 3.4); ctx.fillStyle = g; ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    for (let i = 0; i < run.length - 1; i++) {   // piecewise, so the alpha is right along a curve
      const seg = [run[i], run[i + 1]], f = run[i + 1][2];
      ribbon([[seg[0][0], seg[0][1], run[i][2]], [seg[1][0], seg[1][1], f]], w0, w1);
      ctx.fillStyle = `rgba(${rgb},${(a0 + (a1 - a0) * f).toFixed(3)})`; ctx.fill();
    }
    stats.segs += run.length;
  }
}
// a thin dashed line for what lies ahead (computed or stated, not flown)
export function ahead(pts3d, rgb, alpha = 0.55) {
  const sc = pts3d.map(p => place(p[0], p[1], p[2] || 0));
  ctx.save(); ctx.setLineDash([4, 5]); ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${rgb},${alpha})`;
  for (const run of runs(sc)) { ctx.beginPath(); ctx.moveTo(run[0][0], run[0][1]); for (const p of run.slice(1)) ctx.lineTo(p[0], p[1]); ctx.stroke(); }
  ctx.restore();
}

// ---------- the frame ----------
const hooks = [];
export const onFrame = f => hooks.push(f);
let wantFrame = false;
export function redraw() { if (!wantFrame) { wantFrame = true; requestAnimationFrame(draw); } }
export function setMatrix(m) { M = m; }
function size() {
  const w = innerWidth, h = innerHeight, r = Math.min(2, devicePixelRatio || 1);
  if (w !== W || h !== H || r !== dpr) {
    W = w; H = h; dpr = r;
    for (const c of [fx, halo]) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  }
}
const rgbOf = new Map();
export const rgb = hex => { let v = rgbOf.get(hex); if (!v) { v = hexRgb(hex).join(','); rgbOf.set(hex, v); } return v; };

// See-through panels show the map under them, but not the moving things: bright icons and wakes behind text made the
// panels hard to read. Panel rectangles are re-read at most every 400 ms.
let pRects = [], pAt = 0;
function panelRects() {
  const t = performance.now();
  if (t - pAt > 400) { pAt = t; pRects = [...document.querySelectorAll('.pnl')].filter(e => !e.hidden && e.getClientRects().length).map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0); }
  return pRects;
}
export function draw(now = performance.now()) {
  wantFrame = false;
  const t0 = performance.now();
  size();
  view = isGlobe() ? camera() : null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  drawn.length = 0; stats.segs = 0;
  const z = S.map.getZoom();
  const d = view && S.map.getPitch() < 30 ? disc() : null;
  drawHalo(d);
  if (d && d.r < Math.max(W, H) * 3) {
    const img = rimImage(d.r);
    ctx.globalCompositeOperation = S.look.scheme === 'paper' ? 'source-over' : 'lighter';
    ctx.drawImage(img, d.x - img.width / 2, d.y - img.height / 2);
    ctx.globalCompositeOperation = 'source-over';
  }
  const seeThru = S.look.mat !== 'solid';
  if (seeThru) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H);
    for (const r of panelRects()) { if (ctx.roundRect) ctx.roundRect(r.left, r.top, r.width, r.height, 14); else ctx.rect(r.left, r.top, r.width, r.height); }
    ctx.clip('evenodd');
  }
  for (const f of hooks) f.under?.(ctx, z, now);
  const L = S.layers, sel = S.sel;
  const scale = Math.max(0.45, Math.min(1.15, 0.38 + z * 0.13));
  const wakesAll = S.look.wakes === 'all', porc = S.look.scheme === 'porcelain';
  // satellites: dots at their height, a hairline down to the ground under the selected one
  if (L.satellites?.on) for (const s of S.moving.sats) {
    const q = place(s.lon, s.lat, s.km); if (!q) continue;
    const off = porc && d && Math.hypot(q[0] - d.x, q[1] - d.y) > d.r;   // Porcelain: off the dark disc, on the white page
    const r = s.iss ? 3.2 : s.spy ? 1.7 : 1.6, col = off ? (S.G.pal.A.light[s.k] || '#555') : pal(s.k);
    ctx.fillStyle = col; ctx.globalAlpha = s === S.sel ? 1 : s.spy ? 0.72 : 0.8;
    if (s.spy) { ctx.beginPath(); ctx.moveTo(q[0], q[1] - r - 0.6); ctx.lineTo(q[0] + r + 0.6, q[1]); ctx.lineTo(q[0], q[1] + r + 0.6); ctx.lineTo(q[0] - r - 0.6, q[1]); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, 6.2832); ctx.fill(); }
    ctx.globalAlpha = 1; drawn.push({x: q[0], y: q[1], r: 7, it: s});
  }
  // wakes first, icons on top
  const things = [];
  if (L.aircraft?.on) for (const a of S.moving.live) things.push(a);
  if (L.military?.on) for (const a of S.moving.mil) things.push(a);
  if (L.vip?.on) for (const a of S.moving.vip) things.push(a);
  if (L.ships?.on) for (const s of S.moving.ships) things.push(s);
  const vis = [];
  for (const a of things) { const q = place(a.lon, a.lat, 0); if (q && q[0] > -30 && q[0] < W + 30 && q[1] > -30 && q[1] < H + 30) vis.push([a, q]); }
  if (wakesAll) {
    const dark = mapDark();
    for (const [a] of vis) {
      if (!a.wake || a === sel) continue;
      const sc = a.wake.map(p => { const q = place(p[0], p[1], 0); return q ? [q[0], q[1], p[3]] : null; });
      const col = rgb(pal(a.k));
      for (const run of runs(sc)) wake(run, col, 0.35 * scale, 2.3 * scale, 0, dark ? 0.55 : 0.6);
    }
  }
  for (const f of hooks) f.mid?.(ctx, z, now);
  const big = z >= 4.5;
  for (const [a, q] of vis) {
    const px = Math.round((a.ship ? 11 : a.vip ? 19 : a.mil ? 17 : 14) * scale * (big ? 1.15 : 1));
    const img = glyphCanvas(a.g, pal(a.k), 64);
    const rot = turns(a.g) || a.ship ? (a.hd ?? 0) * D2R : 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.translate(q[0], q[1]); if (rot) ctx.rotate(rot);
    if (a.stale) ctx.globalAlpha = 0.55;
    ctx.drawImage(img, -px / 2, -px / 2, px, px);
    ctx.globalAlpha = 1;
    drawn.push({x: q[0], y: q[1], r: Math.max(7, px * 0.6), it: a});
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const f of hooks) f.over?.(ctx, z, now);
  if (seeThru) ctx.restore();
  stats.items = drawn.length; stats.frames++; const ms = performance.now() - t0; stats.ms += ms; stats.last = ms;
}
export const size0 = () => ({W, H});
export const dbg = () => ({view, d: view ? disc() : null, W, H});
