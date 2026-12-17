"""Public cameras: only cameras their operators publish openly for everyone (road and traffic authorities, public
weather cameras), never private or unsecured cameras. Camera lists are read once a day; the picture is fetched when a
card opens. Every list is the operator's own (or the file the operator's own public map reads), keyless.

Sources (all without a key):
- London: Transport for London JamCams (open data, "Powered by TfL Open Data"); a still and a short video clip.
- New York City: NYC DOT traffic cameras (webcams.nyctmc.org).
- California: Caltrans CCTV, one list per district (12); still image, and a live stream (HLS, plays in Safari).
- Singapore: Land Transport Authority traffic images via data.gov.sg (Singapore Open Data Licence).
- Hong Kong: Transport Department traffic snapshots (DATA.GOV.HK).
- Finland: Fintraffic road weather cameras via Digitraffic (CC BY 4.0), several views per station.
Added 2026-12-17, each checked from the sandbox (list answers, positions parse, a picture comes back):
- United States: WSDOT, Ohio DOT (OHGO), Michigan DOT (MiDrive), TxDOT (25 districts; the picture is base64 in a JSON
  answer, see `/api/cam/image?tx=`), MnDOT / CDOT / NYSDOT (CARS "511x" map file: HLS streams and stills), Nebraska,
  Kansas (with KC Scout), Iowa, Indiana (CARS 511 map API), Oregon TripCheck, North Dakota, South Dakota and Montana
  (Iteris CDN files), South Carolina and Virginia (HLS + still), Maryland CHART, Delaware and Missouri (HLS only),
  Alabama ALGO Traffic (HLS + still).
- Canada: DriveBC, City of Calgary and City of Toronto open data, City of Ottawa traffic cameras.
- Europe: Spain DGT, Madrid (Informo), Autostrade per l'Italia (short clips), Croatia (HAC / HAK / Bina Istra), Lithuania
  (Via Lietuva), Estonia (Transpordiamet), Norway (Statens vegvesen), Iceland (Vegagerðin), Ireland (TII, CARS map API),
  Geneva (SITG), Andorra (Mobilitat), Luxembourg (CITA).
- Asia-Pacific: Taiwan Highway Bureau, New Zealand (NZTA), Queensland (QLDTraffic traffic and flood cameras), Japan
  (MLIT road cameras: picture names change every 15 minutes, so the picture is looked up on request, `?jp=`).
"""
import base64
import calendar
import html
import json
import math
import re
import time

SOURCES = {
    "tfl": ("Transport for London", "https://tfl.gov.uk/traffic/status/"),
    "nyc": ("NYC DOT", "https://webcams.nyctmc.org"),
    "caltrans": ("Caltrans", "https://cwwp2.dot.ca.gov"),
    "sg": ("Land Transport Authority, Singapore", "https://data.gov.sg"),
    "hk": ("Transport Department, Hong Kong", "https://data.gov.hk"),
    "fi": ("Fintraffic (Digitraffic)", "https://www.digitraffic.fi"),
    "wsdot": ("WSDOT", "https://wsdot.com/travel/real-time/map/"),
    "oh": ("Ohio DOT (OHGO)", "https://ohgo.com"),
    "mi": ("Michigan DOT (MiDrive)", "https://mdotjboss.state.mi.us/MiDrive/map"),
    "tx": ("TxDOT", "https://its.txdot.gov"),
    "mn": ("MnDOT (511mn)", "https://511mn.org"),
    "co": ("CDOT (COtrip)", "https://www.cotrip.org"),
    "ny": ("NYSDOT (511NY)", "https://511ny.org"),
    "ne": ("Nebraska DOT (511)", "https://new.511.nebraska.gov"),
    "ks": ("KDOT (KanDrive)", "https://www.kandrive.gov"),
    "ia": ("Iowa DOT (511ia)", "https://511ia.org"),
    "in": ("INDOT (511in)", "https://511in.org"),
    "or": ("ODOT (TripCheck)", "https://tripcheck.com"),
    "nd": ("NDDOT", "https://www.dot.nd.gov/travel-info/"),
    "sd": ("SDDOT (SD511)", "https://sd511.org"),
    "mt": ("MDT (511mt)", "https://www.mdt511.com"),
    "sc": ("SCDOT (511sc)", "https://www.511sc.org"),
    "va": ("VDOT (511 Virginia)", "https://511.vdot.virginia.gov"),
    "md": ("MDOT SHA (CHART)", "https://chart.maryland.gov"),
    "de": ("DelDOT", "https://deldot.gov/map/"),
    "mo": ("MoDOT (Traveler Information)", "https://traveler.modot.org"),
    "al": ("ALDOT (ALGO Traffic)", "https://algotraffic.com"),
    "bc": ("DriveBC", "https://www.drivebc.ca"),
    "cgy": ("City of Calgary", "https://data.calgary.ca"),
    "tor": ("City of Toronto", "https://open.toronto.ca"),
    "ott": ("City of Ottawa", "https://traffic.ottawa.ca"),
    "es": ("DGT, Spain", "https://www.dgt.es"),
    "mad": ("Madrid city (Informo)", "https://informo.madrid.es"),
    "it": ("Autostrade per l'Italia", "https://www.autostrade.it/it/webcam"),
    "hr": ("Hrvatske autoceste (HAC)", "https://www.hak.hr"),
    "lt": ("Via Lietuva (eismoinfo.lt)", "https://eismoinfo.lt"),
    "ee": ("Transpordiamet (Tark Tee)", "https://www.tarktee.ee"),
    "no": ("Statens vegvesen", "https://www.vegvesen.no/trafikk/"),
    "is": ("Vegagerðin", "https://www.vegagerdin.is"),
    "ie": ("TII (Transport Infrastructure Ireland)", "https://traffic.tii.ie"),
    "gva": ("Canton of Geneva (SITG)", "https://ge.ch/sitg/"),
    "ad": ("Mobilitat Andorra", "https://www.mobilitat.ad"),
    "lu": ("CITA Luxembourg", "https://www.cita.lu"),
    "tw": ("Highway Bureau, Taiwan (THB)", "https://www.thb.gov.tw"),
    "nz": ("NZ Transport Agency Waka Kotahi", "https://www.journeys.nzta.govt.nz"),
    "qld": ("Queensland TMR (QLDTraffic)", "https://qldtraffic.qld.gov.au"),
    "jp": ("MLIT road cameras, Japan", "https://www.road-info-prvs.mlit.go.jp"),
    "se": ("Trafikverket, Sweden", "https://www.trafikverket.se/trafikinformation/"),
}

