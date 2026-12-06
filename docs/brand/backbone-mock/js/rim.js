// Lit edges. Each of 72 points around a panel's edge is lit by the points of the thing the panel describes, as they
// stand on screen: stronger for the stretch of edge that faces them, weaker for what lies behind the panel, less for
// things far away. Drawn in CSS: an inset glow and a 1 px rim, masked by a conic gradient made of those brightnesses.
// Measured on the video's frames: the glow is inside the card only, about 14 px deep, uneven along the edge.
import {D2R, R2D, REDUCE, S} from './util.js';

const N = 72, rims = new Map();
export const rimStats = {updates: 0, ms: 0};
function state(el) {
  let st = rims.get(el);
  if (!st) { st = {el, cur: new Float32Array(N).fill(1), tgt: new Float32Array(N).fill(1), applied: '', w: 0, h: 0, r: 0, pts: null, key: ''}; rims.set(el, st); }
  return st;
}
function geom(st, w, h, r) {
  if (st.pts && st.w === w && st.h === h && st.r === r) return;
  st.w = w; st.h = h; st.r = r = Math.min(r, w / 2, h / 2);
  const sl = w - 2 * r, sh = h - 2 * r, arc = Math.PI * r / 2, total = 2 * sl + 2 * sh + 4 * arc;
  const arcAt = (cx, cy, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)];
  const at = q => {
    if (q < sl / 2) return [w / 2 + q, 0, 0, -1]; q -= sl / 2;
    if (q < arc) return arcAt(w - r, r, -Math.PI / 2 + q / r); q -= arc;
    if (q < sh) return [w, r + q, 1, 0]; q -= sh;
    if (q < arc) return arcAt(w - r, h - r, q / r); q -= arc;
    if (q < sl) return [w - r - q, h, 0, 1]; q -= sl;
    if (q < arc) return arcAt(r, h - r, Math.PI / 2 + q / r); q -= arc;
    if (q < sh) return [0, h - r - q, -1, 0]; q -= sh;
    if (q < arc) return arcAt(r, r, Math.PI + q / r); q -= arc;
    return [r + q, 0, 0, -1];
  };
  st.pts = [];
  for (let k = 0; k < N; k++) {
    const [x, y, nx, ny] = at(k / N * total);
    let a = Math.atan2(x - w / 2, -(y - h / 2)) * R2D; if (a < 0) a += 360;
    st.pts.push([x, y, k ? a : 0, nx, ny]);
  }
}
function aim(st, rect, src) {
  const t = st.tgt;
  if (!src.length) { for (let k = 0; k < N; k++) t[k] = 0.16 + 0.22 * Math.max(0, Math.cos(st.pts[k][2] * D2R)); return; }
  const Sd = 0.1 * (rect.width + rect.height), raw = new Float32Array(N);
  let dmin = Infinity;
  for (let k = 0; k < N; k++) {
    const [ex, ey, , nx, ny] = st.pts[k], px = rect.left + ex, py = rect.top + ey;
    let sum = 0;
    for (const p of src) {
      const dx = p[0] - px, dy = p[1] - py, d = Math.hypot(dx, dy) || 1;
      if (d < dmin) dmin = d;
      const inside = p[0] > rect.left && p[0] < rect.left + rect.width && p[1] > rect.top && p[1] < rect.top + rect.height;
      sum += Math.exp(-d / Sd) * (0.25 + 0.75 * Math.max(0, (dx * nx + dy * ny) / d)) * (inside ? 0.3 : 1);
    }
    raw[k] = sum;
  }
  let mx = 0;
  const sm = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const g = j => raw[(k + j + N) % N];
    sm[k] = (g(-2) + 2 * g(-1) + 3 * g(0) + 2 * g(1) + g(2)) / 9; if (sm[k] > mx) mx = sm[k];
  }
  const far = 0.6 + 0.4 * Math.exp(-dmin / 520);
  for (let k = 0; k < N; k++) t[k] = far * (0.06 + 0.94 * Math.pow(sm[k] / (mx || 1), 1.5));
}
function paint(st, dt) {
  const a = dt == null ? 1 : 1 - Math.exp(-dt * 6);
  for (let k = 0; k < N; k++) st.cur[k] += (st.tgt[k] - st.cur[k]) * a;
  let s = '';
  for (let k = 0; k < N; k++) s += `rgba(0,0,0,${st.cur[k].toFixed(3)}) ${st.pts[k][2].toFixed(1)}deg,`;
  s += `rgba(0,0,0,${st.cur[0].toFixed(3)}) 360deg`;
  if (s !== st.applied) { st.el.style.setProperty('--rim', s); st.applied = s; }
}
// a panel lights up as a whole when it opens, then settles on its item
export function rimOpen(rimEl) {
  const st = state(rimEl); st.key = ''; if (!REDUCE && S.look.motion) st.cur.fill(1);
  const flash = rimEl.parentElement.querySelector('.flash');
  if (flash && !REDUCE && S.look.motion) flash.animate([{opacity: 1}, {opacity: 0}], {duration: 900, easing: 'cubic-bezier(.2,.7,.2,1)'});
}
// rimEl: the .rim element; src: screen points [[x, y], ...]; key: what the points depend on (recompute only on change)
export function rimUpdate(rimEl, src, key, dt) {
  const panel = rimEl.parentElement;
  if (panel.hidden) return;
  const st = state(rimEl), b = panel.getBoundingClientRect();
  const rc = {left: b.left, top: b.top, width: panel.offsetWidth, height: panel.offsetHeight};
  const k = key + '|' + [rc.left, rc.top, rc.width, rc.height].map(v => v.toFixed(1)).join();
  if (k !== st.key) {
    const t0 = performance.now();
    st.key = k;
    geom(st, rc.width, rc.height, parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 18);
    aim(st, rc, src);
    rimStats.updates++; rimStats.ms += performance.now() - t0;
  }
  paint(st, REDUCE || !S.look.motion ? null : dt);
}
// colour of a lit panel: rgb triplets for the glow and for the 1 px rim
export function rimColour(panel, rgb) {
  panel.style.setProperty('--c', rgb.join(','));
  const dark = S.look.scheme === 'dark';
  const pale = dark ? rgb.map(v => Math.round(v + (255 - v) * 0.62)) : rgb;
  panel.style.setProperty('--h', pale.join(','));
}
