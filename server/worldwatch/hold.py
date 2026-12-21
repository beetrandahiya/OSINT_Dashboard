"""Rows the server needs now and then but should not hold in memory: the news window's articles and the camera list.

One SQLite file, data/hold.db, apart from worldwatch.db so its writes never wait on the feed log. Everything in it can
be made again from data/gdelt and the stored camera payload, so it is not backed up and may be deleted at any time.
Measured 2026-12-21: the six-hour news window was 24 MB of Python objects in the sandbox (~42 MB on the M1 with
the translated series full), the camera list 31 MB plus 8 MB in the search index.
"""
import json
import sqlite3
import threading

from . import config

_lock = threading.Lock()
_conn: sqlite3.Connection | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS news_slots (      -- one GDELT file of the window: which series, its slot, when it was published
    series     TEXT NOT NULL,
    stamp      TEXT NOT NULL,
    published  REAL NOT NULL,
    n          INTEGER NOT NULL,
    PRIMARY KEY (series, stamp)
);
CREATE TABLE IF NOT EXISTS news_rows (       -- its articles, as news.parse makes them
    series TEXT NOT NULL, stamp TEXT NOT NULL,
    place TEXT, lat REAL, lon REAL, outlet TEXT, title TEXT, url TEXT, lang TEXT, img TEXT, persons TEXT, near TEXT, flags INTEGER
);
CREATE INDEX IF NOT EXISTS news_rows_slot ON news_rows (series, stamp);
CREATE INDEX IF NOT EXISTS news_rows_place ON news_rows (place);
CREATE INDEX IF NOT EXISTS news_rows_img ON news_rows (img);
CREATE TABLE IF NOT EXISTS cams (
    id TEXT PRIMARY KEY, lon REAL NOT NULL, lat REAL NOT NULL, name TEXT, src TEXT, body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cams_lat ON cams (lat, lon);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
"""


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.DATA.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(config.DATA / "hold.db", timeout=30, check_same_thread=False)
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA synchronous=OFF")       # all of it can be made again: speed over durability
        _conn.executescript(SCHEMA)
        _conn.commit()
    return _conn


def query(sql: str, args=()) -> list:
    with _lock:
        return conn().execute(sql, args).fetchall()


def meta(key: str):
    r = query("SELECT value FROM meta WHERE key = ?", (key,))
    return r[0][0] if r else None


# ---- news window --------------------------------------------------------------------------------------------------

def news_put(series: str, stamp: str, published: float, rows) -> None:
    with _lock:
        c = conn()
        c.execute("DELETE FROM news_rows WHERE series = ? AND stamp = ?", (series, stamp))
        c.executemany("INSERT INTO news_rows (series, stamp, place, lat, lon, outlet, title, url, lang, img, persons, near, flags) "
                      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      [(series, stamp, *r[:9], json.dumps(r[9], separators=(",", ":")) if r[9] else None, r[10]) for r in rows])
        c.execute("INSERT OR REPLACE INTO news_slots (series, stamp, published, n) VALUES (?,?,?,?)", (series, stamp, published, len(rows)))
        c.commit()


def news_slots(series: str) -> dict:
    return {s: (p, n) for s, p, n in query("SELECT stamp, published, n FROM news_slots WHERE series = ?", (series,))}


def news_drop(series: str, before: str) -> None:
    with _lock:
        c = conn()
        c.execute("DELETE FROM news_rows WHERE series = ? AND stamp < ?", (series, before))
        c.execute("DELETE FROM news_slots WHERE series = ? AND stamp < ?", (series, before))
        c.commit()


_COLS = "place, lat, lon, outlet, title, url, lang, img, persons, near, flags"


def _row(r) -> tuple:
    return (*r[:9], tuple(tuple(x) for x in json.loads(r[9])) if r[9] else (), r[10])


def news_rows(series: str, stamp: str) -> list[tuple]:
    return [_row(r) for r in query(f"SELECT {_COLS} FROM news_rows WHERE series = ? AND stamp = ?", (series, stamp))]


def news_place(series: str, place: str) -> list[tuple]:
    """(stamp, row) for one place."""
    return [(r[0], _row(r[1:])) for r in query(f"SELECT stamp, {_COLS} FROM news_rows WHERE series = ? AND place = ?", (series, place))]


def news_has_image(url: str) -> bool:
    return bool(query("SELECT 1 FROM news_rows WHERE img = ? LIMIT 1", (url,)))


# ---- cameras ------------------------------------------------------------------------------------------------------

def cams_load(version: str, cameras: list[dict]) -> None:
    """The camera list of payload `version` (replaces the one held)."""
    with _lock:
        c = conn()
        c.execute("DELETE FROM cams")
        c.executemany("INSERT OR REPLACE INTO cams (id, lon, lat, name, src, body) VALUES (?,?,?,?,?,?)",
                      [(x["id"], x["lon"], x["lat"], x.get("name"), x.get("src"), json.dumps(x, ensure_ascii=False, separators=(",", ":")))
                       for x in cameras if x.get("id") and x.get("lon") is not None and x.get("lat") is not None])
        c.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('cams', ?)", (version,))
        c.commit()


def cams_box(s: float, n: float, w: float, e: float, body: bool):
    """Cameras with s <= lat <= n and w <= lon <= e (no wrap; the caller splits a box across 180)."""
    cols = "lon, lat, body" if body else "lon, lat"
    return query(f"SELECT {cols} FROM cams WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?", (s, n, w, e))


def cam(id_: str) -> dict | None:
    r = query("SELECT body FROM cams WHERE id = ?", (id_,))
    return json.loads(r[0][0]) if r else None


def cams_named(words: list[str], cap: int = 400) -> list[tuple]:
    """(id, name, src, lon, lat) of cameras whose "camera <name>" holds every word (SQLite folds ASCII case only)."""
    sql = "SELECT id, name, src, lon, lat FROM cams WHERE " + " AND ".join(["('camera ' || coalesce(name, '')) LIKE ? ESCAPE '\\'"] * len(words)) + f" LIMIT {int(cap)}"
    esc = [("%" + w.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%") for w in words]
    return query(sql, esc)


_sync = threading.Lock()


def cams_sync(st) -> bool:
    """Make the table hold the camera list of the cameras feed's current payload. False while there is none."""
    enc = st.encoded() if st else None
    if enc is None:
        return meta("cams") is not None          # nothing new to load: the last list held is still right
    if meta("cams") == enc.version:
        return True
    with _sync:
        if meta("cams") != enc.version:
            cams_load(enc.version, (st.payload or {}).get("cameras") or [])
    return True