# 511 sites built on one platform (IBI Group / Arcadis): each has the same documented developer API,
# https://<host>/api/v2/get/cameras?key=..., and each gives its own free key (sign-up on the site, then "Developers").
# Keys in data/511-keys.json, {"<host>": "<key>"}. Their websites' own list endpoint (/List/GetData/) is closed to
# robots in their robots.txt, so it is not used.
IBI = {"on": ("511on.ca", "Ontario 511", "Ontario"), "ab": ("511.alberta.ca", "511 Alberta", "Alberta"),
       "fl": ("fl511.com", "FL511", "Florida"), "ga": ("511ga.org", "511 Georgia", "Georgia"),
       "pa": ("www.511pa.com", "511PA", "Pennsylvania"), "az": ("az511.gov", "AZ511", "Arizona"),
       "id": ("511.idaho.gov", "Idaho 511", "Idaho"), "nv": ("www.nvroads.com", "Nevada 511", "Nevada"),
       "ut": ("udottraffic.utah.gov", "UDOT Traffic", "Utah"), "wi": ("511wi.gov", "511 Wisconsin", "Wisconsin"),
       "ct": ("ctroads.org", "CTroads", "Connecticut"), "la": ("511la.org", "511 Louisiana", "Louisiana")}
for _k, (_h, _n, _p) in IBI.items():
    SOURCES[_k] = (_n, f"https://{_h}/cctv")
# The image proxy fetches only from these places (host + path prefix); anything else is refused.
_PATHS = [
    r"s3-eu-west-1\.amazonaws\.com/jamcams\.tfl\.gov\.uk/", r"webcams\.nyctmc\.org/api/cameras/", r"cwwp2\.dot\.ca\.gov/data/",
    r"images\.data\.gov\.sg/api/traffic-images/", r"tdcctv\.data\.one\.gov\.hk/", r"weathercam\.digitraffic\.fi/",
    r"images\.wsdot\.wa\.gov/", r"itscameras\.dot\.state\.oh\.us/images/", r"micamerasimages\.net/",
    r"public\.carsprogram\.org/cameras/", r"cocam\.carsprogram\.org/Snapshots/", r"kscam\.carsprogram\.org/",
    r"irecam\.carsprogram\.org/", r"dot511\.nebraska\.gov/images/", r"atmsqf\.iowadot\.gov/(?:snapshots|SNAPSHOTS)/",
    r"www\.kcscout\.net/TransSuite\.VCS\.CameraSnapshots/", r"tripcheck\.com/RoadCams/cams/", r"www\.dot\.nd\.gov/travel-info/cameras/",
    r"sd\.cdn\.iteris-atis\.com/camera_images/", r"mt\.cdn\.iteris-atis\.com/rwis_images/", r"scdotsnap\.us-east-1\.skyvdn\.com/",
    r"snapshot\.vdotcameras\.com/", r"api\.algotraffic\.com/v4/Cameras/", r"www\.drivebc\.ca/images/",
    r"trafficcam\.calgary\.ca/", r"opendata\.toronto\.ca/transportation/tmc/rescucameraimages/CameraImages/",
    r"etraffic\.dgt\.es/camarasEtraffic/", r"informo\.madrid\.es/cameras/", r"www\.hak\.hr/info/kamere/", r"cro3-tmp\.hac\.hr/cameras/",
    r"kamere\.binaistra\.com/", r"www\.tarktee\.ee/images/", r"kamera\.atlas\.vegvesen\.no/api/images/",
    r"www\.vegagerdin\.is/vgdata/vefmyndavelar/", r"app2\.ge\.ch/tercameras/", r"imgs\.mobilitat\.ad/prod/",
    r"www\.cita\.lu/info_trafic/cameras/images/", r"cctv-ss0\d\.thb\.gov\.tw/", r"trafficnz\.info/camera/",
    r"cameras\.qldtraffic\.qld\.gov\.au/", r"www\.road-info-prvs\.mlit\.go\.jp/roadinfo/img/doro_gazo/pc/",
]
# the operators whose picture address needs a query string: only the camera number (or Michigan's fixed one) may follow
_PATHS += [re.escape(h) + r"/map/Cctv/" for h, _n, _p in IBI.values()] + [r"api\.trafikinfo\.trafikverket\.se/v1/Images/"]
_QUERY = [r"micamerasimages\.net/image-\d{9}-\d{2}-\d{2}\.jpg\?bucket=ftp", r"traffic\.ottawa\.ca/map/camera\?id=\d{1,6}", r"eismoinfo\.lt/eismoinfo-backend/image-provider/camera/last\?id=\d{1,6}"]
IMAGE_HOSTS = re.compile(r"^https://(?!.*\.\.)(?:(?:" + "|".join(_PATHS) + r")[\w./%+()-]+|" + "|".join(_QUERY) + r")$")


def _cam(src, cid, name, lat, lon, img=(), video=None, view=None, area=None):
    """One camera for the payload: position rounded to ~1 m, empty fields left out (35,000 cameras add up)."""
    c = {"id": f"{src}:{cid}", "src": src, "name": re.sub(r"\s+", " ", str(name or "")).strip() or None, "lat": round(float(lat), 5),
         "lon": round(float(lon), 5), "img": [u for u in img if u]}
    for k, v in (("video", video), ("view", view), ("area", area)):
        if v:
            c[k] = re.sub(r"\s+", " ", str(v)).strip()
    return c


def _inside(lat, lon, box):
    """box = (south, north, west, east); rows outside their operator's own area are mis-placed and left out."""
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return False
    return box[0] <= lat <= box[1] and box[2] <= lon <= box[3]


def _ok(url, pattern=None):
    """An https address the proxy accepts (or, for streams, one on the expected host)."""
    return bool(url) and (pattern.match(url) if pattern else IMAGE_HOSTS.match(url))


def tfl(d: list) -> list:
    out = []
    for x in d:
        p = {a["key"]: a["value"] for a in x.get("additionalProperties", [])}
        if p.get("available") == "false" or not p.get("imageUrl"):
            continue
        out.append({"id": "tfl:" + x["id"], "src": "tfl", "name": x.get("commonName"), "lat": x["lat"], "lon": x["lon"],
                    "img": [p["imageUrl"]], "video": p.get("videoUrl"), "view": (p.get("view") or "").replace("\\/", "/") or None})
    return out


def nyc(d: list) -> list:
    return [{"id": "nyc:" + x["id"], "src": "nyc", "name": x.get("name"), "lat": x["latitude"], "lon": x["longitude"], "img": [x["imageUrl"]],
             "area": x.get("area")} for x in d if str(x.get("isOnline")).lower() == "true" and x.get("imageUrl")]


