"""One list of everything the server holds that has a name or a place, built from the collector's payloads.

Used by search (/api/find), "what is inside this area" (/api/area) and the watch areas (watch.py). Nothing here is
fetched: it only reads what the feeds already hold. Each source is a "part", rebuilt only when its feeds change.

An entry is a tuple (kept small: there can be 100,000 of them with world ships and all bases):
  0 layer   the map layer whose card shows it (its id in static/js), so a result can be opened like a click on the map
  1 id      the item's id on that layer (the same string the layer's own rows and owns() use)
  2 title   3 sub   4 lon   5 lat (None when the server has no position: satellites, VIP planes not in the air)
  6 keys    identifiers matched whole (transponder address, callsign, registration, MMSI, IMO, NORAD number, hull)
  7 text    everything searchable, lower case   8 time   9 kind (what a watch area can watch)   10 pts (cables: points)
"""
from __future__ import annotations

import itertools
import math
import re
import time

from . import hold

UNREST = {"protest": "Protest", "riot": "Riot", "attack": "Attack", "assault": "Attack", "clash": "Armed clash", "mass violence": "Mass violence", "mass": "Mass violence"}

# what a watch area can be told to watch: kind -> (label, note). Order is the order of the switches on the card.
KINDS = {
    "military": ("Military aircraft", "adsb.fi, every 30 s"),
    "vip": ("Government and VIP planes", "plane-alert-db matched to live aircraft"),
    "aircraft": ("Any aircraft", "can be many: around Munich every 20 s, elsewhere the 20-minute world snapshot"),
    "warships": ("Warships", "AIS ships that say they are military, and USNI's carriers"),
    "ships": ("Any ship", "AIS; can be many in busy waters"),
    "unrest": ("Protests and clashes", "GDELT, 2 or more outlets"),
    "spikes": ("Breaking news", "news jumps (news.py)"),
    "hotspots": ("Hotspots", "3 or more kinds of signal together"),
    "quakes": ("Earthquakes", "USGS"),
    "hazards": ("Disasters", "GDACS and NASA EONET"),
    "navwarn": ("Navy warnings", "NGA and UKHO"),
    "outages": ("Internet outages", "IODA, country level: the country's point must be inside"),
    "front": ("Front-line changes", "DeepState, Ukraine"),
    "launches": ("Launches", "Launch Library 2, the pad"),
}
MOVING = {"military", "vip", "aircraft", "warships", "ships"}


def _low(*parts) -> str:
    return " ".join(str(p) for p in parts if p not in (None, "")).lower()


def _keys(*vals) -> tuple:
    return tuple(str(v).strip().lower() for v in vals if v not in (None, "") and str(v).strip())


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _payload(states, name):
    st = states.get(name)
    return (st.payload or {}) if st else {}


def _fetched(states, *names):
    return tuple((states[n].fetched if n in states else None) for n in names)


# ---- the parts -------------------------------------------------------------------------------------------------

def _air(states):
    seen, out = {}, []
    # newest report wins: the military feed and the Munich / on-screen feeds are fresher than the world snapshot
    for name in ("aircraft_world", "aircraft_view", "aircraft_near", "aircraft_military"):
        for a in _payload(states, name).get("aircraft") or []:
            if a.get("hex") and a.get("lat") is not None and a.get("lon") is not None:
                seen[a["hex"]] = {**seen.get(a["hex"], {}), **{k: v for k, v in a.items() if v is not None}}
    vip = _payload(states, "vip_aircraft").get("aircraft") or {}
    for hex_, a in seen.items():
        v = vip.get(hex_)
        flight = (a.get("flight") or "").strip() or None
        if v:
            layer, kind = ("doomsday", "vip") if v.get("category") == "Doomsday" else ("vip", "vip")
            title = flight or v.get("reg") or hex_.upper()
            sub = " · ".join(x for x in (v.get("operator"), v.get("type"), v.get("reg")) if x)
            text = _low(flight, hex_, a.get("reg"), v.get("reg"), v.get("operator"), v.get("type"), " ".join(v.get("tags") or []), a.get("type"))
        else:
            mil = bool(a.get("military"))
            layer = kind = "military" if mil else "aircraft"
            title = flight or a.get("reg") or hex_.upper()
            sub = " · ".join(x for x in ("Military" if mil else None, a.get("type"), a.get("reg"), hex_.upper()) if x)
            text = _low(flight, hex_, a.get("reg"), a.get("type"))
        out.append((layer, hex_, title, sub, a["lon"], a["lat"], _keys(hex_, flight, a.get("reg"), (v or {}).get("reg")), text, time.time(), kind, None))
    # VIP planes not in the air: still found by name, without a place (honest "not seen now")
    for hex_, v in vip.items():
        if hex_ in seen:
            continue
        layer = "doomsday" if v.get("category") == "Doomsday" else "vip"
        out.append((layer, hex_, v.get("reg") or hex_.upper(), " · ".join(x for x in (v.get("operator"), v.get("type"), "not in the air in our feeds now") if x),
                    None, None, _keys(hex_, v.get("reg")), _low(hex_, v.get("reg"), v.get("operator"), v.get("type"), " ".join(v.get("tags") or [])),
                    None, "vip", None))
    return out


