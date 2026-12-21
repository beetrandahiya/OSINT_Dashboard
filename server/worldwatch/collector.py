"""Runs every feed on its own timer and keeps an honest record of what happened.

A feed is in exactly one state:
  waiting  not fetched yet in this run (older saved data, if any, is shown with its real age)
  ok       the last fetch worked and the data is as fresh as this source can be
  late     the last fetch worked but the source's own timestamp is older than it should be
  failing  the last fetch failed; the last good data stays, with its age
"""
import asyncio
import ctypes
import json
import random
import sys
import time

import httpx

from . import config, db, wire
from .feeds import FEEDS, Feed, Fetcher


# Feeds the server itself reads seldom or never (it hands them to pages, which get the kept gzip bytes): their payload
# is dropped from memory once it is in the database and nobody asked for it for COLD_IDLE seconds, and read back from
# the database when something asks. Measured 2026-12-21 as Python objects: cameras 31 MB, sites 7.6, sanctioned 3.0,
# cables 2.9, GPSJAM 2.8, satellite catalogue 2.6, fires 2.5, space weather 1.4 (of 64 MB for all feeds).
COLD = {"cameras", "sites", "sanctioned", "cables", "gps", "sat_catalog", "fires", "space_weather", "sdr", "travel_advice",
        "ems", "maxar_events", "courts_icc", "satellites", "recon_sats"}
COLD_IDLE = 120


class FeedState:
    def __init__(self, feed: Feed):
        self.feed = feed
        self.cold = feed.name in COLD
        self._payload = None
        self.gen = 0                           # moves on with every new payload; caches of things made from it key on this
        self.stored_gen: int | None = None     # the payload of this generation is in the database and not in memory
        self.used = 0.0                        # when the payload was last asked for
        self.fetched: float | None = None      # last good fetch, our clock
        self.from_disk = False                 # the data shown was saved by an earlier run
        self.data_time: float | None = None
        self.data_label: str | None = None
        self.items: int | None = None
        self.note: str | None = None
        self.tried: float | None = None        # last attempt, good or bad
        self.error: str | None = None
        self.ok_count = 0
        self.fail_count = 0
        self.fails_in_a_row = 0
        self.last_ms: int | None = None
        self.last_bytes: int | None = None
        self.total_bytes = 0
        self.next_at: float | None = None
        self.enc: wire.Encoded | None = None   # the payload serialised and gzipped once (wire.py); None until built
        self.enc_gen: int | None = None        # the generation `enc` was built from
        self.saved_at = 0.0                    # when the payload was last written to the database
        self.saved_version: str | None = None  # and the version written

    @property
    def payload(self):
        p = self._payload
        if p is None and self.stored_gen is not None and self.stored_gen == self.gen:
            saved = db.load_latest(self.feed.name)          # a cold feed: read back from the database
            if saved and saved.get("version") == self.saved_version:
                p = self._payload = saved["payload"]
        self.used = time.time()
        return p

    @payload.setter
    def payload(self, value):
        # `used` too: a new payload stays in memory at least COLD_IDLE, longer than its write to the database takes
        self._payload, self.gen, self.stored_gen, self.used = value, self.gen + 1, None, time.time()

    def has_payload(self) -> bool:
        """True when there is data, without reading a cold feed back from the database."""
        return self._payload is not None or (self.stored_gen is not None and self.stored_gen == self.gen)

    def cool(self, now: float) -> bool:
        """Drop a cold feed's payload from memory when the database holds exactly it and nobody asked for a while."""
        if (not self.cold or self._payload is None or now - self.used < COLD_IDLE or self.enc is None
                or self.enc_gen != self.gen or self.saved_version != self.enc.version or not self.enc.ready()):
            return False
        self._payload, self.stored_gen = None, self.gen
        return True

    def state(self, now: float) -> str:
        if self.feed.fetch is None and self.error is None:
            return "ok"                      # on-request feeds are fine while nobody asks
        if self.tried is None:
            return "waiting"
        if self.error:
            return "failing"
        f = self.feed
        if f.stale_after and self.data_time and now - self.data_time > f.stale_after:
            return "late"
        return "ok"

    def public(self, now: float) -> dict:
        f = self.feed
        return {
            "name": f.name, "layer": f.layer, "source": f.source, "home": f.home, "interval": f.interval,
            "limit_note": f.limit_note, "state": self.state(now), "fetched": self.fetched, "from_disk": self.from_disk,
            "data_time": self.data_time, "data_label": self.data_label, "items": self.items, "note": self.note,
            "tried": self.tried, "error": self.error, "ok_count": self.ok_count, "fail_count": self.fail_count,
            "last_ms": self.last_ms, "last_bytes": self.last_bytes, "total_bytes": self.total_bytes, "next_at": self.next_at,
            # changes only when the payload's bytes change (a refetch that brings back the same data keeps it): the page
            # downloads a feed again only when this moved
            "version": self.enc.version if self.enc is not None and self.enc_gen == self.gen else None,
        }

    def encoded(self) -> "wire.Encoded | None":
        """The kept encoding of the current payload, or None when it must be built first (see Collector.encode)."""
        return self.enc if self.enc is not None and self.enc_gen == self.gen else None