def caltrans(d: dict) -> list:
    out = []
    for row in d.get("data", []):
        c = row.get("cctv", {})
        if str(c.get("inService")).lower() != "true":
            continue
        loc, im = c.get("location", {}), c.get("imageData", {})
        url = (im.get("static") or {}).get("currentImageURL")
        try:
            lat, lon = float(loc["latitude"]), float(loc["longitude"])
        except (KeyError, ValueError, TypeError):
            continue
        if not url:
            continue
        out.append({"id": f"ca:{loc.get('district')}:{c.get('index')}", "src": "caltrans", "name": loc.get("locationName"), "lat": lat, "lon": lon,
                    "img": [url], "video": im.get("streamingVideoURL") or None, "view": loc.get("direction"), "area": loc.get("nearbyPlace")})
    return out


def singapore(d: dict) -> list:
    items = d.get("items") or [{}]
    return [{"id": "sg:" + c["camera_id"], "src": "sg", "name": f"Camera {c['camera_id']}", "lat": c["location"]["latitude"], "lon": c["location"]["longitude"],
             "img": [c["image"]], "taken": c.get("timestamp")} for c in items[0].get("cameras", [])]


def hongkong(xml: str) -> list:
    out = []
    for block in re.findall(r"<image>(.*?)</image>", xml, re.S):
        g = lambda t: html.unescape((re.search(rf"<{t}>(.*?)</{t}>", block, re.S) or [None, ""])[1]).strip()
        try:
            out.append({"id": "hk:" + g("key"), "src": "hk", "name": g("description"), "lat": float(g("latitude")), "lon": float(g("longitude")),
                        "img": [g("url")], "area": g("district")})
        except ValueError:
            continue
    return out


def finland(d: dict) -> list:
    out = []
    for f in d.get("features", []):
        p = f.get("properties", {})
        presets = [x["id"] for x in p.get("presets", []) if x.get("inCollection")]
        if p.get("collectionStatus") != "GATHERING" or not presets:
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        out.append({"id": "fi:" + p["id"], "src": "fi", "name": (p.get("name") or "").replace("_", " "), "lat": lat, "lon": lon,
                    "img": [f"https://weathercam.digitraffic.fi/{x}.jpg" for x in presets]})
    return out


# ---- added 2026-12-17 ------------------------------------------------------------------------------------------------

def picture_type(body: bytes, ctype: str | None) -> str | None:
    """The picture's media type, or None when the answer is not a picture (an empty file, an error page). Some
    operators send JPEGs as binary/octet-stream (Queensland's flood cameras), so the first bytes decide."""
    if not body:
        return None
    for magic, kind in ((b"\xff\xd8", "image/jpeg"), (b"\x89PNG", "image/png"), (b"GIF8", "image/gif"), (b"RIFF", "image/webp")):
        if body.startswith(magic):
            return kind
    return ctype if (ctype or "").startswith("image/") else None


def _merc(x, y):
    """Web Mercator metres -> (lat, lon)."""
    r = 6378137.0
    return math.degrees(2 * math.atan(math.exp(y / r)) - math.pi / 2), math.degrees(x / r)


WS_VIEW = {"N": "North", "S": "South", "E": "East", "W": "West"}   # "B" (both ways) and "O" say nothing


def wsdot(raw: bytes) -> list:
    """WSDOT's travel-map camera file (Windows-1252 text, Web Mercator). Only WSDOT's own pictures: the file also
    carries Oregon's TripCheck cameras (read from TripCheck itself) and a few private webcams, which are left out."""
    d = json.loads(raw.decode("cp1252", errors="replace"))
    out, seen = [], set()
    for f in d.get("features", []):
        a, g = f.get("attributes") or {}, f.get("geometry") or {}
        url = (a.get("ImageURL") or "").strip()
        if not url.startswith("https://images.wsdot.wa.gov/") or not _ok(url) or a.get("CameraID") in seen or g.get("x") is None:
            continue
        lat, lon = _merc(g["x"], g["y"])
        if _inside(lat, lon, (45.3, 49.2, -125.0, -116.0)):
            seen.add(a.get("CameraID"))
            out.append(_cam("wsdot", a.get("CameraID"), a.get("CameraTitle"), lat, lon, [url], view=WS_VIEW.get(a.get("CompassDirection"))))
    return out


def ohio(d: list) -> list:
    """OHGO's map list (the whole state in one box). Its pictures on ODOT's camera server only: the list also carries
    Kentucky's TRIMARC cameras near Cincinnati, whose server does not answer."""
    out = []
    for s in d:
        views = [re.sub(r"^(https://itscameras\.dot\.state\.oh\.us):443/", r"\1/", (c.get("LargeURL") or "").strip()) for c in s.get("Cameras") or []]
        views = [u for u in views if u.startswith("https://itscameras.dot.state.oh.us/") and _ok(u)]
        if views and _inside(s.get("Latitude"), s.get("Longitude"), (38.2, 42.4, -85.0, -80.3)):
            out.append(_cam("oh", str(s.get("Id") or "").lstrip("0"), re.sub(r",\s*\d+\s*$", "", s.get("Location") or ""), s["Latitude"], s["Longitude"],
                            list(dict.fromkeys(views))[:4]))
    return out


def michigan(d: list) -> list:
    """MDOT MiDrive's list: its fields carry rendered HTML, so the position comes from the "Go to" link and the
    picture from the <img> tag."""
    out = []
    for r in d:
        co, im = r.get("county") or "", r.get("image") or ""
        ll = re.search(r"lat=(-?[\d.]+)&(?:amp;)?lon=(-?[\d.]+)", co)
        src = re.search(r'src="(https://[^"?]+(?:\?bucket=ftp)?)', im)
        cid = re.search(r"[?&]id=(\d+)", co)
        url = src and re.sub(r"^(https://micamerasimages\.net)/thumbs/([\w.-]+)\.flv\.jpg$", r"\1/\2.jpg", src[1])   # where the thumbnail redirects
        if ll and url and cid and _ok(url) and _inside(ll[1], ll[2], (41.6, 48.3, -90.5, -82.1)):
            out.append(_cam("mi", cid[1], f"{r.get('route') or ''} {r.get('location') or ''}", ll[1], ll[2], [url],
                            area=html.unescape(re.sub(r"<a\b.*?</a>|<[^>]+>", "", co))))
    return out