def _ships(states, ais):
    out, seen = [], set()
    rows = list(ais.ships()) if ais else []
    rows += _payload(states, "ships").get("ships") or []
    for s in rows:
        m = s.get("mmsi")
        if m in seen or s.get("lat") is None or s.get("lon") is None:
            continue
        seen.add(m)
        war = s.get("kind") == "Military vessel"
        name = (s.get("name") or "").strip() or f"MMSI {m}"
        sub = " · ".join(x for x in (s.get("kind"), f"IMO {s['imo']}" if s.get("imo") else None, f"MMSI {m}") if x)
        out.append(("warships" if war else "ships", f"ship:{m}", name, sub, s["lon"], s["lat"],
                    _keys(m, s.get("imo"), s.get("callsign")), _low(name, m, s.get("imo"), s.get("callsign"), s.get("kind")),
                    s.get("time"), "warships" if war else "ships", None))
    for x in _payload(states, "usni_fleet").get("ships") or []:
        if x.get("lat") is None:
            continue
        out.append(("warships", "usni:" + x["hull"], f"{x['name']} ({x['hull']})", f"{x.get('kind', '')} · {x.get('port') or x.get('region') or ''} · USNI",
                    x["lon"], x["lat"], _keys(x["hull"], x["hull"].replace("-", "")), _low(x["name"], x["hull"], x.get("kind"), x.get("region")),
                    _payload(states, "usni_fleet").get("published"), "warships", None))
    return out


def _sats(states):
    out, seen = [], set()
    for name in ("recon_sats", "satellites"):
        for o in _payload(states, name).get("omm") or []:
            n = o.get("NORAD_CAT_ID")
            if n is None or n in seen:
                continue
            seen.add(n)
            out.append(("satellites", f"sat:{n}", o.get("OBJECT_NAME") or str(n), f"Satellite · NORAD {n} · {o.get('OBJECT_ID') or ''}".strip(" ·"),
                        None, None, _keys(n, o.get("OBJECT_ID")), _low(o.get("OBJECT_NAME"), n, o.get("OBJECT_ID")), None, "satellites", None))
    return out


def _events(states):
    out = []
    for l in _payload(states, "launches").get("launches") or []:
        if l.get("lat") is not None:
            out.append(("launches", l["id"], l.get("name") or "Launch", f"{l.get('provider') or ''} · {l.get('site') or l.get('pad') or ''}".strip(" ·"),
                        l["lon"], l["lat"], (), _low(l.get("name"), l.get("provider"), l.get("pad"), l.get("site")), None, "launches", None))
    for q in _payload(states, "quakes").get("quakes") or []:
        out.append(("quakes", q["id"], f"M{q['mag']:.1f} {q.get('place') or ''}".strip() if q.get("mag") is not None else (q.get("place") or "Earthquake"),
                    f"{q.get('type') or 'earthquake'} · {q.get('depth_km', '?')} km deep · USGS", q["lon"], q["lat"], _keys(q["id"]),
                    _low("earthquake quake", q.get("place"), q.get("type")), q.get("time"), "quakes", None))
    for feed in ("gdacs", "eonet"):
        for e in _payload(states, feed).get("events") or []:
            if e.get("lat") is None:
                continue
            out.append(("hazards", e["id"], e.get("name") or e.get("title") or e.get("kind"), " · ".join(x for x in (e.get("kind"), e.get("level"), e.get("source")) if x),
                        e["lon"], e["lat"], (), _low(e.get("name"), e.get("title"), e.get("kind"), e.get("countries")), e.get("modified") or e.get("from"), "hazards", None))
    for g in _payload(states, "unrest").get("groups") or []:
        kind = UNREST.get(g.get("cat"), g.get("cat") or "Unrest")
        out.append(("unrest" if (g.get("outlets") or 0) >= 2 else "unrest1", g["id"], f"{kind}: {g['place'].split(',')[0]}",
                    f"{g['place']} · {g.get('outlets')} outlet{'s' if g.get('outlets') != 1 else ''} · GDELT", g["lon"], g["lat"], (),
                    _low(kind, g.get("place"), g.get("action")), g.get("last"), "unrest" if (g.get("outlets") or 0) >= 2 else None, None))
    for e in _payload(states, "outages").get("events") or []:
        if e.get("lat") is None:
            continue
        out.append(("outages", e["id"], f"Internet disruption, {e.get('where')}", f"{e.get('signal')} · IODA", e["lon"], e["lat"], _keys(e.get("code")),
                    _low("internet outage disruption", e.get("where"), e.get("code")), e.get("start"), "outages", None))
    for w in _payload(states, "navwarn").get("warnings") or []:
        if w.get("lat") is None:
            continue
        out.append(("navwarn", w["id"], w.get("title") or f"{(w.get('kind') or '').capitalize()} warning", f"{w.get('ref') or ''} {w.get('area') or ''}".strip(),
                    w["lon"], w["lat"], _keys(w.get("ref")), _low(w.get("title"), w.get("kind"), w.get("ref"), w.get("area"), (w.get("text") or "")[:300]),
                    None, "navwarn", None))
    for c in _payload(states, "front_ukraine").get("changes") or []:
        if c.get("lat") is None:
            continue
        out.append(("front", f"front:c{c['id']}|{c['place']}", c.get("text", "")[:110], f"{c.get('place')} · DeepState", c["lon"], c["lat"], (),
                    _low(c.get("place"), c.get("text")), c.get("time"), "front", None))
    return out


