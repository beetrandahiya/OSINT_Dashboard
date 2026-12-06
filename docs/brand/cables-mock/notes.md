# Undersea cable globe (mock-up, 6 Dec 2026)

Recreation of the look of the Dribbble shot "Global Optical Backbone, Interactive 3D Internet Map"
(owner's video, 19 s) on World Watch's own data. Published privately:
https://claude.ai/artifact/T2LRWEJ9YqCLkH1FpELVCB

Files:
- `index.html`: the page (three.js r128 from cdnjs, Mona Sans and B612 Mono from Google Fonts).
- `cables.json`: 714 cables from TeleGeography's `cable/all.json` + `cable-geo.json` (routes rounded to
  2 decimals, `km` = drawn length), details (`length`, `owners`, `suppliers`, `rfs`, landing list with ISO2)
  for 51 cables read from `cable/<id>.json`, and SubTel Forum repair matches (`f`) from `tools/faults_now.py`
  (run with `PYTHONPATH=server`; uses the app's own `cablefaults` matcher). Read 6 Dec 2026. CC BY-SA 4.0.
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
