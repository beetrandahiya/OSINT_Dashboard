// Shared state and small helpers for the Backbone mock-up.
export const $ = s => document.querySelector(s);
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export function hav(lo1, la1, lo2, la2) {
  const a = la1 * D2R, b = la2 * D2R, dl = (la2 - la1) * D2R, dn = (lo2 - lo1) * D2R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dn / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}
// the one shared state
export const S = {
  snap: null, t: 0, map: null, G: null,            // the capture, its time, the map, the glyph set
  look: {scheme: 'dark', mat: 'solid', edge: 'state', wakes: 'all', motion: !REDUCE},
  layers: {}, sel: null, hover: null, items: new Map(),
};
// times, always relative to the moment of the capture (the page is a frozen copy)
export function ago(t, now = S.t) {
  if (t == null) return 'time not given';
  const s = Math.max(0, now - t);
  if (s < 90) return Math.round(s) + ' s ago';
  if (s < 5400) return Math.round(s / 60) + ' min ago';
  if (s < 129600) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}
export const hhmm = t => new Date(t * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'UTC'});
export const dayStr = t => new Date(t * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});
export const num = (n, d = 0) => n == null || !isFinite(n) ? '–' : Number(n).toLocaleString('en-GB', {maximumFractionDigits: d, minimumFractionDigits: d});
// colours
export const STATE = {live: 'blue', danger: 'rose', ok: 'green', late: 'yellow', dead: 'grey'};
export const STATE_WORD = {live: 'live or normal', danger: 'conflict or danger', ok: 'restored or ended', late: 'late, estimated or a notice', dead: 'feed dead'};
export const mapDark = () => S.look.scheme !== 'paper';           // the globe is dark in Dark and Porcelain
export const panelDark = () => S.look.scheme === 'dark';
export function rgbVar(name) { return getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim(); }
export function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export const pal = key => S.G.pal.A[mapDark() ? 'dark' : 'light'][key] || '#9aa7b2';
// what a feed said about itself at the moment of the capture
export function feedLine(name) {
  const f = S.snap.feeds[name]; if (!f) return '';
  const when = f.data_time || f.fetched;
  return `${esc(f.source)}${f.state && f.state !== 'ok' ? ' · ' + esc(f.state) : ''} · ${f.data_label ? esc(f.data_label) : 'updated ' + ago(when)}`;
}
export const feedState = name => S.snap.feeds[name]?.state || 'waiting';
// colours for things drawn on panels (light panels in Paper and Porcelain need the light palette)
export const palP = key => S.G.pal.A[panelDark() ? 'dark' : 'light'][key] || '#8a96a3';
export function stateRgb(st) { return rgbVar(STATE[st] || 'blue').split(',').map(Number); }
