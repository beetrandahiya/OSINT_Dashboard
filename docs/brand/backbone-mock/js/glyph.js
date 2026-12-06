// The approved 147-symbol set (glyphs.json, generated for the app), drawn the way the app draws it: every piece's
// dark edge first, then the fills, so overlapping pieces join into one silhouette.
import {S, mapDark} from './util.js';

const CODE = new Map();
const BY_CAT = {A1: 'light', A2: 'bizjet', A3: 'narrow', A4: 'narrow', A5: 'wide', A6: 'fighter', A7: 'heli_med', B1: 'glider', B2: 'balloon', B4: 'light', B6: 'male', C1: 'ground', C2: 'ground', C3: 'ground'};
export function initGlyphs(G) {
  for (const [id, s] of Object.entries(G.lib)) {
    if (s.grp !== 'Aircraft' || !s.c || ['vip', 'mil_generic', 'ground', 'doomsday'].includes(id)) continue;
    for (const t of s.c.split(/\s+/)) if (/^[A-Z0-9-]{2,}$/.test(t)) CODE.set(t, id);
  }
}
export function aircraftGlyph(a) {
  if (a.vip) return /doomsday|nightwatch|looking glass/i.test((a.vip.tags || []).join(' ') + ' ' + (a.vip.category || '')) ? 'doomsday' : 'vip';
  return CODE.get(String(a.ty || '').toUpperCase()) || BY_CAT[a.c] || (a.mil ? 'mil_generic' : 'narrow');
}
export const glyphName = id => S.G.lib[id]?.n || id;
export const turns = id => !!S.G.lib[id]?.r;

const cache = new Map();
// a canvas of one symbol in one colour; px is the drawn size in device pixels
export function glyphCanvas(id, col, px = 64) {
  const dark = mapDark(), key = id + col + px + dark;
  let c = cache.get(key); if (c) return c;
  const s = S.G.lib[id] || S.G.lib.narrow, ink = S.G.ink[dark ? 'dark' : 'light'], acc = S.G.pal.A[dark ? 'dark' : 'light'][S.G.acc[id] || 'warn'];
  c = document.createElement('canvas'); c.width = c.height = px;
  const x = c.getContext('2d'); x.scale(px / 64, px / 64); x.lineJoin = 'round';
  const ps = s.g.map(([d, m]) => [new Path2D(d), m]);
  x.strokeStyle = ink;
  for (const [p, m] of ps) {
    if (m === 'f' || m === 'x') { x.lineWidth = 6; x.lineCap = 'butt'; x.stroke(p); }
    if (m === 's' || m === 'd') { x.lineWidth = 11; x.lineCap = 'round'; x.stroke(p); }
  }
  for (const [p, m] of ps) {
    if (m === 'f') { x.fillStyle = col; x.fill(p); }
    else if (m === 'k') { x.fillStyle = ink; x.fill(p); }
    else if (m === 's') { x.strokeStyle = col; x.lineWidth = 6; x.lineCap = 'round'; x.stroke(p); }
    else if (m === 'd') { x.strokeStyle = col; x.lineWidth = 5; x.lineCap = 'butt'; x.setLineDash([7, 6]); x.stroke(p); x.setLineDash([]); }
    else if (m === 'a') { x.globalAlpha = 0.35; x.fillStyle = col; x.fill(p); x.globalAlpha = 1; x.strokeStyle = col; x.lineWidth = 3; x.stroke(p); }
    else if (m === 'x') { x.fillStyle = acc; x.fill(p); }
  }
  cache.set(key, c);
  return c;
}
export function glyphColourKey(id) { return S.G.lib[id]?.k || 'net'; }
// an inline SVG of a symbol for lists and tiles (in the panel's scheme)
export function glyphSvg(id, col, size = 18) {
  const s = S.G.lib[id]; if (!s) return '';
  const ink = S.look.scheme === 'dark' ? S.G.ink.dark : S.G.ink.light;
  const edges = s.g.filter(([, m]) => m === 'f' || m === 'x').map(([d]) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="6"/>`).join('');
  const fills = s.g.map(([d, m]) => m === 'f' || m === 'x' ? `<path d="${d}" fill="${col}"/>` : m === 'k' ? `<path d="${d}" fill="${ink}"/>`
    : m === 'a' ? `<path d="${d}" fill="${col}" fill-opacity=".35" stroke="${col}" stroke-width="3"/>` : `<path d="${d}" fill="none" stroke="${col}" stroke-width="6" stroke-linecap="round"${m === 'd' ? ' stroke-dasharray="7 6"' : ''}/>`).join('');
  return `<svg class="g" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">${edges}${fills}</svg>`;
}
export function clearGlyphCache() { cache.clear(); }
