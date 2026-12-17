"""Routes of the Sources page (/feeds): what the collector log says about each feed over the last 24 hours, one
feed's newest tries, and which optional keys this server has, and one write: a key pasted into the page is saved in the data folder.

Keys: only whether a key is present (file or environment variable) ever leaves this module, never its value. Saving
answers only on the computer the server runs on (or over Tailscale with WW_LOOKUP_REMOTE=1) and only to our own page
(the lookup tool's guard)."""
import asyncio
import json
import os
import re
import time
from pathlib import Path

from starlette.responses import JSONResponse
from starlette.routing import Route

from . import ais, cams, config, db
from .feeds import FEEDS
from .lookup.api import refuse

DAY = 86400
KEPT = 7 * DAY                 # db.log_fetch deletes older rows

# How a feed is fetched. Timed feeds write every try to the collector log. A feed without a fetch function is
# either asked on request (its tries are counted in memory, not logged) or the aisstream live stream.
STREAMS = {"ships_world"}
EXTRA = {"windy": "request"}   # added by web.status(), not in FEEDS: asked for the area on screen only
KIND = {f.name: ("timer" if f.fetch else "stream" if f.name in STREAMS else "request") for f in FEEDS} | EXTRA
STALE = {f.name: f.stale_after for f in FEEDS}

# (id, name, file in the data folder, environment variable, what it unlocks, how the server reads it, where to get it)
KEYS = [
    ("aisstream", "aisstream.io", "aisstream-key.txt", "WW_AISSTREAM_KEY", "Ships worldwide", ais.key,
     "https://aisstream.io/authenticate"),
    ("cloudflare", "Cloudflare Radar", "cloudflare-token.txt", "WW_CLOUDFLARE_TOKEN", "Hijacks, route leaks, outage notes",
     config.cloudflare_token, "https://dash.cloudflare.com/profile/api-tokens"),
    ("opensanctions", "OpenSanctions", "opensanctions-key.txt", "WW_OPENSANCTIONS_KEY", "Sanctions check in dossiers",
     config.opensanctions_key, "https://www.opensanctions.org/api/"),
    ("windy", "Windy", "windy-key.txt", "WW_WINDY_KEY", "Public webcams worldwide", config.windy_key, "https://api.windy.com/keys"),
    ("brave", "Brave Search", "brave-key.txt", "WW_BRAVE_KEY", "Ship photos (VesselFinder)", config.brave_key,
     "https://api-dashboard.search.brave.com/"),
    ("github", "GitHub", "github-token.txt", "WW_GITHUB_TOKEN", "Investigate: 5,000 GitHub requests an hour, not 60",
     config.github_token, "https://github.com/settings/personal-access-tokens/new"),
    ("contact", "Contact address", "contact.txt", "WW_CONTACT", "Aircraft photos (planespotters.net asks for one)",
     config.contact, None),
]
# Camera lists that need a free key: the 511 sites share one file ({"<host>": "<key>"}), Sweden has its own.
# FL511 and 511PA publish no developer page; their key is requested from the account page after signing in.
NO_DOC = {"fl511.com", "www.511pa.com"}
CAMERAS = [(f"511:{host}", name if place in name else f"{name}, {place}", host)
           for host, name, place in sorted(cams.IBI.values(), key=lambda v: v[2])]
CAM_FILE = "511-keys.json"
SWEDEN = ("trafikverket", "Trafikverket, Sweden", "trafikverket-key.txt", "https://data.trafikverket.se/")
FEED_OF = {"cloudflare": "cf_radar"}    # a timed feed that should run at once once its key is saved
on_saved = None                          # set by web.py: what to start when a key is saved (collector, ship stream)


def _home(p: Path) -> str:
    """The data folder as the owner would type it: ~/worldwatch-data on the M1, ~/OSINT_Dashboard/data here."""
    s, h = str(p), str(Path.home())
    return "~" + s[len(h):] if s == h or s.startswith(h + os.sep) else s