TX_DISTRICTS = {"ABL": "Abilene", "AMA": "Amarillo", "ATL": "Atlanta", "AUS": "Austin", "BMT": "Beaumont", "BWD": "Brownwood",
                "BRY": "Bryan", "CHS": "Childress", "CRP": "Corpus Christi", "DAL": "Dallas", "ELP": "El Paso", "FTW": "Fort Worth",
                "HOU": "Houston", "LRD": "Laredo", "LBB": "Lubbock", "LFK": "Lufkin", "ODA": "Odessa", "PAR": "Paris", "PHR": "Pharr",
                "SJT": "San Angelo", "SAT": "San Antonio", "TYL": "Tyler", "WAC": "Waco", "WFS": "Wichita Falls", "YKM": "Yoakum"}
TX_LIST = "https://its.txdot.gov/its/DistrictIts/GetCctvStatusListByDistrict?districtCode={}"
TX_SNAPSHOT = "https://its.txdot.gov/its/DistrictIts/GetCctvSnapshotByIcdId"


def txdot(d: dict, district: str) -> list:
    """One TxDOT district's camera list (its.txdot.gov). The picture is not a file: TxDOT answers each camera's
    snapshot as base64 inside JSON, so `img` only marks it and the proxy asks by camera id (`?tx=`)."""
    out = {}
    for rows in (d.get("roadwayCctvStatuses") or {}).values():
        for r in rows or []:
            cid = r.get("icd_Id")
            if (not isinstance(cid, str) or not cid.strip() or len(cid) > 120 or r.get("hasSnapshot") is not True
                    or r.get("statusDescription") in ("Device Error", "Device Offline")
                    or not _inside(r.get("latitude"), r.get("longitude"), (25.8, 36.6, -106.7, -93.4))):
                continue
            out[cid] = _cam("tx", f"{district}:{cid}", r.get("name") or cid, r["latitude"], r["longitude"], ["tx"],
                            view=(r.get("equipLoc") or {}).get("direction"), area=f"TxDOT {TX_DISTRICTS[district]} district")
    return list(out.values())


CARS_STREAM = re.compile(r"^https://(video\.dot\.state\.mn\.us|publicstreamer\d\.cotrip\.org|s\d+\.nysdot\.skyvdn\.com)/[\w./%-]+\.m3u8$")


def cars511x(d: dict, src: str, box) -> list:
    """The CARS "511x" map file (MnDOT, CDOT, NYSDOT): one point per site, its first live stream (HLS) and its stills.
    NYSDOT's file repeats NYC DOT's cameras (nyctmc.org), which are already read from NYC DOT itself."""
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        if p.get("type") != "cameras" or p.get("public") is False or not _inside(lat, lon, box):
            continue
        views = [v for v in p.get("views") or [] if not v.get("broken") and "nyctmc.org" not in (v.get("url") or "")]
        stream = next((v["url"] for v in views if v.get("type") == "WMP" and CARS_STREAM.match(v.get("url") or "")), None)
        stills = [v.get("videoPreviewUrl") if v.get("type") == "WMP" else v.get("url") for v in views]
        stills = list(dict.fromkeys(u for u in stills if _ok(u or "")))[:4]
        if stills or stream:
            out.append(_cam(src, p.get("id"), p.get("name"), lat, lon, stills, video=stream, area=(p.get("location") or {}).get("cityReference")))
    return out


CARS_QUERY = ("query MapFeatures($input: MapFeaturesArgs!) { mapFeaturesQuery(input: $input) { mapFeatures { title uri "
              "features { geometry } __typename ... on Camera { active views(limit: 1) { category ... on CameraView { url } } } } "
              "error { message } } }")


def cars_query(box) -> dict:
    """The question a CARS 511 site's own map asks (zoom 16 makes it list cameras, not clusters)."""
    return {"query": CARS_QUERY, "variables": {"input": {"north": box[1], "south": box[0], "east": box[3], "west": box[2], "zoom": 16,
                                                         "layerSlugs": ["normalCameras"], "nonClusterableUris": None}}}


def cars_graphql(d: dict, src: str, box) -> list:
    """The answer of a CARS 511 site's map API (Nebraska, Kansas, Iowa, Indiana, Ireland): one still per camera; the
    address's query string is a cache-buster and is dropped."""
    out = []
    for f in ((d.get("data") or {}).get("mapFeaturesQuery") or {}).get("mapFeatures") or []:
        if f.get("__typename") != "Camera" or f.get("active") is False:
            continue
        url = (((f.get("views") or [{}])[0] or {}).get("url") or "").split("?")[0]
        m = re.fullmatch(r"camera/(\d+)", f.get("uri") or "")
        lon, lat = ((((f.get("features") or [{}])[0] or {}).get("geometry") or {}).get("coordinates") or [None, None])[:2]
        if m and _ok(url) and _inside(lat, lon, box):
            out.append(_cam(src, m[1], f.get("title"), lat, lon, [url]))
    return out


def oregon(text: str) -> list:
    """TripCheck's camera inventory (an Esri feature set served as a .js file). A camera id listed twice (two views
    of one junction) becomes one camera with both pictures."""
    from urllib.parse import quote
    d = json.loads(text[text.index("{"):])
    out, seen = {}, set()
    for f in d.get("features", []):
        a = f.get("attributes") or {}
        url = "https://tripcheck.com/RoadCams/cams/" + quote((a.get("filename") or "").strip())
        if a.get("filename") and _ok(url) and url not in seen and _inside(a.get("latitude"), a.get("longitude"), (41.8, 46.4, -124.8, -116.3)):
            seen.add(url)
            cid = a.get("cameraId")
            if cid in out:
                out[cid]["img"] = out[cid]["img"][:3] + [url]
            else:
                out[cid] = _cam("or", cid, a.get("title"), a["latitude"], a["longitude"], [url], area=(a.get("route") or "").strip())
    return list(out.values())


def north_dakota(d: dict) -> list:
    """NDDOT's travel-map file: one point per site with several views (one per direction)."""
    out = []
    for f in d.get("features", []):
        p, (lon, lat) = f.get("properties") or {}, ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        views = [c for c in p.get("Cameras") or [] if _ok(c.get("FullPath") or "")]
        if views and _inside(lat, lon, (45.8, 49.1, -104.2, -96.4)):
            d0 = views[0].get("Description") or ""
            name = re.sub(rf"\s*-\s*{re.escape(views[0].get('Direction') or '~')}\b", "", d0) if views[0].get("Direction") else d0
            out.append(_cam("nd", f.get("id"), name, lat, lon, [c["FullPath"] for c in views][:4], area=p.get("Region")))
    return out


