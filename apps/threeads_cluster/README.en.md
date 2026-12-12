# Cluster Threeads (`threeads_cluster`) – technical notes

The X5 cluster redrawn on the `panel` target of **cluster-render** (1920x720, the whole cluster, over the BMW gauges,
under the warning lights): the map from **Maps on cluster** shown big (we host it, we don't decode it), the speed and
the car's values on the right. For users: [the repository README](../../README.md). History of the layouts (A, B,
B2–B8) and of the in-car tests: [docs/journal.md](../../docs/journal.md) and x5-termene.

## The layout (B8)

- **The map on the left** (1420 px), cropped to the right so the car lands left of the driver camera, cut by an edge
  slanted at 18° with the **M stripes**; black to its right.
- **The turn card** top left: the arrow, the distance and the street, the lanes and "then" under them; the arrival
  time, time and km remaining on the bottom row, left. A soft shade under the card while it shows.
- **On the right**, right-aligned: the outside temperature and the oil line, the speed ("km/h" under it; "Let's Go"
  with no speed), the rpm line, date and time (the car's clock), the car's warning (Check Control), and the bottom
  row (rpm in thousands, range in white / yellow / red, tank %, average consumption).
- **The BC button** on the stalk cycles cards in the middle: now playing (cover, title, time, the blurred cover
  behind), tyre pressures, consumption, nothing. The volume shows for 5 s next to the card.
- **The `free` zone** (x 1190–1450, y 660–720) stays clear (background hole + `cutout` slot 2): the BMW strip shows
  the driving mode and P there. Covering it makes the cluster draw a black square over the speed.
- Without a phone (CarPlay, or Android Auto guiding) the map window stays closed with "Connect your phone (CarPlay / Android Auto)"; when the car is not ready to
  drive (engine off) it closes at once.
- Units: metric, UK or US (`units.js`, display only). Design: Figma (file in x5-termene's docs).

## Files

| File | What it does |
|---|---|
| `layout.js` | the layout (`B8`), the turn card, the map crop (`src_*`), car measurements (cowl, camera, BMW strip), value parsing and formatting |
| `shaders.js` | small GLSL ES 1.00 shaders (background, chip, shade, bar, digits, turn arrow, lanes) and the JS twin of each, used by the preview |
| `theme.js` | sends the layers to cluster-render, `host` for the map, the `cutout`, updates the values |
| `turn.js` | what the turn card shows (arrow, distance, street without diacritics, arrival time, time and km remaining); the car's clock |
| `nav.js` | the next turn from the car's guidance, copied unchanged from bimmer-lab/apps `shared/nav.js` @bfecc14 (MIT, `LICENSE-nav.txt`) |
| `media.js`, `jpeg.js`, `radio_img.js` | now playing, the cover decoders, the station images (`data/radio/`) |
| `warn.js` | the car's Check Control messages |
| `units.js` | metric / UK / US conversion for display |
| `trip.js` | the last drive (distance, time) under the car picture when the engine stops |
| `doors.js` | an open door / tailgate on the warning row (doors signal; not a Check Control message on this car) |
| `car.js`, `car_img.js` | the car picture at engine start / stop (type code from the VIN; pictures from `data/car/`, `scripts/car.py`) |
| `hud.js`, `card.js`, `hud-nav.js`, `palettes.js` | the turn on the HUD (setting "HUD turn info"): the layer on cluster-render's `hud` target, the picture (from the HUD Navigation app; `hud-nav.js` from Redline, MIT) |
| `telemetry.js` | data sharing (only after the driver's Yes): collection and the outbox |
| `art.js`, `noto.js` | what is sent once: the digit atlas (r8), labels, fonts (Noto Sans + Noto Sans Thai, SIL OFL), the car outline |
| `fake_cr.js`, `preview.js` | a fake cluster-render client and the compositor that makes the PNGs |
| `main.js` | the kit app: background start with the car, the status screen, the car signals, the settings |
| `cluster_render_client.js` | the Node 8 client of cluster-render, copied unchanged (MPL-2.0, idrive-apps@067c04a) |

Layering on `panel`, bottom to top: what is under the panel (BMW gauges and strip); the map, put into the panel by Maps
on cluster when it receives `host` (it sits right under our background, the *anchor*); the background (`effect`: black,
transparent in the map window and the free zone; filled until the map has reached the panel, then open for 8 s after
it leaves); our layers (digits, texts, images, small effects).

Cost: at start ~170 KB (atlas, labels, fonts). While driving, a speed change is 2–3 `uniform` messages (under 400
bytes), at most 10 times a second. The map costs what it costs on its own slot (at most 1088x480 per frame).

## Turn and ETA

- **The arrow and distance** to the next manoeuvre, the street below ("Exit 2 - …" at a roundabout); arrival time, time
  and km remaining to the destination on the bottom row.
- **The row under the card**, only when needed: lanes (white to follow, grey the others, solid or dashed lines; at most
  8 around the ones to follow) and "then" (the next turn, with the distance when known). Rules from `nav.js`.
- Data, read only: `GuidanceEventList.queryContent` once a second while routing (a turn older than 3 s disappears; an
  unknown direction gives a dot, never a guessed arrow); `Guidance.finalDestinationInfo` for the time and distance left.
- Apple Maps and Google Maps via CarPlay send the turns. **Waze** via CarPlay sends neither manoeuvres nor ETA: no card.

## Commands

```sh
node apps/threeads_cluster/preview.js                  # PNGs of the cluster in preview/cluster_tema/
node apps/threeads_cluster/preview.js preview/sim --sim   # 120 frames of a made-up drive (for a GIF)
python3 kit/tools/build.py --preview-only threeads_cluster   # build without the SDK
node kit/tools/preview.js dist/threeads_cluster preview/threeads_cluster BTN_TOGGLE wait=2 render   # the app's screen
```

## Risks

| Risk | What the theme does | What remains |
|---|---|---|
| **KOMBI restart loop**: a layer too heavy makes the cluster restart | small shaders (no loops), no video, ~170 KB at start; new shaders are tried in the car before anything depends on them. cluster-render ≥ 0.9.0 has a loss guard | if the cluster goes dark: **Stop theme**, or uninstall from the Store (never `kill`) |
| **Upload budget** (shared with the map and the HUD) | ~0 bytes/s while driving apart from the map | — |
| **Covered warnings** | the panel is under the warning lights; the car's Check Control message is drawn by the theme itself | — |
| **The black square** over the speed | the free zone (mode, P) stays clear | a smaller zone brings it back (journal, 0.7.4) |
| **Conflict with Maps on cluster / other themes** | only `host`: when we stop, the map returns to its slot | don't run two themes at once |