def _news(states):
    out, seen = [], set()
    for feed in ("news", "news_translated"):
        for p in _payload(states, feed).get("places") or []:
            if p["place"] in seen or p.get("lat") is None:
                continue
            seen.add(p["place"])
            out.append(("news", p["place"], p["place"].split(",")[0], f"{p['place']} · {p.get('outlets')} outlets in 6 h · GDELT", p["lon"], p["lat"], (),
                        _low(p["place"]), p.get("last"), "news", None))
    return out


def _fixed(states):
    """Things that do not move: cameras, listening stations, bases, nuclear sites, cables."""
    out = []        # cameras are not here: 40,000 of them stay on disk (hold.py) and are searched there (_cams)
    for r in _payload(states, "sdr").get("receivers") or []:
        out.append(("sdr", "sdr:" + r["id"], r.get("name") or "Receiver", f"Listening station · {r.get('loc') or ''}", r["lon"], r["lat"], (),
                    _low("receiver sdr", r.get("name"), r.get("loc")), None, "sdr", None))
    s = _payload(states, "sites")
    for i, b in enumerate(s.get("military") or []):
        lon, lat, kind, name = b[0], b[1], b[2], b[3]
        out.append(("bases", f"base:{i}", name or f"Military {kind}", " · ".join(x for x in (f"Military {kind}", b[7] if len(b) > 7 else None, b[6] if len(b) > 6 else None) if x),
                    lon, lat, (), _low("military base", kind, name, b[7] if len(b) > 7 else None), None, "bases", None))
    for key, pre in (("plants", "p"), ("facilities", "f"), ("tests", "t")):
        for i, p in enumerate(s.get(key) or []):
            what = {"plants": "Nuclear power plant", "facilities": p.get("kind") or "Nuclear facility", "tests": "Nuclear test site"}[key]
            out.append(("nuclear", f"nuc:{pre}{i}", p.get("name") or what, f"{what}{' · ' + p['status'] if p.get('status') else ''}", p["lon"], p["lat"], (),
                        _low("nuclear", what, p.get("name"), p.get("country")), None, "nuclear", None))
    for f in _payload(states, "cables").get("features") or []:
        lines = f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiLineString" else [f["geometry"]["coordinates"]]
        pts = [pt for line in lines for pt in line[::max(1, len(line) // 40)]]
        if not pts:
            continue
        mid = pts[len(pts) // 2]
        out.append(("cables", f["properties"]["id"], f["properties"].get("name") or "Cable", "Undersea cable · TeleGeography", mid[0], mid[1], (),
                    _low("cable", f["properties"].get("name")), None, "cables", pts))
    return out


def _cams(states, words=None) -> list:
    """Camera entries from data/hold.db: those whose name holds every word, or all of them (words None)."""
    if not hold.cams_sync(states.get("cameras")):
        return []
    rows = hold.cams_named(words, cap=600) if words else hold.query("SELECT id, name, src, lon, lat FROM cams")
    return [("cameras", i, name or "Camera", f"Camera · {src}", lon, lat, (), _low("camera", name), None, "cameras", None) for i, name, src, lon, lat in rows]


class Index:
    """Parts rebuilt when their feeds change; `entries(parts)` hands out the current lists."""

    def __init__(self, collector, ais=None, extras=None):
        self.c, self.ais, self.extras = collector, ais, extras or (lambda: {})
        self.parts: dict[str, tuple] = {}

    def _part(self, name):
        st = self.c.states
        key, fn = {
            "air": (lambda: _fetched(st, "aircraft_world", "aircraft_view", "aircraft_near", "aircraft_military", "vip_aircraft"), lambda: _air(st)),
            "ships": (lambda: _fetched(st, "ships", "usni_fleet") + (int(time.time() // 60),), lambda: _ships(st, self.ais)),
            "sats": (lambda: _fetched(st, "satellites", "recon_sats"), lambda: _sats(st)),
            "events": (lambda: _fetched(st, "launches", "quakes", "gdacs", "eonet", "unrest", "outages", "navwarn", "front_ukraine"), lambda: _events(st)),
            "news": (lambda: _fetched(st, "news", "news_translated"), lambda: _news(st)),
            "fixed": (lambda: _fetched(st, "cameras", "sdr", "sites", "cables"), lambda: _fixed(st)),
            "derived": (lambda: int(time.time() // 60), self._derived),
        }[name]
        k = key()
        have = self.parts.get(name)
        if not have or have[0] != k:
            have = (k, fn())
            self.parts[name] = have
        return have[1]

    def _derived(self):
        """Breaking-news jumps and hotspots: computed in web.py; handed in through `extras`."""
        out, x = [], self.extras()
        for i, s in enumerate(x.get("spikes") or []):
            if s.get("lat") is None:
                continue
            a = (s.get("articles") or [{}])[0]
            out.append(("spikes", s.get("id") or f"spike:{i}", f"Breaking: {s['place'].split(',')[0]}", (a.get("title") or "")[:110], s["lon"], s["lat"], (),
                        _low("breaking", s.get("place"), a.get("title")), s.get("first") or s.get("last"), "spikes", None))
        for i, h in enumerate(x.get("hotspots") or []):
            lead = (h.get("signals") or [{}])[0].get("title") or ""
            out.append(("hotspots", h.get("id") or f"hot:{i}", f"Hotspot: {lead[:80]}".strip(": "),
                        f"{h.get('kinds')} kinds of signal: {', '.join(h.get('families') or [])}", h["lon"], h["lat"], (),
                        _low("hotspot", h.get("country"), " ".join(s.get("title") or "" for s in h.get("signals") or [])), h.get("last"), "hotspots", None))
        return out

    PARTS = ("air", "ships", "sats", "events", "news", "fixed", "derived")
    FOR_KIND = {"military": "air", "vip": "air", "aircraft": "air", "warships": "ships", "ships": "ships", "unrest": "events", "quakes": "events",
                "hazards": "events", "navwarn": "events", "outages": "events", "front": "events", "launches": "events", "spikes": "derived", "hotspots": "derived"}

    def entries(self, parts=PARTS):
        for p in parts:
            yield from self._part(p)

    # ---- search ----
    ORDER = {k: i for i, k in enumerate(("military", "vip", "doomsday", "aircraft", "warships", "ships", "satellites", "hotspots", "spikes", "unrest", "front",
                                         "quakes", "hazards", "navwarn", "outages", "launches", "news", "bases", "nuclear", "cables", "cameras", "sdr", "unrest1"))}

    def find(self, q: str, limit=40, per_layer=8):
        q = q.strip().lower()
        words = [w for w in re.split(r"\s+", q) if w]
        if not words:
            return []
        hits = []
        for e in itertools.chain(self.entries(), _cams(self.c.states, words)):
            text = e[7]
            if not all(w in text for w in words):
                continue
            title = str(e[2]).lower()
            if q in e[6] or q.replace(" ", "") in e[6]:
                score = 100                      # a whole identifier: the callsign, address, MMSI, IMO, NORAD number...
            elif title == q:
                score = 80
            elif title.startswith(q):
                score = 60
            elif all(any(t.startswith(w) for t in re.split(r"[\s,()·/-]+", text)) for w in words):
                score = 40                       # every word starts a word in the name
            else:
                score = 20
            hits.append((score, -self.ORDER.get(e[0], 99), e[8] or 0, e))
        hits.sort(key=lambda h: (h[0], h[1], h[2]), reverse=True)
        out, per = [], {}
        for score, _, _, e in hits:
            if per.get(e[0], 0) >= per_layer:
                continue
            per[e[0]] = per.get(e[0], 0) + 1
            out.append(view(e, score=score))
            if len(out) >= limit:
                break
        counts = {}
        for _, _, _, e in hits:
            counts[e[0]] = counts.get(e[0], 0) + 1
        return {"results": out, "counts": counts, "total": len(hits)}

    # ---- inside an area ----
    def inside(self, shape: dict, kinds=None, layers=None, cap=300):
        test = shape_test(shape)
        if not test:
            return None
        parts = {self.FOR_KIND[k] for k in kinds if k in self.FOR_KIND} if kinds else self.PARTS
        out = []
        cams = (not kinds or "cameras" in kinds) and (not layers or "cameras" in layers) and "fixed" in parts
        for e in itertools.chain(self.entries(parts), _cams(self.c.states) if cams else ()):
            if kinds and e[9] not in kinds:
                continue
            if layers and e[0] not in layers:
                continue
            if e[10]:
                if any(test(p[0], p[1]) for p in e[10]):
                    out.append(e)
            elif e[4] is not None and test(e[4], e[5]):
                out.append(e)
        return out


def view(e, **more):
    return {"layer": e[0], "id": e[1], "title": e[2], "sub": e[3], "lon": e[4], "lat": e[5], "time": e[8], "kind": e[9], **more}


# ---- shapes -----------------------------------------------------------------------------------------------------

R = 6371.0088


def km(lon1, lat1, lon2, lat2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * R * math.asin(min(1, math.sqrt(a)))


def shape_test(shape: dict):
    """A function (lon, lat) -> inside?, for a circle {center: [lon, lat], radius_km} or a polygon {coords: [[lon, lat], ...]}."""
    kind = shape.get("type")
    if kind == "circle":
        (clon, clat), r = shape["center"], float(shape["radius_km"])
        dlat = r / 111.2
        dlon = 360 if abs(clat) + dlat >= 89 else r / (111.2 * math.cos(math.radians(clat)))

        def test(lon, lat):
            if abs(lat - clat) > dlat:
                return False
            if dlon < 180 and abs(((lon - clon + 540) % 360) - 180) > dlon:
                return False
            return km(clon, clat, lon, lat) <= r
        return test
    if kind == "polygon":
        pts = shape.get("coords") or []
        if len(pts) < 3:
            return None
        # unwrap across the date line so neighbouring points never differ by more than 180 degrees
        ring = [list(pts[0])]
        for lon, lat in pts[1:]:
            prev = ring[-1][0]
            while lon - prev > 180:
                lon -= 360
            while lon - prev < -180:
                lon += 360
            ring.append([lon, lat])
        lo_lon, hi_lon = min(p[0] for p in ring), max(p[0] for p in ring)
        lo_lat, hi_lat = min(p[1] for p in ring), max(p[1] for p in ring)

        def inside(x, y):
            c, n = False, len(ring)
            for i in range(n):
                x1, y1 = ring[i]
                x2, y2 = ring[(i + 1) % n]
                if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                    c = not c
            return c

        def test(lon, lat):
            if lat < lo_lat or lat > hi_lat:
                return False
            for x in (lon, lon - 360, lon + 360):
                if lo_lon <= x <= hi_lon and inside(x, lat):
                    return True
            return False
        return test
    return None


def valid_shape(s) -> dict | None:
    """The shape as stored, or None. Circles up to 5,000 km, polygons up to 400 points."""
    if not isinstance(s, dict):
        return None
    try:
        if s.get("type") == "circle":
            lon, lat = (float(v) for v in s["center"])
            r = float(s["radius_km"])
            if -180 <= lon <= 180 and -90 <= lat <= 90 and 0 < r <= 5000:
                return {"type": "circle", "center": [round(lon, 5), round(lat, 5)], "radius_km": round(r, 3)}
        elif s.get("type") in ("polygon", "line"):
            pts = [[round(float(p[0]), 5), round(float(p[1]), 5)] for p in s["coords"]][:400]
            if len(pts) >= (3 if s["type"] == "polygon" else 2) and all(-540 <= p[0] <= 540 and -90 <= p[1] <= 90 for p in pts):
                return {"type": s["type"], "coords": pts}
    except (KeyError, TypeError, ValueError):
        pass
    return None