def iteris(d: dict, src: str, box, seen: set) -> list:
    """An Iteris traveller-map file (South Dakota's cameras and road-weather stations, Montana's road-weather
    stations): one point per site, several views. `seen` drops pictures already taken from the state's other file."""
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        cams = [c for c in p.get("cameras") or [] if _ok(c.get("image") or "") and c["image"] not in seen]
        if not cams or not _inside(lat, lon, box):
            continue
        seen.update(c["image"] for c in cams)
        first = cams[0].get("description") or ""
        name = p.get("name") or re.sub(r"\s*(looking|road surface).*$", "", first, flags=re.I) or p.get("description")
        out.append(_cam(src, f.get("id") or p.get("id") or f"{lat:.4f},{lon:.4f}", name, lat, lon, [c["image"] for c in cams][:4],
                        area=p.get("route") or p.get("description")))
    return out


def iteris_streams(d: dict, src: str, box, stream_host: str) -> list:
    """An Iteris 511 camera layer with live streams (South Carolina, Virginia): the HLS stream and a still."""
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        if str(p.get("active")).lower() == "false" or not _inside(lat, lon, box):
            continue
        img = re.sub(r"/thumbs/([\w-]+)\.flv\.png$", r"/\1.png", p.get("image_url") or "")   # where the thumbnail redirects
        stream = p.get("https_url") or ""
        stream = stream if (re.match(rf"^https://{stream_host}/rtplive/[\w-]+/playlist\.m3u8$", stream) and str(p.get("problem_stream")).lower() != "true") else None
        if _ok(img) or stream:
            out.append(_cam(src, p.get("id") or p.get("name"), p.get("description"), lat, lon, [img] if _ok(img) else [], video=stream,
                            view=p.get("direction"), area=p.get("jurisdiction") or p.get("route")))
    return out


def maryland(d: dict) -> list:
    """Maryland CHART's camera map list: live streams only (HLS on MDOT SHA's own servers), no stills."""
    out = []
    for x in d.get("data", []):
        host, cid = x.get("cctvIp") or "", x.get("id") or ""
        if (x.get("commMode") == "ONLINE" and x.get("opStatus") != "COMM_FAILURE" and re.fullmatch(r"strmr\d+\.sha\.maryland\.gov", host)
                and re.fullmatch(r"[0-9a-f]{32}", cid) and _inside(x.get("lat"), x.get("lon"), (37.8, 39.8, -79.6, -74.9))):
            out.append(_cam("md", cid, x.get("description") or x.get("name"), x["lat"], x["lon"], video=f"https://{host}/rtplive/{cid}/playlist.m3u8",
                            area=", ".join(x.get("cameraCategories") or [])))
    return out


def delaware(d: dict) -> list:
    """DelDOT's camera list: live streams only (HLS on video.deldot.gov)."""
    out = []
    for x in d.get("videoCameras", []):
        u = re.sub(r"^https://video\.deldot\.gov:443/", "https://video.deldot.gov/", (x.get("urls") or {}).get("m3u8s") or "")
        if (x.get("enabled") and x.get("status") == "Active" and re.fullmatch(r"https://video\.deldot\.gov/live/[\w.-]+/playlist\.m3u8", u)
                and _inside(x.get("lat"), x.get("lon"), (38.4, 39.9, -75.8, -75.0))):
            out.append(_cam("de", x.get("id"), x.get("title"), x["lat"], x["lon"], video=u, area=f"{x['county']} County" if x.get("county") else None))
    return out


def missouri(d: list) -> list:
    """MoDOT's traveller-map stream list: live streams only (HLS on MoDOT's and Ozarks Traffic's streaming servers).
    Kansas City's cameras go through a KC Scout relay that refuses outside requests (403), so they are left out."""
    out = []
    for x in d:
        u = x.get("html") or ""
        if (not x.get("err") and re.fullmatch(r"https://([a-z0-9]+\.streamlock\.net|s\d\.ozarkstrafficoneview\.com)/[\w@./%-]+\.m3u8", u)
                and _inside(x.get("y"), x.get("x"), (35.9, 40.7, -95.8, -89.0))):
            name = (x.get("location") or "").replace("_", " ")
            out.append(_cam("mo", x.get("location") or u, name, x["y"], x["x"], video=u))
    return out


def alabama(d: list) -> list:
    """ALDOT's ALGO Traffic camera list: a live stream (HLS) and a snapshot per camera."""
    out = []
    for x in d:
        loc, hls = x.get("location") or {}, (x.get("playbackUrls") or {}).get("hls") or ""
        img = x.get("snapshotImageUrl") or ""
        if x.get("accessLevel") not in (None, "Public") or not _inside(loc.get("latitude"), loc.get("longitude"), (30.1, 35.1, -88.6, -84.8)):
            continue
        hls = hls if re.fullmatch(r"https://[\w.-]+\.wowza\.com/[\w@./%-]+\.m3u8", hls) else None
        if _ok(img) or hls:
            name = " at ".join(s for s in (loc.get("displayRouteDesignator"), loc.get("displayCrossStreet")) if s)
            out.append(_cam("al", x.get("id"), name, loc["latitude"], loc["longitude"], [img] if _ok(img) else [], video=hls,
                            view=loc.get("direction"), area=loc.get("city")))
    return out


def drivebc(d: list) -> list:
    """DriveBC's webcam list (the new drivebc.ca API): cameras switched on and not marked stale."""
    out = []
    for x in d:
        loc = (x.get("location") or {}).get("coordinates") or [None, None]
        url = f"https://www.drivebc.ca/images/{x.get('id')}.jpg"
        if x.get("is_on") and x.get("should_appear", True) and not x.get("marked_stale") and _inside(loc[1], loc[0], (48.2, 60.1, -139.1, -114.0)):
            out.append(_cam("bc", x.get("id"), x.get("name"), loc[1], loc[0], [url], view=x.get("orientation"), area=x.get("caption")))
    return out


def calgary(d: list) -> list:
    out = []
    for x in d:
        url = (x.get("camera_url") or {}).get("url") or ""
        lon, lat = ((x.get("point") or {}).get("coordinates") or [None, None])[:2]
        if _ok(url) and _inside(lat, lon, (50.8, 51.3, -114.4, -113.8)):
            out.append(_cam("cgy", url.rsplit("/", 1)[-1].split(".")[0], x.get("camera_location"), lat, lon, [url], area=x.get("quadrant")))
    return out