def _cam_keys() -> tuple[dict, str | None]:
    try:
        keys = config.camera_keys()
    except OSError:
        return {}, f"{CAM_FILE} is there but could not be read"
    return keys, keys.pop("_error", None)


def _keys() -> list[dict]:
    out = []
    for kid, name, file, env, unlocks, read, url in KEYS:
        try:
            present, problem = bool(read()), None      # the value is dropped right here
        except OSError:
            present, problem = False, "the file is there but could not be read"
        out.append({"id": kid, "name": name, "file": file, "env": env, "unlocks": unlocks, "set": present,
                    "key": file != "contact.txt", "url": url, "group": "services",
                    "via": ("environment" if os.environ.get(env, "").strip() else "file") if present else None,
                    "problem": problem})
    keys, problem = _cam_keys()
    for kid, name, host in CAMERAS:
        present = bool(keys.get(host) or keys.get(host.removeprefix("www.")))
        out.append({"id": kid, "name": name, "file": CAM_FILE, "env": None, "unlocks": "Traffic cameras",
                    "set": present, "key": True, "group": "cameras", "via": "file" if present else None,
                    "url": f"https://{host}/{'my511' if host in NO_DOC else 'developers/doc'}",
                    "how": ("Sign up, confirm the email, sign in; the site publishes no developer page, so look for the"
                            " developer key in your account" if host in NO_DOC else
                            "Sign up, confirm the email, sign in, then request the developer key on that page"),
                    "problem": problem})
    kid, name, file, url = SWEDEN
    out.append({"id": kid, "name": name, "file": file, "env": None, "unlocks": "Traffic cameras", "group": "cameras",
                "set": bool(keys.get("trafikverket")), "key": True, "via": "file" if keys.get("trafikverket") else None,
                "url": url, "how": "Make an account, confirm the email, then create a key under your account", "problem": None})
    return out


def _write(path: Path, text: str | None):
    """Replace a key file in one step, readable by this user only; None removes it."""
    if text is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.part")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w") as f:
            f.write(text)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    os.chmod(path, 0o600)


def _save(kid: str, value: str | None) -> str:
    """Write one key; returns what happens next, in words. Raises ValueError with a sentence for the page."""
    if kid.startswith("511:"):
        host = kid[4:]
        if host not in {h for _, _, h in CAMERAS}:
            raise ValueError("No such camera list.")
        f = config.DATA / CAM_FILE
        try:
            have = json.loads(f.read_text()) if f.exists() else {}
        except ValueError:
            raise ValueError(f"{CAM_FILE} in the data folder is not valid JSON. Fix or delete it first.")
        if not isinstance(have, dict):
            raise ValueError(f"{CAM_FILE} in the data folder is not a list of keys. Fix or delete it first.")
        for k in (host, host.removeprefix("www.")):
            have.pop(k, None)
        if value is not None:
            have[host] = value
        _write(f, json.dumps(have, indent=1, sort_keys=True) + "\n" if have else None)
        return "The camera lists are read again now; new cameras show in about two minutes."
    if kid == SWEDEN[0]:
        _write(config.DATA / SWEDEN[2], None if value is None else value + "\n")
        return "The camera lists are read again now; new cameras show in about two minutes."
    row = next((k for k in KEYS if k[0] == kid), None)
    if not row:
        raise ValueError("No such key.")
    if os.environ.get(row[3], "").strip():
        raise ValueError(f"This key is set by the variable {row[3]}, which wins over the file. Change it there.")
    _write(config.DATA / row[2], None if value is None else value + "\n")
    return {"aisstream": "The ship stream starts now.", "cloudflare": "Cloudflare Radar is asked again now."}.get(
        kid, "Used from the next request that needs it.")


KEY_TEXT = re.compile(r"[\x21-\x7e]{4,4000}")          # one word of printable ASCII: no spaces, no line breaks
CONTACT_TEXT = re.compile(r"[^\x00-\x1f\x7f]{3,300}")


