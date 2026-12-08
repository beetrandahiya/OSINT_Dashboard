# World Watch Backbone: the optical-backbone language on the whole globe (mock-up, 6 Dec 2026)

Owner's request: redesign "almost everything" on the current globe in the language of the cable mock-up (graphite cards
with edges lit from the item, thin-to-thick lines, dark globe with a blue rim), show both panel materials (solid graphite,
see-through), both card-edge colourings (by state, by the icon's colour), light-mode options, and say how heavy it would be.

## What it is

- `index.html` + `js/*.js`: a working page on MapLibre GL 5.24.1 (the app's own engine and version) and satellite.js 6.0.1
  (SGP4), both from jsdelivr with exact versions. No other libraries.
- `snap.json`: one frozen capture of World Watch's own server (`/api/status`, `/api/data/<feed>`, `/api/trail/<hex>`,
  `/api/aircraft/area`, `/api/news/spikes`, `/api/people/today`, `/api/aircraft/patterns`, `/api/sanctioned/live`), written by
  `capture.py`. Ship paths were recorded from the Digitraffic feed once a minute while the mock-up was built (`recship.py`);
  aircraft paths are the positions the server itself received (military feed every 30 s, the three live areas polled while
  building, `pollarea.py`). The page says "frozen capture" and its time; every age is relative to that moment.
- `cables.json`, `landing.json`: TeleGeography's cable and landing-point files as the cable mock-up used them, with the
  fault matches from World Watch's `cable_faults` feed.
- `land.json`: Natural Earth 1:50m land (public domain). `glyphs.json`: the approved 147-symbol set and palettes.

## Owner's picks (6 Dec 2026), now the defaults

Dark theme, solid graphite panels, card edge by the icon's colour, wakes for the selected thing only, no moving light on
cables (the selected cable glows softly). The other options stay in Options for comparison.

## The language, as applied

- **Panels**: one anatomy everywhere (eyebrow with state dot · kind · source · age; title with the item's own symbol; one
  plain line; three key numbers; one row of actions; facts; source line). Materials: solid graphite (#16171c, as measured
  on the video), see-through (76 %, no blur; moving things are cut at the panel edge so text stays readable), see-through with blur (the costly one).
- **Lit edges**: the card's inner edge is lit from the item's points as they stand on screen (an aircraft: its position
  and its path; a cable: ~300 points along it; an area: its outline), stronger where the edge faces them. Colour by
  state (live blue, danger rose, restored green, late/notice yellow, dead grey) or by the icon's own colour.
- **Line grammar** (the key strip): thin-to-thick = where it has been (received positions, oldest thinnest); thin dashed =
  ahead, stated or computed (satellite's next half orbit, approximate rings); hairline = structure (cables, borders,
  airspace outlines); soft glow = the selected cable. (A moving light along the cable was dropped on 6 Dec: the owner
  found it did not look good; the selected cable glows a little instead, in the app too.)
- **Globe**: dark sea, slightly lighter land, faint graticule, a blue rim drawn from the true limb (computed from the
  engine's camera matrix), brighter at the top as in the video. Paper: light globe, darker blue rim. Porcelain: the dark
  globe on a white page with the icon's soft shadow.
- **Wakes**: every aircraft and ship draws its last 8 minutes thin to full width; the selected one draws its whole path
  with a glow. Satellites: half an orbit back (thin to thick) and half ahead (dashed), at their true height.
- **Cable light-time**: drawn route length / (c / 1.4682); gaps in the drawing bridged straight and the time shown as
  "at least"; landings listed by light-time; "times from here" moves the start. Labelled computed, not measured.

## Honest limits

- The capture comes from the cloud sandbox: OpenSky (world aircraft) and part of CelesTrak (satellites) refuse it, Cloudflare
  Radar has no token here (hijacks shown as a dead feed), no aisstream key (ships only from Finland's Digitraffic).
  These show as they were, not fixed up.
- Unrest headlines are GDELT's matches, including wrong ones (a Schumer headline under Gaza): the app shows the same.
- Photos (planespotters, outlets) are not copied into the page; the card says where they load from in the app.
- Buttons that open things in the app say so in a toast.
- Timings in the "How heavy" sheet's sandbox column were measured without a graphics card; its "Measure now" button
  measures on the viewer's own machine.

## Files in the repo

`index.html`, `js/`, `glyphs.json` and the capture tools (`tools/capture.py` writes `snap.json` from a running World Watch
server; `tools/recship.py` and `tools/pollarea.py` record ship paths and keep the server's aircraft trails while building).
Not committed (large or copied): `snap.json` (3.6 MB, the frozen capture; it is in the published page), `land.json` (Natural
Earth 1:50m land), `cables.json` and `landing.json` (same as `docs/brand/cables-mock/`), `maplibre.css` (the app's vendored
copy, `server/worldwatch/static/vendor/`).
