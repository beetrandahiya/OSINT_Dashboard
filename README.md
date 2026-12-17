# World Watch

A personal live view of the world from free public feeds. Real data only: every feed shows its
source, when it was fetched, and the source's own timestamp.

The app is the map at `/`; beside it are Connections (`/connections`, who owns what), Investigate
(`/lookup`, consented footprint cases) and Sources (`/feeds`, every feed, its last tries and which keys are set).
All four share one top bar and one look ("World Watch": the photo Earth with see-through panels; light and dark
follow the system). The earlier looks of the map page, God's eye and Apple Maps, can still be chosen in Settings.

## Run it

You need [uv](https://docs.astral.sh/uv/) (`brew install uv`). Nothing else, no API keys.

```bash
cd server
uv run python -m worldwatch serve
```

Then open http://127.0.0.1:8710/

The first start downloads the Python packages and takes a few seconds longer.
Stop it with Ctrl-C. Collected data is kept in `data/` and survives restarts.

### Free keys and settings (optional, each switches on one extra)

Each goes in its own one-line file in the `data` folder, which sits in the project's top folder
(next to `README.md`, not inside `server`). It is created on first start; git ignores it. Never put a
key in git: a key pushed to GitHub gets reported and revoked within minutes. Each can also be given as
the environment variable shown. Without them everything else works; the feed report shows the missing ones
as "not set up".

The easy way: open **Sources** (top bar), click "keys set", and press **Add** beside a key. Each row links to
where that key is registered; paste the key and Save. The server writes the file for you (readable only by its
own user) and starts what needs it at once. The page never shows a key again. It answers only on the computer
the server runs on (or over Tailscale when `WW_LOOKUP_REMOTE=1`). Keys put in a file by hand need a restart.

| File (or variable) | Register at | Switches on |
|---|---|---|
| `data/aisstream-key.txt` (`WW_AISSTREAM_KEY`) | aisstream.io (sign in with GitHub, "API Keys"), free | ships and warships worldwide, not only the northern Baltic |
| `data/opensanctions-key.txt` (`WW_OPENSANCTIONS_KEY`) | opensanctions.org/api, free for non-commercial use | sanctions and politically-exposed-person lists in people dossiers |
| `data/cloudflare-token.txt` (`WW_CLOUDFLARE_TOKEN`) | dash.cloudflare.com: My Profile > API Tokens > custom token with Account > Radar > Read, free | internet hijacks and route leaks, Cloudflare's outage notes, cable cuts |
| `data/windy-key.txt` (`WW_WINDY_KEY`) | api.windy.com/keys (Webcams API, free tier) | public webcams worldwide in the Cameras layer |
| `data/511-keys.json` | each site's own sign-up, then Developers: 511on.ca, 511.alberta.ca, fl511.com, 511ga.org, 511pa.com, az511.gov, 511.idaho.gov, www.nvroads.com, udottraffic.utah.gov, 511wi.gov, ctroads.org, 511la.org (all free) | their road cameras in the Cameras layer. One file for all: `{"511on.ca": "<key>", "fl511.com": "<key>"}`; sites without a key are skipped |
| `data/trafikverket-key.txt` | data.trafikverket.se (free account, then create a key) | Sweden's road cameras in the Cameras layer |
| `data/brave-key.txt` (`WW_BRAVE_KEY`) | api-dashboard.search.brave.com (free monthly credit, needs a payment card) | ship photos from VesselFinder when Wikimedia has none |
| `data/github-token.txt` (`WW_GITHUB_TOKEN`) | github.com: Settings > Developer settings > Fine-grained tokens, **no permissions at all** (public data only), free | Investigate: GitHub account and commit-email leads at 5,000 requests an hour instead of 60 |
| `data/contact.txt` (`WW_CONTACT`) | not a key: your email or web address | aircraft photos (planespotters.net asks every client for a contact) and polite requests to Wikimedia |

From the `server` folder (where you start the app):

```bash
echo "YOUR-KEY" > ../data/aisstream-key.txt
```

Other settings (environment variables, see `server/worldwatch/config.py`): `WW_HOST=0.0.0.0` to reach the
map from another device (for example over Tailscale), `WW_PORT`, `WW_DATA` (data folder), `WW_LAT` / `WW_LON`
(home point, Munich by default), `WW_NO_COLLECT=1` (a second server for trying out pages: it fetches nothing
and shows what the first one saved, so outside services are not asked twice).

## What it fetches

46 feeds, each with its own page row at `/feeds`. The intervals follow each source's published limits;
please don't shorten them.

| Feed | Source | How often |
|---|---|---|
| Aircraft where you are looking | adsb.fi | 10 s, only while zoomed in |
| Aircraft near Munich | adsb.fi | 20 s |
| Military aircraft | adsb.fi (adsb.lol as fallback) | 30 s |
| Aircraft worldwide, and flown paths on request | OpenSky Network | 20 min |
| Government, VIP and "doomsday" aircraft list | plane-alert-db (ODbL) | weekly |
| GPS interference, last hour (derived) | adsb.fi, worked out by World Watch | 10 min |
| GPS interference, one map per day | GPSJAM (their analysis) | 6 h |
| Satellites and ISS | CelesTrak | 2 h |
| Spy satellites | CelesTrak, amateur observers | 12 h |
| What satellites do | UCS Satellite Database | weekly |
| Rocket launches | Launch Library 2 | 15 min |
| News places, and news in other languages | GDELT | 2 min / 5 min |
| Protests and clashes | GDELT events (machine-coded) | 2 min |
| Cable faults in the news | SubTel Forum, GDELT | 3 h |
| Navy warnings at sea | NGA and UKHO | 30 min |
| Airspace warnings and closures | EASA, FAA | 60 min |
| Front line, Ukraine | DeepState | 2 h |
| Military bases and nuclear sites | Wikidata, OpenStreetMap, US DoD, Global Energy Monitor | weekly |
| US carriers | USNI News Fleet Tracker | 6 h |
| Sanctioned ships, aircraft and companies | OpenSanctions (bulk data, no key) | weekly |
| Offshore companies (Connections) | ICIJ Offshore Leaks database | weekly check |
| Postal codes (Connections' map) | GeoNames (CC BY 4.0) | monthly check |
| International Criminal Court cases | icc-cpi.int | daily |
| Travel advice per country | US State Department, German Foreign Office | 6 h |
| Earthquakes | USGS | 60 s |
| Disaster alerts / natural events | GDACS (UN and EU) / NASA EONET | 10 min / 30 min |
| Disaster maps and pictures | Copernicus EMS, Maxar Open Data | hourly / daily |
| Fire detections | NASA FIRMS (MODIS, last 24 hours) | 30 min |
| Rain radar | RainViewer | 5 min |
| Space weather and aurora | NOAA SWPC | 10 min |
| Undersea cables | TeleGeography (CC BY-NC-SA, private use only) | weekly |
| Internet outages | IODA (Georgia Tech) | 5 min |
| Internet hijacks, leaks, outage notes | Cloudflare Radar (key) | 15 min |
| Ships, northern Baltic / worldwide | Digitraffic, Finland / aisstream.io (key) | 60 s / live stream |
| Public cameras | Road and traffic operators' own open lists, no key: TfL, NYC DOT, Caltrans, WSDOT, Ohio, Michigan, TxDOT, Minnesota, Colorado, New York State, Nebraska, Kansas, Iowa, Indiana, Oregon, North and South Dakota, Montana, South Carolina, Virginia, Maryland, Delaware, Missouri, Alabama, DriveBC, Calgary, Toronto, Ottawa, DGT Spain, Madrid, Autostrade per l'Italia, Croatia, Lithuania, Estonia, Norway, Iceland, Ireland (TII), Geneva, Andorra, Luxembourg, Fintraffic, LTA Singapore, HK Transport Dept, Taiwan THB, NZTA, QLDTraffic, Japan MLIT; with a free key: 12 sites on the 511 platform (Ontario, Alberta, FL, GA, PA, AZ, ID, NV, UT, WI, CT, LA), Trafikverket (Sweden), Windy | daily list; Windy on request |
| Listening stations | KiwiSDR public list | hourly |
| Country tables for flags | ICAO (via tar1090), ITU (via Wikidata), CelesTrak | weekly |
| Munich weather and warnings | German Weather Service via Bright Sky | 10 min |
| Munich transport disruptions | MVG (unofficial feed) | 5 min |
| Markets / Bitcoin / exchange rates | Yahoo Finance (unofficial, delayed) / CoinGecko / ECB via Frankfurter | 5 min / 2 min / 60 min |

The browser also loads map pictures directly: OpenFreeMap (base map), NASA GIBS (daily and live satellite photos),
EUMETSAT (lightning, live photo), Esri World Imagery (sharp photo), terrain heights for 3D.

## People (public figures)

A **People** chip on the map shows current heads of state and government at their countries; click one,
or use "Find a person or country" in the sidebar, for a profile built from public records (Wikidata, Wikipedia,
GDELT news, and OpenSanctions if a key is set). It covers public roles and anyone with a Wikidata entry;
it shows who a person is and what the record holds, never where they are now.

The sanctions / politically-exposed-person section needs the OpenSanctions key (see above); without it that one
section is skipped and says so.

## Connections

`/connections` shows who owns a company and what else its owners own, as a structure you can walk upwards
(owner's owner's owner) and sideways. Sources: GLEIF (the official register of legal entity identifiers, with
parents and the reasons a company gives when it declares none), Wikidata, ICIJ Offshore Leaks (Panama, Paradise,
Pandora Papers and others) and OpenSanctions' list of sanctioned companies. Records are joined where they share
an identifier, or, where Wikidata lacks the LEI that GLEIF has, where the name is the same and both registers place
the company in the same group (the panel says so); a step that rests on a matching name alone is drawn dashed.
Aircraft and ship cards on the map have "Who owns it (Connections)".

**On the map** (switch in the top bar) places the structure's companies at their headquarters (Wikidata), else at
the postal code or town of their GLEIF address, with the ownership lines between them. The switch **Their aircraft
and ships now** adds their live aircraft and ships: solid line = registered owner (the free registers behind adsbdb
and hexdb.io, looked up one a second in the background and kept two weeks) or Wikidata owner of a ship; dashed =
flight number only (the callsign starts with the company's airline code) or Wikidata operator. Where Wikidata
contradicts itself the link is kept and flagged. Ordinary ships' owners are in no free source.

The first start downloads the Offshore Leaks database (73 MB) and imports it in the background into
`data/icij.db` (about 500 MB, a few minutes); it checks for a new edition weekly. It also downloads GeoNames'
postal codes (20 MB) into `data/postal.db` (about 100 MB, under a minute) for placing companies on the map. Only organisations can be searched;
people appear only where a public record links them to a company, by the name the record gives, and addresses are
not kept.

## Investigate

`/lookup` (Investigate in the page switcher) works in cases. Each case needs a consent record first (who agreed,
when, how, to what); without one nothing is scanned. Start from usernames, email addresses, a full name or a
picture file; strong links between accounts (two-way profile links, verified emails, key proofs, the identical
picture file) are followed by themselves, weaker ones wait for you to approve or reject them. It does no face
search, never reads where a person is (a picture's GPS data is only reported as present), and shows breach names,
never breach contents.

Besides its own checks Investigate runs the standard open-source tools unchanged, as separate programs
through `uvx`: Maigret, Sherlock, Holehe and theHarvester. They are downloaded on first use
(Maigret is about 190 MB) into uv's tool cache, not into World Watch.
It runs only when you press Scan, shows first what will be sent where, and keeps results in
`data/lookup.db` on this computer. Its API answers only on the computer World Watch runs on, and only to its
own page: other websites open in your browser cannot read it or start anything. To use it from another device
(for example over Tailscale) start with `WW_LOOKUP_REMOTE=1`; it then accepts IP addresses, one-word machine
names and `*.ts.net` names, plus any names listed in `WW_ALLOWED_HOSTS` (comma-separated).

Project history, decisions and open issues are in `CLAUDE.md`.
