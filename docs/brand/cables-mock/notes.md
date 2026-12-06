# Undersea cable globe (mock-up, 6 Dec 2026)

Recreation of the look of the Dribbble shot "Global Optical Backbone, Interactive 3D Internet Map"
(owner's video, 19 s) on World Watch's own data. Published privately:
https://claude.ai/artifact/T2LRWEJ9YqCLkH1FpELVCB

Files:
- `index.html`: the page (three.js r128 from cdnjs, Mona Sans and B612 Mono from Google Fonts).
- `cables.json`: 714 cables from TeleGeography's `cable/all.json` + `cable-geo.json` (routes rounded to
  2 decimals, `km` = drawn length), details (`length`, `owners`, `suppliers`, `rfs`, landing list with ISO2)
  for 51 cables read from `cable/<id>.json`, and SubTel Forum repair matches (`f`) from `tools/faults_now.py`
  (run with `PYTHONPATH=server`; uses the app's own `cablefaults` matcher). Read 6 Dec 2026. CC BY-NC-SA 3.0 (non-commercial; first written here as CC BY-SA 4.0, corrected).
- `landing.json`: 1,930 landing points `[lon, lat, name, id]` from TeleGeography's `landing-point-geo.json`.
- `land.png`: 4096 x 2048 equirectangular ground drawn from Natural Earth (public domain): ocean, land,
  borders, 15 degree graticule. Data steps were run inline in the session; the files are the result.

What is computed in the page (all labelled there):
- Light-time: drawn route length / 204,190 km/s (c / 1.4682, single-mode fibre group index). The cable's
  pieces are joined into a network (ends within 3 km merged); pieces the drawing leaves apart (land crossings)
  are bridged straight and the total is shown with ">=" and the gap length. Start = one end of the longest
  landing-to-landing run (two Dijkstra sweeps); any landing can be made the start.
- Landing points: TeleGeography's list where read, else landing points within 10 km of the ends of the pieces.
- Chokepoints: our own circles (radius 30-180 km) counted against the drawn routes.
- Rank and percentile: by drawn length among the 714.

Left out on purpose (the video has them, they would be invented here): traceroute hops and latencies between
cities, velocity curve, outage scenarios and "Sever / Repair cable", deltas next to the counts, stars.

## Round 2 (6 Dec 2026): cards and graph lines after the owner's notes

Owner: make the cards like the video's ("glowing sides, very subtle and meaningful glow, not a random glow")
and give the graph lines a width that grows towards the point.

Measured on the video frames (1600 x 1200, the red 2Africa card at 5.6 s, the blue cards and the finder):
- The glow is inside the card: a 1 px light rim (pale tint of the colour), then the colour fading inward over
  about 14 px (alpha about .45 at 2 px, .3 at 4 px, .15 at 8 px, 0 at 14 px). Outside the card: nothing.
- The panel is almost opaque neutral graphite (22, 23, 28), not blue glass.
- The colour is the item's state: red while the cable is cut, blue after "Repair", blue for the finder.
- The light is not even around the edge: lit stretches at the top, the bottom corners and parts of the sides;
  the middle of the left side is dark. On the small Singapore card the brightest spot sits exactly where
  the landing point touches the card's edge.
- New cards light up as a bright frosted block, then settle.
- The "Global scale" line is about 1 px at its start and 2.5-3 px next to the marker, and brightens towards it.

Built (index.html):
- `rimLight` section: each of 72 points around the card's edge is lit by the selected item's points on screen
  (the cable's drawn route, the landing point, the chokepoint centre), stronger for the stretch of edge facing
  them, weaker for what lies behind the card, recomputed when the globe or card moves. Drawn in CSS: an inset
  glow and a 1 px rim, masked by a conic gradient made of those 72 brightnesses. Colour: blue on the map, rose
  when a repair is reported. The hover tooltip is lit from the hovered point, the finder from the button that
  opened it. Opening a card: the whole rim and a wash light up, then settle on the item (off with reduced motion).
- `taperPoly()`: the global-scale line is 0.75 px far from this cable's point and 2.8 px at it
  (`0.75 + 2.05 * exp(-distance / 115 px)`), brighter towards it, with a faint wider glow; the part beyond the
  point (longer cables) is dimmer. The light strip in the HUD uses the same shape with the head as the point.
- Panels are neutral graphite like the video's; the mini map's cable glows.
Tested headless (software GL) at 1920, 1600, 1440, 1280, 700 and 400 px wide and with reduced motion: no errors.
Not tested: Safari, a real GPU.