async def save_key(request):
    bad = refuse(request, True)
    if bad:
        return bad
    if int(request.headers.get("content-length") or 0) > 8000:
        return JSONResponse({"error": "Too long for a key."}, status_code=400)
    try:
        d = json.loads(await request.body() or b"{}")
        kid, value = str(d.get("id") or ""), d.get("value")
        if value is not None:
            value = str(value).strip()
            ok = CONTACT_TEXT if kid == "contact" else KEY_TEXT
            if not ok.fullmatch(value):
                raise ValueError("That does not look like a key: one line, no spaces." if kid != "contact"
                                 else "One line, an email or web address.")
        note = await asyncio.to_thread(_save, kid, value)
    except ValueError as e:
        return JSONResponse({"error": str(e) or "Not understood."}, status_code=400)
    except OSError as e:
        return JSONResponse({"error": f"Could not write the file: {e.strerror or e}"}, status_code=500)
    if on_saved:
        try:
            on_saved("cameras" if kid.startswith("511:") or kid == SWEDEN[0] else FEED_OF.get(kid) or kid)
        except Exception:
            pass
    return JSONResponse({"ok": True, "note": note if value is not None else "Removed.", "keys": _keys()},
                        headers={"Cache-Control": "no-store"})


def _day_counts(since: float):
    with db._lock:
        c = db.conn()
        # INDEXED BY: without statistics the planner walks the whole (feed, started) index to group by feed;
        # the started index reads only the last day
        rows = c.execute("SELECT feed, COUNT(*), SUM(ok), SUM(bytes) FROM fetches INDEXED BY fetches_started "
                         "WHERE started > ? GROUP BY feed", (since,)).fetchall()
        oldest = c.execute("SELECT MIN(started) FROM fetches").fetchone()[0]
    return rows, oldest


async def sources(request):
    now = time.time()
    rows, oldest = await asyncio.to_thread(_day_counts, now - DAY)
    seen = {r[0]: r for r in rows}
    feeds = {}
    for name, kind in KIND.items():
        r = seen.get(name) or (name, 0, 0, 0)
        feeds[name] = {"tries": r[1], "ok": r[2] or 0, "failed": r[1] - (r[2] or 0), "bytes": r[3] or 0,
                       "kind": kind, "stale_after": STALE.get(name)}
    body = {"now": now, "window": DAY, "kept": KEPT, "oldest": oldest, "feeds": feeds,
            "totals": {"tries": sum(r[1] for r in rows), "bytes": sum(r[3] or 0 for r in rows)},
            "keys": _keys(), "data_dir": _home(config.DATA)}
    return JSONResponse(body, headers={"Cache-Control": "no-store"})


def _tries(feed: str, n: int):
    with db._lock:
        c = db.conn()
        rows = c.execute("SELECT started, ms, ok, bytes, items, data_time, error FROM fetches WHERE feed = ? "
                         "ORDER BY started DESC LIMIT ?", (feed, n)).fetchall()
        total = c.execute("SELECT COUNT(*) FROM fetches WHERE feed = ?", (feed,)).fetchone()[0]
    return rows, total


async def tries(request):
    feed = request.path_params["feed"]
    if feed not in KIND:
        return JSONResponse({"error": "no such feed"}, status_code=404)
    try:
        n = max(1, min(50, int(request.query_params.get("n", 20))))
    except ValueError:
        n = 20
    rows, total = await asyncio.to_thread(_tries, feed, n)
    return JSONResponse({"now": time.time(), "feed": feed, "kind": KIND[feed], "kept": KEPT, "total": total,
                         "tries": [{"started": r[0], "ms": r[1], "ok": bool(r[2]), "bytes": r[3], "items": r[4],
                                    "data_time": r[5], "error": r[6]} for r in rows]},
                        headers={"Cache-Control": "no-store"})


routes = [
    Route("/api/sources", sources),
    Route("/api/sources/{feed}/tries", tries),
    Route("/api/sources/key", save_key, methods=["POST"]),
]