def toronto(d: dict) -> list:
    out = []
    for f in d.get("features", []):
        p, g = f.get("properties") or {}, f.get("geometry") or {}
        pt = g.get("coordinates") or [None, None]
        lon, lat = (pt[0] if g.get("type") == "MultiPoint" and pt else pt)[:2]
        url = p.get("IMAGEURL") or ""
        if _ok(url) and _inside(lat, lon, (43.5, 43.9, -79.7, -79.1)):
            out.append(_cam("tor", p.get("REC_ID"), " / ".join(s for s in (p.get("MAINROAD"), p.get("CROSSROAD")) if s), lat, lon, [url]))
    return out


def ottawa(d: list) -> list:
    """The City of Ottawa's traffic-camera list (its own cameras and Ontario's MTO cameras in the city)."""
    out = []
    for x in d:
        n = x.get("number")
        url = f"https://traffic.ottawa.ca/map/camera?id={n}"
        if isinstance(n, int) and _ok(url) and _inside(x.get("latitude"), x.get("longitude"), (44.9, 45.6, -76.4, -75.2)):
            out.append(_cam("ott", n, x.get("description"), x["latitude"], x["longitude"], [url]))
    return out


def spain(d: dict) -> list:
    """DGT's national camera list (etraffic.dgt.es), the one its own traffic map reads. Its ids repeat now and then,
    so a camera is known by its picture's number."""
    out, seen = [], set()
    for x in d.get("camaras", []):
        url = x.get("imagen") or ""
        m = re.search(r"/(\d{1,8})\.jpe?g$", url)
        if m and m[1] not in seen and _ok(url) and _inside(x.get("latitud"), x.get("longitud"), (27.5, 43.9, -18.3, 4.4)):
            seen.add(m[1])
            name = f"{x.get('carretera') or ''} km {x['pk']}" if x.get("pk") else x.get("carretera")
            out.append(_cam("es", m[1], name, x["latitud"], x["longitud"], [url], view=None if x.get("sentido") in (None, "", "-") else x["sentido"]))
    return out


def madrid(kml: str) -> list:
    """Madrid's Informo camera KML: number, name and point per camera; the picture is Camara<number>.jpg."""
    out, seen = [], set()
    for pm in re.findall(r"<Placemark>(.*?)</Placemark>", kml, re.S):
        val = lambda k: html.unescape((re.search(rf'<Data name="{k}">\s*<Value>([^<]*)</Value>', pm) or [None, ""])[1]).strip()
        n, xy = val("Numero"), re.search(r"<coordinates>\s*(-?[\d.]+),(-?[\d.]+)", pm)
        if re.fullmatch(r"\d{1,6}", n) and n not in seen and xy and _inside(xy[2], xy[1], (40.25, 40.65, -3.95, -3.5)):
            seen.add(n)
            out.append(_cam("mad", n, val("Nombre"), xy[2], xy[1], [f"https://informo.madrid.es/cameras/Camara{n}.jpg"]))
    return out


def italy(d: dict) -> list:
    """Autostrade per l'Italia's motorway webcams: a short clip per camera, replaced in place every few minutes (the
    file name stays the same from one list to the next), no still."""
    out = []
    for w in d.get("webcams", []):
        clip = ((w.get("frames") or {}).get("V") or {}).get("t_url") or ""
        if re.fullmatch(r"[a-z0-9]{2,8}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-\d{1,4}\.mp4", clip) and _inside(w.get("n_crd_lat"), w.get("n_crd_lon"), (35.4, 47.2, 6.5, 18.6)):
            out.append(_cam("it", w.get("c_tel"), w.get("t_des_pub") or w.get("t_des"), w["n_crd_lat"], w["n_crd_lon"],
                            video="https://video.autostrade.it/video-mp4_hq/" + clip, area=w.get("t_des_str")))
    return out


def croatia(d: list) -> list:
    """Croatia's camera publication (Hrvatske autoceste): pictures on HAK's, HAC's and Bina Istra's servers."""
    out = []
    for x in d:
        url = x.get("ImageUrl") or ""
        if _ok(url) and _inside(x.get("Latitude"), x.get("Longitude"), (42.3, 46.6, 13.4, 19.5)):
            title = next((t.get("value") for t in x.get("Titles") or [] if t.get("value")), None)
            out.append(_cam("hr", x.get("Id"), title, x["Latitude"], x["Longitude"], [url], area=x.get("Highway")))
    return out


def lithuania(table: list, layer: list, now: float | None = None) -> list:
    """Via Lietuva (eismoinfo.lt): the camera table (names, newest picture time) joined to the map layer (positions in
    WGS84 with lks=false). The table is the cameras that still send pictures; ones silent for 3 hours are left out."""
    now = now or time.time()
    pos = {}
    for lay in layer or []:
        for f in lay.get("features") or []:
            pt = ((f.get("points") or [{}])[0] or {}).get("point")
            if f.get("id") is not None and pt:
                pos[str(f["id"])] = pt
    out = []
    for x in table or []:
        cid = str(x.get("id") or "")
        p = pos.get(cid)
        if not re.fullmatch(r"\d{1,6}", cid) or not p or now - (x.get("date") or 0) / 1000 > 3 * 3600 or not _inside(p[0], p[1], (53.8, 56.5, 20.9, 26.9)):
            continue
        name = (x.get("name") or "").strip()
        road = " ".join(s for s in (x.get("roadNr"), x.get("roadName")) if s)
        out.append(_cam("lt", cid, name, p[0], p[1], [f"https://eismoinfo.lt/eismoinfo-backend/image-provider/camera/last?id={cid}"], area=road))
    return out


EE_LIST = ("https://www.tarktee.ee/tarktee/rest/services/tram/road_cameras/MapServer/0/query?where=1%3D1"
           "&outFields=site_name,image_path,image_time&outSR=4326&f=json")


def estonia(d: dict, now: float | None = None) -> list:
    """Estonia's road-weather cameras (Transpordiamet's Tark Tee map). Every picture gets a new file name, so `img`
    only marks it and the proxy looks the current one up (`?ee=<camera number>`). Silent for 3 hours: left out."""
    now = now or time.time()
    out = []
    for f in d.get("features", []):
        a, g = f.get("attributes") or {}, f.get("geometry") or {}
        m = re.fullmatch(r"(\d{1,5})/\d{1,5}_\d{12}\.jpe?g", a.get("image_path") or "")
        if m and now - (a.get("image_time") or 0) / 1000 < 3 * 3600 and _inside(g.get("y"), g.get("x"), (57.4, 59.9, 21.6, 28.3)):
            out.append(_cam("ee", m[1], a.get("site_name"), g["y"], g["x"], ["ee"]))
    return out


def estonia_picture(d: dict, num: str) -> str | None:
    for f in d.get("features", []):
        p = (f.get("attributes") or {}).get("image_path") or ""
        if p.startswith(num + "/") and re.fullmatch(r"\d{1,5}/\d{1,5}_\d{12}\.jpe?g", p):
            return "https://www.tarktee.ee/images/" + p
    return None