class Collector:
    def __init__(self):
        self.started = time.time()
        self.states = {f.name: FeedState(f) for f in FEEDS}
        self._tasks: list[asyncio.Task] = []
        self._client: httpx.AsyncClient | None = None
        self.clock_diffs: list[float] = []
        self.trails: dict[str, list] = {}     # aircraft hex -> [(time, lon, lat, alt m), ...] as we received them (see _remember)
        self._full: dict[str, float] = {}     # hex -> when the military / Munich feed last had it (those trails are kept whole)
        self._pruned = 0.0

    async def start(self):
        for st in self.states.values():      # show what an earlier run saved, clearly marked
            saved = db.load_latest(st.feed.name, decode=not st.cold) if st.feed.fetch else None
            if saved:
                st.fetched, st.data_time, st.items, st.from_disk = saved["fetched"], saved["data_time"], saved["items"], True
                st.note, st.data_label = saved.get("note") or st.note, saved.get("label") or st.data_label
                st.saved_at, st.saved_version = time.time(), saved["version"]
                if st.cold and saved["version"]:
                    # not decoded at all: its kept answer is made from the stored bytes, and the payload is read back
                    # only when the server itself needs it
                    st.payload = None
                    st.stored_gen = st.gen
                    st.enc, st.enc_gen = wire.Encoded(saved["version"], _stored(st.feed.name), b'"payload":' + saved["raw"].encode("utf-8")), st.gen
                else:
                    st.payload = saved["payload"] if "payload" in saved else json.loads(saved["raw"])
        self._client = httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10), follow_redirects=True,
                                         headers={"User-Agent": config.USER_AGENT, "Accept-Encoding": "gzip"})
        # WW_NO_COLLECT=1: a second server for trying out pages shows what the first one saved and fetches nothing
        # (two collectors would ask every upstream service twice)
        for i, st in enumerate(s for s in self.states.values() if s.feed.fetch and not config.NO_COLLECT):
            self._tasks.append(asyncio.create_task(self._run(st, first_delay=i * 0.6)))
        self._tasks.append(asyncio.create_task(self._encode_saved()))
        self._tasks.append(asyncio.create_task(self._cooler()))

    async def _cooler(self):
        """Every minute: cold feeds nobody asked for lately leave memory (FeedState.cool), and on Linux the C allocator
        hands memory freed since back to the system (_trim)."""
        while True:
            await asyncio.sleep(60)
            now = time.time()
            for st in self.states.values():
                if st.cold and st.enc is not None and st.enc_gen == st.gen and not st.enc.ready():
                    await asyncio.to_thread(st.enc.prepare)        # the gzip part first: it replaces the plain bytes
                st.cool(now)
            if _trim:
                await asyncio.to_thread(_trim)

    async def _encode_saved(self):
        for st in list(self.states.values()):     # versions of the payloads restored from disk, one after the other in a thread
            await self._encode(st)

    async def stop(self):
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        if self._client:
            await self._client.aclose()

    async def _run(self, st: FeedState, first_delay: float):
        st.next_at = time.time() + first_delay
        await asyncio.sleep(first_delay)
        st.wake = asyncio.Event()
        while True:
            st.wake.clear()                   # a soon() during the run below runs the feed again right after it
            wait = await self._once(st)
            st.next_at = time.time() + wait
            try:
                await asyncio.wait_for(st.wake.wait(), wait)
            except asyncio.TimeoutError:
                pass

    def soon(self, name: str) -> bool:
        """Run a timed feed now instead of at its next turn (after a key for it was saved). False when it is not running."""
        st = self.states.get(name)
        wake = getattr(st, "wake", None)
        if wake is None:
            return False
        wake.set()
        return True

    async def _once(self, st: FeedState) -> float:
        feed, f = st.feed, Fetcher(self._client)
        started, t0 = time.time(), time.perf_counter()
        try:
            res = await feed.fetch(feed, f)
            self.clock_diffs = (self.clock_diffs + f.clock_diffs)[-40:]
        except asyncio.CancelledError:
            raise
        except Exception as e:
            ms = int((time.perf_counter() - t0) * 1000)
            st.tried, st.last_ms, st.last_bytes = started, ms, f.wire_bytes
            st.total_bytes += f.wire_bytes
            st.fail_count += 1
            st.fails_in_a_row += 1
            st.error = _describe(e)
            await asyncio.to_thread(db.log_fetch, feed.name, started, ms, False, f.wire_bytes, None, None, st.error)
            # back off, doubling up to the normal interval (or 10 minutes for the fast feeds)
            backoff = min(max(feed.interval, 600), feed.min_retry * 2 ** (st.fails_in_a_row - 1))
            return max(feed.min_retry, backoff) * random.uniform(0.9, 1.1)
        ms = int((time.perf_counter() - t0) * 1000)
        st.tried = st.fetched = started
        st.from_disk = False
        st.payload, st.items, st.data_time, st.data_label, st.note = res.payload, res.items, res.data_time, res.data_label, res.note
        st.error, st.fails_in_a_row = None, 0
        st.ok_count += 1
        if feed.name in ("aircraft_near", "aircraft_military") and res.data_time:
            self._remember(res.payload["aircraft"], res.data_time)
        st.last_ms, st.last_bytes = ms, f.wire_bytes
        st.total_bytes += f.wire_bytes
        await asyncio.to_thread(db.log_fetch, feed.name, started, ms, True, f.wire_bytes, res.items, res.data_time, None)
        enc, raw = await self._encode(st)
        # the news windows and unrest are rebuilt from data/gdelt at start, so their multi-MB payloads (new at every
        # fetch) are written at most every 15 minutes; everything else when its bytes changed (db.save_latest)
        # (the same bytes again only move the small latest_seen row, so a restart shows the true age)
        same = enc is not None and enc.version == st.saved_version
        if raw is not None and (same or feed.name not in self.SAVE_EVERY or time.time() - st.saved_at > self.SAVE_EVERY[feed.name]):
            if not same:
                st.saved_at, st.saved_version = time.time(), enc.version
            await asyncio.to_thread(db.save_latest, feed.name, started, res.data_time, res.items, raw, enc.version, res.note, res.data_label)
        return feed.interval * random.uniform(0.97, 1.03)

    # measured over 15 min: news/unrest change at every fetch and are rebuilt from data/gdelt anyway; ships and the
    # aircraft feeds change at every fetch and are stale within minutes. A restored payload keeps its own fetch time,
    # so a payload saved a while before a restart is shown with its true age.
    SAVE_EVERY = {"news": 900, "news_translated": 900, "unrest": 900, "ships": 600, "aircraft_military": 600, "aircraft_near": 600, "quakes": 300}

    async def _encode(self, st: FeedState):
        """The feed's current payload serialised once, in a worker thread (a 2.5 MB payload takes ~20 ms): its version,
        and its bytes for the database when they were made now."""
        enc = st.encoded()
        if enc is not None or not st.has_payload():
            return enc, None
        payload, gen = st.payload, st.gen
        try:
            enc, raw = await asyncio.to_thread(wire.encode_payload, payload)
        except (TypeError, ValueError):
            return None, None        # not plain JSON (NaN, ...): the data route answers the slow way
        if st.cold:
            # the kept answer must not hold the payload alive: gzipped now from these bytes, and its rare uncompressed
            # form made from the database (stored right after this)
            enc.inner, enc.make = b'"payload":' + raw, _stored(st.feed.name)
            await asyncio.to_thread(enc.prepare)
        if st.gen == gen:
            st.enc, st.enc_gen = enc, gen
        return enc, raw

    async def encode(self, st: FeedState) -> "wire.Encoded | None":
        """The kept answer of a feed, gzipped (in a thread) the first time someone asks for it."""
        enc = (await self._encode(st))[0]
        if enc is not None and not enc.ready():
            await asyncio.to_thread(enc.prepare)
        return enc

    # Trails are for two things: the selected aircraft's path when OpenSky has none (`/api/track`), and orbit / tanker
    # detection (patterns.py), which reads the military and Munich feeds. Those two feeds keep every position (4 s
    # apart at most) for 3 hours. The live area feed (whatever part of the map a page is zoomed in on, every ~5 s, often
    # hundreds of aircraft) only adds one point per 30 s per aircraft, for an hour, so a page left open on a busy
    # region cannot fill the memory: it had grown by ~100 MB per watched region.
    FULL_KEEP, AREA_KEEP, AREA_STEP = 3 * 3600, 3600, 30
    FULL_CAP, AREA_CAP, MAX_TRAILS = 2700, 120, 12000      # points per aircraft (3 h at 4 s; 1 h at 30 s), aircraft kept

    def _remember(self, aircraft: list[dict], data_time: float, area: bool = False):
        """Keep the positions we were really given, so a selected aircraft can show where it has been."""
        full = self._full
        for a in aircraft:
            hex_, lon, lat = a.get("hex"), a.get("lon"), a.get("lat")
            if not hex_ or lon is None or lat is None:
                continue
            t = data_time - (a.get("seen_pos_s") or 0)
            if not area:
                full[hex_] = data_time
            thin = area and data_time - full.get(hex_, 0) > 600
            tr = self.trails.get(hex_)
            if tr is None:
                tr = self.trails[hex_] = []
            if not tr or (t > tr[-1][0] + (self.AREA_STEP if thin else 4) and (lon, lat) != (tr[-1][1], tr[-1][2])):
                alt = a.get("alt_ft")
                tr.append((round(t, 1), lon, lat, 0 if alt == "ground" else round(alt * 0.3048) if isinstance(alt, (int, float)) else None))
                cap = self.FULL_CAP if hex_ in full else self.AREA_CAP
                if len(tr) > cap + 50:                       # trimmed in steps, not one pop(0) per point
                    del tr[:len(tr) - cap]
        now = time.time()
        if now - self._pruned > 60:          # once a minute, not on every answer
            self._pruned = now
            self._prune(now)

    def _prune(self, now: float):
        full = self._full
        for hex_ in [h for h, t in full.items() if now - t > self.FULL_KEEP]:
            del full[hex_]
        for hex_, tr in list(self.trails.items()):
            old = now - (self.FULL_KEEP if hex_ in full else self.AREA_KEEP)
            if tr and tr[0][0] < old:
                i = next((i for i, p in enumerate(tr) if p[0] >= old), len(tr))
                del tr[:i]
            if not tr:
                del self.trails[hex_]
        if len(self.trails) > self.MAX_TRAILS:              # hard cap: drop the aircraft heard from longest ago, area-only first
            order = sorted(self.trails, key=lambda h: (h in full, self.trails[h][-1][0]))
            for hex_ in order[:len(self.trails) - self.MAX_TRAILS]:
                del self.trails[hex_]

    def status(self) -> dict:
        now = time.time()
        d = sorted(self.clock_diffs)
        # Date headers only have whole seconds, so this is good to about a second.
        clock = {"offset_s": round(d[len(d) // 2], 1), "samples": len(d)} if d else None
        return {"now": now, "started": self.started, "clock": clock, "feeds": [s.public(now) for s in self.states.values()]}


def _libc_trim():
    """A call that hands memory the C allocator holds free back to the system, or None.
    Linux (glibc): malloc_trim(0). glibc keeps memory freed by Python in its per-thread arenas: measured 2026-12-21 in the
    sandbox, ~170 MB of the server's 476 MB sat in the arenas of the worker threads (asyncio.to_thread), and the
    process stayed at the size of its biggest moments. With it: 335 MB instead of 476 MB after 11 minutes.
    macOS: malloc_zone_pressure_relief(NULL, 0), the documented way to ask every malloc zone to give back what it can.
    NOT TESTED on a Mac (the sandbox is Linux): if the M1's footprint does not drop, this is why."""
    try:
        if sys.platform.startswith("linux"):
            f = ctypes.CDLL("libc.so.6").malloc_trim
            f.argtypes, f.restype = [ctypes.c_size_t], ctypes.c_int
            return lambda: f(0)
        if sys.platform == "darwin":
            f = ctypes.CDLL("/usr/lib/libSystem.B.dylib").malloc_zone_pressure_relief
            f.argtypes, f.restype = [ctypes.c_void_p, ctypes.c_size_t], ctypes.c_size_t
            return lambda: f(None, 0)
    except (OSError, AttributeError):
        pass
    return None


_trim = _libc_trim()


def _stored(name: str):
    """The uncompressed answer of a cold feed, made from the database (for the rare client that does not take gzip)."""
    def make() -> bytes:
        saved = db.load_latest(name, decode=False)
        return b'"payload":' + (saved["raw"].encode("utf-8") if saved else b"null")
    return make


def _describe(e: Exception) -> str:
    if isinstance(e, httpx.HTTPStatusError):
        body = e.response.text[:140].replace("\n", " ").strip()
        return f"HTTP {e.response.status_code} from {e.request.url.host}" + (f": {body}" if body else "")
    if isinstance(e, httpx.TimeoutException):
        return f"timed out ({type(e).__name__})"
    if isinstance(e, httpx.HTTPError):
        return f"network error ({type(e).__name__}): {e}"[:200]
    return f"could not read the answer ({type(e).__name__}): {e}"[:200]
