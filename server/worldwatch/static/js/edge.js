// The open card's lit edge (from the Backbone mock-up, owner's pick 2026-12-08: "add the edge glow thingy" to the
// existing panels). Each of 72 points round the card's edge is lit by where the selected thing stands on screen:
// strongest on the stretch of edge that faces it, faint behind, weaker the farther away it is. Drawn in CSS: an inset
// glow and a 1 px rim in the thing's symbol colour, masked by a conic gradient of those brightnesses. Nothing animates;
// it is worked out again only when the card or the thing moves on screen.
// The glow is a separate element laid over the card (the card scrolls; the glow must not).
import {eyeOn, eyeColour} from './eyeicons.js';

const N = 72, D2R = Math.PI / 180, R2D = 180 / Math.PI;
let ov = null, pts = null, gw = 0, gh = 0, gr = 0, lastKey = '';

// the symbol colour of a layer (the 147-symbol palette in World Watch and God's eye, the layer colour in Apple Maps)
const KEY = {aircraft: 'civil', military: 'mil', vip: 'vip', doomsday: 'doom', tankers: 'tanker', orbits: 'isr', ships: 'ship', warships: 'ship',
  sanctioned: 'ship', satellites: 'leo', launches: 'launch', unrest: 'clash', unrest1: 'clash', front: 'front', navwarn: 'warn', airspace: 'warn',
  gps: 'warn', gpslive: 'warn', quakes: 'quake', hazards: 'disaster', fires: 'fire', lightning: 'bolt', outages: 'net', hijacks: 'hijack',
  cables: 'cable', bases: 'site', nuclear: 'nuke', cameras: 'cam', sdr: 'sdr', people: 'leader', leaders: 'leader', news: 'news', spikes: 'news', hotspots: 'hot'};
const rgbOf = h => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
export function edgeColour(layer, dark) {
  const c = eyeOn() && KEY[layer.id] ? eyeColour(KEY[layer.id], dark) : null;
  return rgbOf(c) || rgbOf(layer.color?.[dark ? 1 : 0]) || [140, 196, 255];
}

function geom(w, h, r) {
  if (pts && gw === w && gh === h && gr === r) return;
  gw = w; gh = h; gr = r = Math.min(r, w / 2, h / 2);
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
  pts = [];
  for (let k = 0; k < N; k++) {
    const [x, y, nx, ny] = at(k / N * total);
    let a = Math.atan2(x - w / 2, -(y - h / 2)) * R2D; if (a < 0) a += 360;
    pts.push([x, y, k ? a : 0, nx, ny]);
  }
}
// brightness per edge point for a thing at screen point p (null: not on screen, the top edge lit faintly)
function aim(rect, p) {
  const t = new Float32Array(N);
  if (!p) { for (let k = 0; k < N; k++) t[k] = 0.12 + 0.18 * Math.max(0, Math.cos(pts[k][2] * D2R)); return t; }
  const S = 0.1 * (rect.width + rect.height), raw = new Float32Array(N);
  const inside = p[0] > rect.left && p[0] < rect.left + rect.width && p[1] > rect.top && p[1] < rect.top + rect.height;
  let dmin = Infinity;
  for (let k = 0; k < N; k++) {
    const [ex, ey, , nx, ny] = pts[k], dx = p[0] - rect.left - ex, dy = p[1] - rect.top - ey, d = Math.hypot(dx, dy) || 1;
    if (d < dmin) dmin = d;
    raw[k] = Math.exp(-d / S) * (0.25 + 0.75 * Math.max(0, (dx * nx + dy * ny) / d)) * (inside ? 0.3 : 1);
  }
  let mx = 0;
  const sm = new Float32Array(N);
  for (let k = 0; k < N; k++) { const g = j => raw[(k + j + N) % N]; sm[k] = (g(-2) + 2 * g(-1) + 3 * g(0) + 2 * g(1) + g(2)) / 9; if (sm[k] > mx) mx = sm[k]; }
  const far = 0.6 + 0.4 * Math.exp(-dmin / 520);
  for (let k = 0; k < N; k++) t[k] = far * (0.06 + 0.94 * Math.pow(sm[k] / (mx || 1), 1.5));
  return t;
}

// card: the open card element (or null to hide); p: the selected thing's screen point or null; rgb: [r, g, b]
export function edge(card, p, rgb, dark) {
  if (!card || card.hidden || card.classList.contains('min')) { if (ov) ov.hidden = true; lastKey = ''; return; }
  if (!ov || ov.parentElement !== card.parentElement) { ov?.remove(); ov = document.createElement('div'); ov.className = 'ww-edge'; ov.setAttribute('aria-hidden', 'true'); card.after(ov); lastKey = ''; }
  ov.hidden = false;
  const b = card.getBoundingClientRect(), op = ov.offsetParent || document.body, pr = op.getBoundingClientRect();
  const rect = {left: b.left, top: b.top, width: card.offsetWidth, height: card.offsetHeight};
  const key = [rect.left, rect.top, rect.width, rect.height, p ? p[0].toFixed(0) : '-', p ? p[1].toFixed(0) : '-', rgb, dark].join();
  if (key === lastKey) return;
  lastKey = key;
  Object.assign(ov.style, {left: (b.left - pr.left + op.scrollLeft - op.clientLeft) + 'px', top: (b.top - pr.top + op.scrollTop - op.clientTop) + 'px', width: rect.width + 'px', height: rect.height + 'px'});
  const r = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 16;
  ov.style.borderRadius = r + 'px';
  geom(rect.width, rect.height, r);
  const t = aim(rect, p);
  let s = '';
  for (let k = 0; k < N; k++) s += `rgba(0,0,0,${t[k].toFixed(3)}) ${pts[k][2].toFixed(1)}deg,`;
  ov.style.setProperty('--rim', s + `rgba(0,0,0,${t[0].toFixed(3)}) 360deg`);
  ov.style.setProperty('--c', rgb.join(','));
  ov.style.setProperty('--h', (dark ? rgb.map(v => Math.round(v + (255 - v) * 0.62)) : rgb).join(','));
}