def norway(d: dict) -> list:
    """Statens vegvesen's camera list (DATEX CctvSimple over WFS): cameras whose pictures are available."""
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        url = p.get("STILL_IMAGE_URL") or ""
        if p.get("STATUS_STILL_IMAGE_AVAILABILITY") == "videoOrImagesAvailable" and _ok(url) and _inside(lat, lon, (57.8, 71.3, 4.4, 31.3)):
            out.append(_cam("no", p.get("CAMERA_ID"), p.get("DESCRIPTION"), lat, lon, [url], view=p.get("ORIENTATION_DESCRIPTION"), area=p.get("ROAD_NUMBER")))
    return out


def iceland(d: list) -> list:
    out = []
    for x in d:
        url = x.get("Slod") or ""
        if _ok(url) and _inside(x.get("Breidd"), x.get("Lengd"), (63.2, 66.7, -24.6, -13.4)):
            out.append(_cam("is", url.rsplit("/", 1)[-1].rsplit(".", 1)[0], x.get("Skyring") or x.get("Myndavel"), x["Breidd"], x["Lengd"], [url],
                            area=" ".join(s for s in (x.get("NrVegur") and f"Road {x['NrVegur']}", x.get("Vegheiti")) if s)))
    return out


def geneva(d: dict) -> list:
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        imgs = list(dict.fromkeys(u for u in (p.get("IMAGE_ALLER"), p.get("IMAGE_RETOUR")) if _ok(u or "")))
        if imgs and _inside(lat, lon, (46.1, 46.4, 5.9, 6.4)):
            out.append(_cam("gva", p.get("OBJECTID") or f.get("id"), p.get("NOM"), lat, lon, imgs))
    return out


def andorra(d: dict) -> list:
    """Andorra's Mobilitat cameras: short animated GIFs of the last minutes."""
    out = []
    for x in d.get("result", []):
        url = (x.get("url_gif") or "").split("?")[0]
        if _ok(url) and _inside(x.get("lat"), x.get("lng"), (42.4, 42.7, 1.4, 1.8)):
            out.append(_cam("ad", x.get("id"), x.get("title"), x["lat"], x["lng"], [url]))
    return out


def luxembourg(kml: str) -> list:
    """CITA's motorway camera KML; the picture is cccam_<number>.jpg."""
    out = []
    for n, name, xy in re.findall(r'<Placemark id="camera_(\d{1,6})">.*?<name>(.*?)</name>.*?<coordinates>\s*([^<]+)</coordinates>', kml, re.S):
        lon, lat = (xy.split(",") + [None, None])[:2]
        if _inside(lat, lon, (49.4, 50.2, 5.7, 6.6)):
            out.append(_cam("lu", n, html.unescape(name), lat, lon, [f"https://www.cita.lu/info_trafic/cameras/images/cccam_{n}.jpg"]))
    return out


def taiwan(d: list) -> list:
    """The Highway Bureau's camera list (provincial highways); each camera's still is <its address>/snapshot. The
    two freeway cameras in the list are MJPEG streams on another server and are left out."""
    out = []
    for x in d:
        base = re.sub(r"^(https://cctv-ss0\d\.thb\.gov\.tw):443/", r"\1/", x.get("html") or "")
        url = base + "/snapshot"
        if re.match(r"^https://cctv-ss0\d\.thb\.gov\.tw/[\w+.()-]+$", base) and _ok(url) and _inside(x.get("gisy"), x.get("gisx"), (21.8, 26.4, 118.1, 122.1)):
            stake = x.get("stakenumber") or ""
            m = re.match(r"台(\w+?)線(.*)", stake)
            out.append(_cam("tw", x.get("id"), f"Highway {m[1]} {m[2]}" if m else stake, x["gisy"], x["gisx"], [url], area=stake if m else None))
    return out


def new_zealand(xml: str) -> list:
    """NZTA's camera feed (trafficnz.info), skipping cameras marked offline or under maintenance."""
    out = []
    for block in xml.split("<camera>")[1:]:
        block = block.split("</camera>")[0]
        region = re.search(r"<region>.*?<name>(.*?)</name>.*?</region>", block, re.S)
        flat = re.sub(r"<(journey|journeyLeg|region|way)>.*?</\1>", "", block, flags=re.S)
        g = lambda t: html.unescape((re.search(rf"<{t}>(.*?)</{t}>", flat, re.S) or [None, ""])[1]).strip()
        cid, path = g("id"), g("imageUrl")
        if g("offline") == "true" or g("underMaintenance") == "true" or not re.fullmatch(r"/camera/\d+\.jpg", path):
            continue
        if _inside(g("latitude"), g("longitude"), (-47.5, -34.0, 166.0, 179.0)):
            out.append(_cam("nz", cid, g("name") or g("description"), g("latitude"), g("longitude"), ["https://trafficnz.info" + path],
                            view=None if g("direction") in ("", "NA") else g("direction"), area=region[1] if region else None))
    return out


