// Streaks: a line that shows where something has been is drawn thin and faint at its oldest point and grows to its
// full width and strength at its newest point, "now" (after the lines of the cable mock-up, docs/brand/cables-mock,
// taperPoly). Used for the selected aircraft's flown path (flat and in 3D), ship paths, military orbits and the part of
// a satellite's orbit it has already flown.
//
// The profile goes by the share of the path behind a point (0 = oldest, 1 = now), not by screen pixels: a path is then
// sent to the map once per change of the path and never again on zoom, and a 20-minute path and a 10-hour path both
// read as one streak from end to end. Width rises along f^1.6 (most of the path stays fine, it thickens towards now),
// opacity rises evenly. Nothing moves: no animation.
export const MIN_W = 0.7, MIN_O = 0.25;
export const widthAt = (f, full) => MIN_W + (full - MIN_W) * Math.max(0, Math.min(1, f)) ** 1.6;
export const opacityAt = f => MIN_O + (1 - MIN_O) * Math.max(0, Math.min(1, f));

// MapLibre cannot change a line's width along one feature (line-progress drives line-gradient only), so a path is cut
// into STEPS runs of equal length, each a feature with its own width `w` (px) and opacity `o`; the layer paints
// ['get', 'w'] and ['get', 'o'] and uses line-cap butt, so runs meet without overlapping (round caps showed beads where
// two faint runs overlap). Runs are cut inside straight pieces, never at a corner, so butt ends leave no notch.
// 24 steps: neighbouring runs differ by about 3 % in opacity and 0.1 px in width, which the eye does not see.
const STEPS = 24, D2R = Math.PI / 180;
const mercY = lat => Math.log(Math.tan(Math.PI / 4 + Math.max(-85.06, Math.min(85.06, lat)) * D2R / 2));
const latOf = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R;

// A path as map lines, split where it crosses the date line.
function split(points) {
  const lines = [[]]; let last = null;
  for (const [lon, lat] of points) { if (last !== null && Math.abs(lon - last) > 180) lines.push([]); lines[lines.length - 1].push([lon, lat]); last = lon; }
  return lines.filter(l => l.length > 1);
}

// path: [[lon, lat, ...], ...] oldest first; split at the date line here, the share runs on across the split. full:
// width in px at now. props: copied onto every run (ids for clicks). Returns GeoJSON features.
export function streakFeatures(path, full, props = {}) {
  const lines = split(path);
  const segLen = lines.map(l => l.slice(1).map((p, i) => {
    const q = l[i], k = Math.cos((p[1] + q[1]) / 2 * D2R);
    return Math.hypot((p[0] - q[0]) * k, p[1] - q[1]);
  }));
  const total = segLen.flat().reduce((a, b) => a + b, 0);
  const out = [];
  if (!(total > 0)) return out;
  let done = 0;
  lines.forEach((l, li) => {
    if (l.length < 2) return;
    let run = [l[0]], step = Math.min(STEPS - 1, Math.floor(done / total * STEPS));
    const flush = () => {
      if (run.length < 2) return;
      const f = (step + 1) / STEPS;   // a run is as wide as the end nearer now, so the last one is exactly full width
      out.push({type: 'Feature', geometry: {type: 'LineString', coordinates: run}, properties: {...props, w: +widthAt(f, full).toFixed(2), o: +opacityAt(f).toFixed(3)}});
    };
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i], len = segLen[li][i - 1];
      // cut where this piece crosses into the next step; the cut point lies on the straight piece as the map draws it
      // (straight in Web Mercator), so it is exactly on the line
      while (step < STEPS - 1 && len > 0 && done + len > (step + 1) / STEPS * total) {
        const t = ((step + 1) / STEPS * total - done) / len, ya = mercY(a[1]);
        const c = [a[0] + (b[0] - a[0]) * t, latOf(ya + (mercY(b[1]) - ya) * t)];
        run.push(c); flush(); run = [c]; step++;
      }
      run.push(b); done += len;
    }
    flush();
  });
  return out;
}