def queensland(d: dict, kind: str) -> list:
    """QLDTraffic's camera files: traffic cameras on state roads, and flood cameras at crossings (a new picture about
    every 30 minutes; a stopped flood camera keeps its last picture online)."""
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        lon, lat = ((f.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        url = p.get("image_url") or ""
        if p.get("id") is not None and _ok(url) and _inside(lat, lon, (-29.3, -9.0, 137.9, 154.0)):
            area = p.get("locality") or p.get("district")
            if kind == "flood":
                area = "Flood camera" + (f", {area}" if area else "") + (f" (picture from {p['image_sourced_from']})" if p.get("image_sourced_from") else "")
            out.append(_cam("qld", f"{kind[0]}{p['id']}", p.get("description"), lat, lon, [url], view=p.get("direction"), area=area))
    return out


JP_BUREAUS = ("81", "82", "83", "84", "85", "86", "87", "88", "89", "90")
JP_PAGE = "https://www.road-info-prvs.mlit.go.jp/roadinfo/pc/pcImage_{}_1.html"


def japan_rows(page: str) -> list:
    """The camera list one MLIT regional bureau's picture page carries in its hidden `kokudoJson` field."""
    tag = re.search(r'<input[^>]*id="kokudoJson"[^>]*>', page)
    v = tag and (re.search(r"value='([^']*)'", tag[0]) or re.search(r'value="([^"]*)"', tag[0]))
    if not v:
        raise ValueError("the MLIT page carries no camera list")
    roads = json.loads(html.unescape(v[1]))
    return [r for lst in roads.values() if isinstance(lst, list) for e in lst if isinstance(e, dict) for r in e.values() if isinstance(r, dict)]


def japan_picture(row: dict, now: float | None = None) -> str | None:
    """A camera's newest working picture from the last 3 hours (Japan time in the list), or None."""
    now, cid = now or time.time(), row.get("doro_gazo_joho_kanri_id") or ""
    for shot in row.get("fileList") or []:
        m = re.fullmatch(r"(\d{14})/s_([0-9A-Z]{6,14})\.(jpe?g)", shot.get("file") or "")
        t = re.fullmatch(r"(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})", shot.get("get_datetime") or "")
        if not m or m[2] != cid or str(shot.get("kiki_jotai_cd")) != "1" or not t:
            continue
        when = calendar.timegm(time.strptime(f"{t[1]} {t[2]}:{t[3]}:{t[4]}", "%Y-%m-%d %H:%M:%S")) - 9 * 3600   # Japan time
        if now - when < 3 * 3600:
            return f"https://www.road-info-prvs.mlit.go.jp/roadinfo/img/doro_gazo/pc/{m[1]}/{cid}.{m[3]}"
    return None


def japan(page: str, now: float | None = None) -> list:
    """One bureau's cameras that sent a picture in the last 3 hours. Every picture has a new file name, so `img`
    only marks it and the proxy looks the newest one up (`?jp=<camera id>`)."""
    import unicodedata
    tidy = lambda s: re.sub(r"\s+", " ", unicodedata.normalize("NFKC", s or "")).strip()
    out = []
    for r in japan_rows(page):
        cid, pt = r.get("doro_gazo_joho_kanri_id") or "", r.get("gis_point") or [None, None]
        if re.fullmatch(r"(8[1-9]|90)[0-9A-Z]{4,12}", cid) and _inside(pt[1], pt[0], (20.0, 46.0, 122.0, 154.0)) and japan_picture(r, now):
            out.append(_cam("jp", cid, f"{tidy(r.get('teikyo_rosen_mei'))} {tidy(r.get('kansoku_chiten_mei')) or tidy(r.get('image_name'))}", pt[1], pt[0], ["jp"],
                            area=r.get("shozaichi_en") or tidy(r.get("cities_name")) or tidy(r.get("area_name"))))
    return out


# operators whose picture is looked up when a card asks (not a fixed file): query parameter -> what it takes
LOOKUP = ("tx", "jp", "ee")
_LOOKED: dict = {}     # (kind, key) -> (time, page text): one bureau page / one Estonian list shared by every card


async def _page(c, key, ttl, url):
    hit = _LOOKED.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    r = await c.get(url)
    r.raise_for_status()
    _LOOKED[key] = (time.time(), r.text)
    return r.text


async def picture(c, kind: str, key: str):
    """The current picture of a camera whose address changes or that comes inside JSON: (address to fetch, None) or
    (None, picture bytes). Raises ValueError when there is none."""
    if kind == "tx":
        district, _, cid = key.partition(":")
        if district not in TX_DISTRICTS or not cid or len(cid) > 120:
            raise ValueError("not a TxDOT camera")
        r = await c.get(TX_SNAPSHOT, params={"districtCode": district, "icdId": cid})
        r.raise_for_status()
        snip = (r.json() or {}).get("snippet")
        if not snip:
            raise ValueError("TxDOT sent no picture")
        return None, base64.b64decode(snip)
    if kind == "jp":
        if not re.fullmatch(r"(8[1-9]|90)[0-9A-Z]{4,12}", key):
            raise ValueError("not an MLIT camera")
        row = next((r for r in japan_rows(await _page(c, ("jp", key[:2]), 300, JP_PAGE.format(key[:2]))) if r.get("doro_gazo_joho_kanri_id") == key), None)
        u = row and japan_picture(row)
    elif kind == "ee":
        if not re.fullmatch(r"\d{1,5}", key):
            raise ValueError("not an Estonian camera")
        u = estonia_picture(json.loads(await _page(c, ("ee", ""), 60, EE_LIST)), key)
    else:
        raise ValueError("unknown camera kind")
    if not u:
        raise ValueError("no current picture")
    return u, None


def ibi(d, src: str) -> list:
    """One 511 site's developer answer (GET Cameras v2): Id, Location, Roadway, Latitude, Longitude, Views[{Url, Status,
    Description}]. Views the site marks disabled are left out."""
    host = IBI[src][0]
    out = []
    for x in d if isinstance(d, list) else []:
        try:
            lat, lon = float(x.get("Latitude")), float(x.get("Longitude"))
        except (TypeError, ValueError):
            continue
        views = [v for v in x.get("Views") or [] if str(v.get("Status", "Enabled")).lower() != "disabled"]
        img = [u if u.startswith("https://") else "https://" + host + u for u in (str(v.get("Url") or "").replace("http://", "https://") for v in views)]
        img = [u for u in img if _ok(u)]
        if not img or not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
            continue
        out.append(_cam(src, x.get("Id"), x.get("Location") or x.get("Name"), lat, lon, img=img[:4],
                        view=(views[0].get("Description") or None) if views else None, area=x.get("Roadway")))
    return out


TRAFIKVERKET = "https://api.trafikinfo.trafikverket.se/v2/data.json"


def trafikverket_query(key: str) -> str:
    from xml.sax.saxutils import quoteattr
    return (f'<REQUEST><LOGIN authenticationkey={quoteattr(key)}/><QUERY objecttype="Camera" schemaversion="1">'
            '<FILTER><EQ name="Active" value="true"/></FILTER></QUERY></REQUEST>')


def sweden(d) -> list:
    """Trafikverket's open API (free key): Camera objects with Geometry.WGS84 'POINT (lon lat)' and PhotoUrl."""
    res = ((d or {}).get("RESPONSE") or {}).get("RESULT") or [{}]
    if res[0].get("ERROR"):
        raise RuntimeError(res[0]["ERROR"].get("MESSAGE") or "Trafikverket refused the request")
    out = []
    for x in res[0].get("Camera") or []:
        m = re.match(r"POINT \(([-\d.]+) ([-\d.]+)\)", str((x.get("Geometry") or {}).get("WGS84") or ""))
        u = str(x.get("PhotoUrl") or "").replace("http://", "https://")
        if not m or not _ok(u):
            continue
        out.append(_cam("se", x.get("Id"), x.get("Name"), float(m[2]), float(m[1]), img=[u],
                        view=f"{x['Direction']}°" if x.get("Direction") not in (None, "") else None, area=x.get("Location")))
    return out
