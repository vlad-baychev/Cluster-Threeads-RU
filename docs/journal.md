# Journal

Newest first. No personal data (the repo is becoming public).


























## 2026-12-11 – 0.22.14: Android Auto connected = entryButtonVisibility.main

- 0.22.13 in the user's car: the Android Auto cover works (currentItemMetadata = {songName, artistName, albumName,
  albumArtPath: /var/cache/projectedmodes/aapd-cover-art-0|1.png, durationInSeconds, rating, playlistName}).
  isVideoStreaming is false with Android Auto connected (0.22.11 used it: the window closed a second after the start);
  entryButtonVisibility is {"main":true,"media":true,"communication":true,"navigation":...}: main true now counts as
  Android Auto connected. The player's package is androidautoprojectedmediaplayer (the other guess removed: it made a
  "not on this unit" report each start); the catalog line is no longer logged.

## 2026-12-11 – 0.22.13: the Android Auto cover, from its player interface

- Android Auto writes no cover to /var/cache/mediaramdisk. The unit's catalog (0.22.10) has AndroidAutoProjectedMediaPlayer
  .currentItemMetadata: watched now (package name guessed, two candidates in app.json, the build keeps the real one;
  instance from the catalog's instanceIDs). Its shape is logged ("Android Auto media: {...}", keys, types, sizes, no
  texts) and a JPEG / PNG in it, or a path to one, becomes the cover.

## 2026-12-11 – 0.22.12: the map with a phone, engine off too

- The user: the map the whole time the phone is connected, engine off and a door open too. "Map window" gets "With a
  phone, engine off too": with a phone connected the car-ready rule (0.8.36, engine off + door) does not close it.

## 2026-12-11 – 0.22.11: the map window always, as a setting

- 0.22.10 in the user's car: Android Auto connected without a route still "Connect your phone" (no entryButtonSetup
  of Android Auto's, or 0). The user: "Harta mereu". New setting "Map window": With a phone (default, as before) or
  Always (when the car is ready: engine off with a door open still closes it).
- 0.22.10's catalog line from the user's unit: AndroidAutoProjectedManager has entryButtonVisibility, featureConfiguration,
  isVideoStreaming, projectedGuidanceActive, projectedGuidanceMetadataAvailable, projectedSpeechActive, showAttentionScreen;
  AndroidAutoProjectedMediaPlayer has currentItemMetadata, deviceInfo, playbackStatus. No entryButtonSetup. Now
  isVideoStreaming counts as Android Auto connected (with "With a phone" too); entryButtonVisibility is only logged.

## 2026-12-11 – 0.22.10: Android Auto without a route

- The user: Google Maps over Android Auto now on the cluster (after reconnecting the phone), but without a route the
  window stays closed: only "guiding" signals are known for Android Auto. Now AndroidAutoProjectedManager.
  entryButtonSetup is asked for too (CarPlay's connection field; the build drops it if this unit's interface lacks it),
  and once per version the interface's field names from /etc/oap/someip/someip-interfaces.json go to the log as a
  warning ("Android Auto fields: ..."), so the telemetry shows the right field if it is another one.
- The volume pill is as wide as "Volume 88" in the theme's language: with the bigger font (0.21.0) "Volume 12" was
  cut under the music card (the Thai user's photo). It grows to the left; preview volume-en/ro/th.

## 2026-12-11 – 0.22.9: the turn card / ETA as a setting

- The Thai user (0.22.7, Google Maps over Android Auto on the cluster: works; tank 40 l (54EB), 65 %): Google Maps draws
  its own turn card, so two showed. New setting "Turn card / ETA": On (default), Off with Android Auto (while
  projectedGuidanceActive or guidingProvider says Android Auto), Off. The HUD's turn stays.

## 2026-12-11 – 0.22.8: Google Maps over Android Auto

- The user, own car, Android phone: Waze over Android Auto showed its map in the theme (0.22.4's rule worked), Google
  Maps over Android Auto did not: "Connect your phone to CarPlay" over the closed window, so AndroidAutoProjectedManager.
  projectedGuidanceActive was not true with Google Maps. Now Guidance.guidingProvider naming Android Auto counts too, and
  the log has every value of both ("Android Auto guiding: ...", "guiding provider: ..."), to see which one Google Maps
  sets. The text: "Connect your phone (CarPlay / Android Auto)".

## 2026-12-11 – 0.22.7: the fuel tank by the car model

- The user: automatic, with the setting over it. "Fuel tank size" on Automatic (the new default): the BMW type code
  (VIN characters 4-7, read once with read-only diagnostics 45 s after the start, as for the car picture up to 0.22.0;
  only the code kept, dataDir/car.json) -> layout.js TANKS (JU81 80 l, 54EB 40 l: the only two known for sure), else
  80 l. The status screen: "tank 40 l (54EB)" on the Version row; the log: "type code 54EB: tank 40 l".

## 2026-12-11 – 0.22.6: the fuel tank size as a setting

- GitHub issue #1 (a G20 330e): "around 80% full (292 km left), the percentage shows 33%". The car sends litres
  (fluidLevelFuelTank 26, the same values in its shared data, install e8f5); the theme divided by the X5 G05's 80 l.
  New setting "Fuel tank size" (80 l default; 40 l for a 330e G20 -> 65 %). No signal with the tank's size is known.

## 2026-12-11 – 0.22.5: the tyre pressure unit on its own

- A user's request: psi with km/h and °C. New setting "Tyre pressure unit": as the units (default), bar, psi or kPa
  (units.js of(id, press); kPa whole, as psi). Changing it rebuilds the theme, as the units do. kPa's three digits fit
  the BC card (preview b8-bc-pressure-kpa).

## 2026-12-11 – 0.22.4: the map window with Android Auto

- GitHub issue #1 (a G20 330e, Android Auto, Maps on cluster "Status: Patched", the map fine on the stock cluster and
  with other themes): no map with our theme. Its QR logs: "CarPlay phone: not connected (entryButtonSetup 0)" all
  along. Since 0.8.17 the window stays closed without a phone, and "phone" was CarPlay's entryButtonSetup only: with
  Android Auto the window never opened. Now the phone also counts as there while Android Auto guides
  (AndroidAutoProjectedManager.projectedGuidanceActive). Without a route, Android Auto's map still stays behind the
  closed window: no connection field of Android Auto's is known yet (to look for with av_semnale).
- The log: "Android Auto guiding: yes / no", "map window: open / closed", "map: our host is live".
- The cover with Android Auto: the wider search found no picture in /var/cache/mediaramdisk (only two .so files),
  so Android Auto does not write its cover where the theme looks. Not solved.

## 2026-12-11 – 0.22.3: the motorway entry sign

- MOTORWAY_START_OF (8 readings in the shared data) -> data/signs/motorway.png: drawn by scripts/draw-motorway.py after the
  user's green picture (its inside had transparent blotches), in the frame of the other signs. Last in priority.

## 2026-12-11 – 0.22.2: the user's second set of traffic signs

- The user's 10 pictures (110 px, all 5 earlier ones redrawn): data/signs/ -> sign_img.js (9 signs, 133 KiB, 100 px on
  the cluster). New: road works (DS_ROAD_WORKS, 64 readings in the shared data), speed bump (DS_ONE_BUMP 42,
  DS_TWO_BUMP 7), end of all restrictions (GENERAL_WITHDRAWAL 13), no stopping (NO_STANDING_ANYTIME 68). Priority after
  the first five, in that order. The pedestrian crossing is the warning triangle: the camera reports only
  DS_PEDESTRIAN_CROSSING; the blue square (data/signs/crossing.png) is kept, not used.
- Still to come: the motorway entry (MOTORWAY_START_OF, 8 readings), no picture yet.

## 2026-12-11 – 0.22.1: the car picture off

- The shared data (D1 incidents): "cluster-render refused layer (66): the service's pixel memory is full" on the
  user's car 9 times (0.20.1-0.20.6), each right after "car picture: JU81 engine off"; then dozens of "refused set (66):
  no such layer". Also once on a 7 Series (7S61) while another client's map was hosted. The car picture is 1100 x 522
  RGBA = 2.2 MB, the rest of the theme's pictures and fonts about 0.3 MB.
- The user: "scoate masina - o sa ma gandesc la altceva". main.js CAR_PICTURE = false: no picture, the type code is
  not read, the "Car picture" setting is gone. car.js, car_img.js, scripts/car.py and the theme's code stay.
- The last drive stays (the user: "asta sa ramana"): engine off, written alone, grey, centered in the closed map
  window (theme _tripAlone). An open door goes to the warning row, as before 0.20.1.

## 2026-12-11 – 0.22.0: traffic signs on the cluster; tyre pressure in psi

- Traffic signs on the cluster (signs.js, the user's 5 pictures in data/signs/ -> scripts/signs.py -> sign_img.js):
  stop, give way, roundabout (also DS_GIVE_WAY_ROUNDABOUT), no overtaking, pedestrian crossing, left of the speed
  (1468,317, 100 px, Figma "6 · Semne de circulatie"). Each one blinks 3 s (0.5 s on / off), stays on 5 s and goes away:
  not permanent, the camera does not report the end of a no-overtaking zone. One at a time; a more important one
  (stop > give way > roundabout > no overtaking > crossing) replaces it, a less important one waits; the same type
  again within 30 s is not shown. The camera is read now even without data sharing (setting "Traffic signs", on by
  default). The log: "sign shown: <key> (speed n)". The type names checked against the shared data (STOP_SIGN 21,
  GIVE_WAY 82, ROUNDABOUT_SIGN 21, NO_PASSING_SIGN 28, DS_PEDESTRIAN_CROSSING 44 readings). Not tried in the car;
  the camera reports a sign about 1-3 s before the car reaches it.
- Tyre pressure: a G20 330e set to psi (GitHub issue #1, its QR log) sends x0.1 psi (380 / 400, target 350 / 400), so
  0.20.x rejected it. 100-999 is now read as x0.1 psi and converted (x0.1 bar never reaches 100).

## 2026-12-11 – 0.21.0: Noto Sans for the cluster, Thai (with 0.20.8)

- The user: "one universal font, Noto Sans" (Thai asked by the user in Thailand). Barlow (barlow.js, bake-barlow.py) is
  replaced by Noto Sans Medium + Noto Sans Thai Medium (OFL, google/fonts), baked by `scripts/bake-fonts.py` into
  `noto.js`: Latin-1, Latin Extended-A, the Romanian commas, Thai. Width axis 80 (narrower than SemiCondensed): about as
  wide as Barlow, so the texts keep their places (at 100 the longest bottom row and a warning did not fit). The speed
  digit cells: CELL_ASPECT 0.66 -> 0.58.
- Thai without a shaping engine: marks have advance 0 and are drawn where the font puts them. Noto's tone marks sit low
  (its tables raise them over an upper vowel): U+0E48-0E4C baked raised, low ones as extra glyphs U+F70A-F70E; after
  ป ฝ ฟ ฬ the upper vowels and tones move left (U+F720-F734). `turn.thai()` picks them, `turn.clean()` keeps what the
  font has (in place of `ascii()` on the cluster: street, music, warnings, door text). The status screen keeps the
  kit's fonts and `ascii()`.
- Setting "Language": *Thai (cluster only)*: the cluster texts and days in Thai (my translations, to be checked by a
  native speaker); the status screen stays in English. Previews th-bc-pressure, th-warning-media, ro-diacritics.
  Not tried in the car (the Thai glyphs make the small font's atlas 512 x ~350 instead of 512 x ~100).
- Covers: the same user sees no cover with Android Auto (the card has the title, the placeholder instead of the cover).
  The search in /var/cache/mediaramdisk for new jpg/png files, so far for radio only, now also runs for any source
  when covers/ has nothing for the track; the new files are logged ("media: new file ..."). The status screen shows
  "cover: ..." on the cluster-render row (right): the file shown and its size, "none (covers/: newest file, age)", a file that is
  not jpg/png, or a decoding error.

## 2026-12-11 – 0.20.8: the raw tyre pressure on the status screen when it can't be read

- A user in Thailand (hybrid, the car shows psi): BC pressure "-- -- -- --": the TPMS signal arrives, but all four
  values are refused (we accept 0-255, x0.1 bar). Likely another scale (kPa?). The status screen now shows, on the BC
  row, "tyres raw FL/FR/RL/RR target ..." (or the keys if FLH... are missing) while none can be read; a
  photo tells the scale. Same report: Android Auto gives no map (Map "live", never "in panel": Maps on cluster gets
  nothing from AA, not ours); data sharing "ECONNREFUSED" on the DNS query (no internet on that unit); Thai asked.

## 2026-12-11 – 0.20.7: BC: the card first, then its contents

- In the car the pressure texts appeared before the card background (the texts likely ignore the opacity, the card
  image fades in). When the card appears, its contents now wait for it (BC_IN_MS). Not tried in the car.

## 2026-12-11 – 0.20.6: the stalk signal listen-only (another car could not install)

A user reported that 0.20.5 "will not install: its manifest asks for a steering column signal that this head unit does
not have". The only such signal is `de.bmw.body.Light . IndicatorSteeringColumn`, asked as `rs`. On the developer's car
the build already took the read out (`not on this unit: ... IndicatorSteeringColumn (r)`: no getter), and the BC button
works on the notifier alone. The Store's check (mgu-deploy `checkSomeip`) and the kit's build (`fit_to_unit`) don't
judge a field the same way (the deploy follows `extends` and wants a getter that is set, the build only looks for the
key), so on some units the build can leave in what the Store then refuses. Now `"s"` only: nothing is lost. If that
unit lacks the field altogether, the next report will say so (ask for the Store's full message).

## 2026-12-10 – 0.20.5: BC: the new contents visible only when their turn comes

- In the car (0.20.4) the BC contents still showed over each other. The order in the code was right (old out 120 ms,
  then new in 150 ms), but the new layers were set visible at once with opacity 0: the cluster likely does not apply
  the opacity to every layer (texts, wheel dots), so they appeared at once. Now they become visible only after the
  delay. Not tried in the car.

## 2026-12-10 – 0.20.4: BC: out, then in, faster; the map stays after the engine off until a door opens

Seen in the car (0.20.3): the map is back. The BC step change overlapped (the new contents came before the old had
gone) and was slow. Now the old contents fade out in 120 ms and only then the new fade in, 150 ms; the card itself
fades in 150 ms when it appears and still goes at once.
- Engine off: the map stays (the window open) until one of the four doors opens; then the window closes and the car
  picture comes with the last drive (and the open door under it). The user: the map went at the engine off, before
  getting out. Without the doors signal (never came): as before, at the engine off. The trip still counts from the
  real engine state. An engine restart without a door opened: no entry picture (the car never "parked").
- **Untested in the car.**

## 2026-12-10 – 0.20.3: the black under the map window taken out again (= 0.20.1)

Seen in the car (0.20.2): once the map showed with a navigation, but after an engine restart the map did not show at
all, also with a route (the card, the arrival row: yes; the window black), while Maps on cluster said "showing map,
31 frames/s" and the status "in panel". The `ambient` black over the window rectangle can end up over the hosted map
(which side of it the map lands on depends on when the map is hosted). Never cover the map rectangle with a layer
under the background. The code is 0.20.1's again.

Still open: without a route (CarPlay connected, no navigation started yet) the window opens but the map is empty, so
BMW's gauges show through it. It began with today's updates (0.16.0 -> 0.19.x); to find out: HUD turn info off, then
Car picture off, one engine start each.

## 2026-12-10 – 0.20.2: black under the map window

Seen in the car (0.20.1, engine started, CarPlay without a route): the map window opened, but BMW's own gauges
(speedometer, belt, frost warning) and its small map showed through it. After starting and stopping a navigation the
phone's map came and stayed, also with no route: the phone sends its cluster map only once a navigation has started.

- A 4x4 black image on cluster-render's `ambient` class over the window rectangle (under the hosted map: seen with
  0.19.1), so an empty window is black until the phone's map comes. The window logic is unchanged.
- **Untested in the car:** whether `ambient` covers BMW's gauges (it sits over BMW's picture, under the map).

## 2026-12-10 – 0.20.1: an open door as text only, centered under the car

- The door pictures are out: the user tried 64 top-view pictures in Figma (141:3-141:266) and did not like them;
  "text only for now". `car.py` / `car.js` / `theme.js` without the picture variants again.
- Engine off + a door / bonnet / tailgate open: "Usa sofer deschisa" centered under the car, yellow, bigger, in place
  of the last drive; the warning row leaves it out meanwhile (a Check Control message still shows there). Driving:
  the row, as in 0.19.4.
- **Untested in the car.**

## 2026-12-10 – 0.20.0: shadows, BC cross-fade, the last drive, door pictures (Figma 137:4-137:840)

- Cards (BC, media): a soft shadow (black 70 %, ~30 px, 10 px down) and a 1.5 px dark grey outline, drawn once into
  the card image (36 px larger on each side). No shader.
- BC steps cross-fade (~250 ms) on the same background; the card fades in when it appears. `_fade`: `set({opacity})`
  at 30 Hz, like the car picture.
- Engine off: under the car, "Ultimul drum   18 km   26 min   7.4 l/100 km" (`trip.js`: speed integrated from ready
  to not ready, gaps capped at 2 s, under 0.2 km nothing; the consumption is the BC average). The user picked this
  over range / tank / temperature (already on the bottom row).
- Door pictures: tried, removed in 0.20.1 (text only).
  generates them); `scripts/car.py` crops them all with one box; the car layer gets the open-door picture's pixels
  while it is open (`Car.doorKey`: exact, else the nearest, else closed). None yet: the code waits for them.
- Not done: the speed in amber over the limit: the limit BMW displays is not confirmed yet (av_semnale 0.8.0 untried
  on a drive).
- **Untested in the car.**

## 2026-12-10 – 0.19.4: an open door on the warning row

- `doors.js`: `de.bmw.body.DoorsWindowsRoofMirrors CentralLockingSystemAndPanelStatus` (as av_ambient, works in the car),
  the four door switches; the tailgate / bonnet by field name (not known yet: the log has `doors: first raw ...`, 700
  chars, to check). Written on the Check Control row, white, yellow triangle ("Usa sofer deschisa", "2 usi deschise");
  a red Check Control message wins. Optional signal in app.json. New test `test/doors.test.js` (2).
- **Untested in the car.**

## 2026-12-10 – 0.19.3: the HUD was marked absent on the X5 that has one

Seen in the car (0.19.1): status "HUD: masina nu are HUD", though av_hudnav drew on this HUD (0.2.0, 09.12.2026).
Seen too: Check Control "no answer" (no basicList), the door open not shown; after lock + unlock the theme was not
back until Start theme (log needed: did the unit sleep or the cluster leave the theme?).

- `hud.js`: cluster-render's target list no longer marks the HUD absent (only logged); 3 refusals pause it for 5 min,
  then it is tried again (the HUD may be off while parked). Status: "HUD not found (retry in 5 min)".
- **Untested in the car.**

## 2026-12-10 – 0.19.2: the car picture, after the first try in the car

Seen in the car (0.19.1, engine off with a route): the car showed, but on a grey-blue map, not on black (the `ambient`
backdrop stayed under the hosted map, the car above it), and the turn card + ETA row were drawn over it.

- The car is now an `overlay` image over the background and the map window stays closed while it shows (black panel
  behind it); no backdrop layer. The entry is short (120 px from the right, fading in) and stays left of the M edge.
- Transparency: `scripts/car.py` also writes the alpha as a grey JPEG (`alpha`, 17 KB), put into the RGBA at runtime:
  the closed panel is dark blue, not pure black, and the JPEG's black rectangle showed.
- The guidance (card, lanes, ETA row, shade) is hidden while the car shows and comes back when it goes.
- Fix: an engine start at time 0 of the picture did not fade it (`out` 0 read as "no fade"); now `null`.
- **Untested in the car.**

## 2026-12-10 – 0.19.1: the new X5 picture

- `data/car/JU81.png`: the user's new picture (clean, transparent, no ground shadow), `ground` 1.0 (nothing faded). **Untested in the car.**

## 2026-12-10 – 0.19.0: the car picture at engine start / stop (Figma 126:3)

- `car.js` + `car_img.js` (from `data/car/JU81.png` by `scripts/car.py`: on black, blotchy ground shadow faded out,
  baseline JPEG 1100 px, ~60 KB). Shown at 75 %, centred between the window's left edge and the M edge, no name.
- On cluster-render's `ambient` class, under the background: the map window (opened while it shows) cuts it at the M
  edge, so it comes from under the stripes; a 4x4 black image scaled over the window hides BMW's gauges and an idle map.
  Moved / faded with `set` at 30 Hz (no shader, no `animate`). Engine off: entry, stays; engine start: entry once,
  holds 2.5 s, fades 0.4 s, layers dropped.
- Type code: VIN 22 F1 90 via read-only diagnostics 45 s after the start, once; only the code goes to `dataDir/car.json`.
  Setting "Car picture" (auto / off). Status screen: "car JU81" next to the version. New test `test/car.test.js` (5).
- **Untested in the car:** whether `ambient` layers draw under the background, whether the hosted map stays under the
  backdrop (anchor), opacity on image layers, how long the cluster stays lit after the engine stops.

## 2026-12-10 – 0.18.0: the turn on the HUD (setting "HUD turn info", off by default)

- From the HUD Navigation app (x5-termene `av_hudnav`, which works in the car): `card.js`, `hud-nav.js` (Redline, MIT),
  `palettes.js` copied; `hud.js` = its `hudout.js` with its own cluster-render client (`threeads_hud`), size capped at
  150 % (the user's choice; over 150 % was never tried). It uses the theme's `nav.js` tracker (wanted while the theme
  or the HUD is on) and `finalDestinationInfo` for the arrival time. Runs every 250 ms in `main.js`, theme on or off;
  on a BMW route without readable turns it gives way to BMW's card. Panic: hidden. Status screen: row "HUD".
- Settings: HUD turn info (off / while a route runs / only turns under 1 km), arrival time, size 100-150 %, X, Y, colours.
- A car without a HUD: when cluster-render's hello lists targets without `hud`, or the layer is refused 3 times in a
  row, it stops trying (status "not on this car", one log line) until the setting is switched off and on.
- New test `test/hud.test.js` (6). **Untested in the car.**

## 2026-12-10 – 0.17.0: Romanian (setting "Language"), the radio station images

- Setting **Language / Limba** (English default, Romanian): `i18n.js` (`tr`, `days`), used by `theme.js` (no-CarPlay
  text, BC card titles, "then", volume, the "Warning" fallback), `turn.js` (`setLang`: weekday, "Exit", "Stop",
  "Destination") and `main.js` (status screen, data sharing question, the button). A change rebuilds the theme, like
  Units. Romanian without diacritics (the fonts have none); app.json labels stay in English. New test (54).
- `data/radio/`: the 11 station images from x5-termene (logo + cover each), `radio_img.js` regenerated (1.3 MB).
- **Untested in the car.**

## 2026-12-10 – data sharing works in the car; server fix for the log lines

- Sender tool 0.1.2 sent at once (`sender: ok, sent 1, last 204`). On the server: the install, the VIN (from the DME,
  0x12), the control-unit list, 58 traffic signs in two 0.15.0 reports, and two 0.16.0 warnings:
  `not on this unit: de.bmw.body.Light: IndicatorSteeringColumn (r)` (the read only; the notifier stays, the BC button
  works) and `check control: no basicList after 60 s (names yes, new no)`.
- At that moment the car had **no active warnings** (fuel added): so `basicList` may simply not be sent while the list
  is empty. To check parked, with a door open.
- Bug: the log lines before each warning were stored as `[object Object]`: the app sends `{ t, l, m }`, the Worker made
  them strings with `String()`. Fixed in the Worker (`"<t> <l> <m>"`), test added, deployed. The two stored incidents
  lost their lines; the next start sends new ones.

## 2026-12-10 – first drive with 0.15.0; 0.16.0 + sender tool 0.1.2: diagnostics on the status screen

Seen in the car (0.15.0, from the Store, with the sender tool 0.1.1): the theme starts with the car; map, turn card
with lanes and "then", ETA row, speed, outside temperature, date and time, COMFORT / D in the free zone, the range in
red at 16 km, the media card with cover, progress and the blurred background, tyre pressures on the status screen.
Status screen: `Data sharing: on   id ...` shows.

Not working:
- **Check Control: no answer**: with two active messages (a red and a yellow one) no row on the theme; `basicList`
  never arrived. Not yet known whether the unit lacks it or it needs asking differently.
- **Nothing reached the server** (no request at all in the Worker's analytics), the Store online. The Store's "Download
  all logs" has only its own journals, not the tool's, so the cause can't be seen.

So 0.16.0 shows it on the status screen:
- Check Control: which of `basicList` / `ccList` / `newCCMessage` answered, the watch error, or "not on this unit"
  (the app reads `kit/missing-interfaces.json`, what the build left out for this unit's catalog; each one is also a
  warning in the log, so with Data sharing on it reaches the developer). After 60 s without a list: a warning.
- Data sharing: the reports waiting in the outbox and the tool's `sender.json` (state, sent, last answer).
- The first report is written 2 minutes after the start, and one is written per start even with nothing else in it
  (id, version, units), so the whole way can be checked. A failed VIN read is now a warning (it was only in the log).

Sender tool 0.1.2: writes `sender.json` into each install's telemetry folder after every round; skips app folders
that are links (root never follows a link the app's uid could plant); a failed uid pick is logged, not thrown.

## 2026-12-09 – 0.15.0: data deletion, issue templates, a lighter start

- The status screen shows **Data sharing: on / off** and the install id's first 8 characters (`Telemetry.savedId()`
  reads it without making one). README (Data → Deleting your data): turn sharing off, open a **Delete my data**
  issue with the id; deleted within 30 days. The commands are in `server/README.md`.
- Issue templates (`.github/ISSUE_TEMPLATE/`): Car report, Problem, Delete my data; each warns not to post the VIN,
  locations or keys.
- The BC card's image (324 x 318 RGBA, ~412 KB) is sent on the first press of the BC button, not at startup. The
  preview shots are byte for byte the same.

## 2026-12-09 – 0.14.1: lane row kept on the panel; README images

- With many lanes plus "then" the lane row is wider than the turn card and, centered on it, started left of the
  panel (off screen). `_strip` now starts it at the panel's left edge at the earliest.
- README images from the preview (`docs/images/`): navigation, tyre pressures, media card, a warning. The preview
  uses neutral street names, a real date, and draws BMW's mode / gear in the free zone like the car does.

## 2026-12-09 – 0.14.0: one layout in the code, two settings without effect removed

- The code of the earlier layouts (A, B, B2-B7) is gone: `layout.js` has one `B8` object (written out, no longer built on
  B6 / B5) and one `TURN_CARD`; `theme.js` lost the dial gauges, the BMW trip-computer window, the consumption / range /
  gear texts, the speed-limit and no-overtaking signs; `RING_FS` is out of `shaders.js`. `BG_FS` is unchanged (it is the
  shader tried in the car): its options for the old layouts are still sent, as zeros.
- Settings removed: **Map** (fill / whole map: B8's map is not full width, so it changed nothing since 0.6) and
  **Speed limit** (the sign is not drawn since 0.8.33). The camera is still read, only with Data sharing on (signs for
  telemetry, the limit events in the log).
- Check: the 16 B8 preview shots (7 before + 9 added for the states the old variants' shots covered) are byte for byte
  the same before and after. The simulation (`preview.js --sim`) now runs on B8.

## 2026-12-09 – the server is online; sender tool 0.1.1

- D1 `cluster-threeads` created, `schema.sql` applied, Worker `cluster-threeads-telemetry` deployed on the owner's
  account, workers.dev subdomain `threeads` (a neutral one: the URL is in this public repo). No `ADMIN_TOKEN`:
  `/v1/stats` refuses everyone; the data is read with `wrangler d1 execute`.
- `endpoint.txt` = `https://cluster-threeads-telemetry.threeads.workers.dev/v1/report`, tool 0.1.1.
## 2026-12-09 – data sharing: the sender tool 0.1.0 and the server

- **`native/threeads-telemetry-d`** (optional Store tool, in `mgu-repo.json` `components`, a repo-tree tool without a
  build step): root, the system's Node 8; every 5 min while `/run/mgu-uplink/lease.json` exists it POSTs the app's
  outbox files (`oap_*/data/telemetry/outbox`) to `endpoint.txt`, deleting each on 2xx or a final 4xx. The request runs
  in a child as the tool's own internet uid (uid.js: lowest free above MainApp's ranges; uplink `uids.d` entry), DNS from
  the lease, TLS with mgu-python's CA bundle. Written from scratch (MIT), the same approach as av-tvlive-d.
- **`server/`**: Cloudflare Worker + D1 (`schema.sql`): validates, caps, dedupes (install, at), 200 reports a day per
  install, `/v1/stats` behind `ADMIN_TOKEN`. No IP stored.
- `endpoint.txt` is **empty**: the tool idles until the Worker is deployed (needs the owner's Cloudflare account,
  server/README.md). Tests: sender 6, worker 5. **Untested on a car**: the uid / uplink entry, Node 8 TLS to workers.dev.
## 2026-12-09 – 0.13.0: data sharing, the app's side (consent, collection, outbox)

- **Consent**: setting **Data sharing** (Ask me / On / Off, default Ask me). While it is "Ask me" the app's screen shows
  the question (Figma 121:2, in English, Yes / No equal): what is sent, what never is, "Settings > Data sharing". The
  bar button reads "Yes, share"; the page has Yes / No touch targets. The theme (and autostart) does not wait for it.
- **Collected only with On** (`telemetry.js`): a random install id, version, units; the VIN (22 F1 90 to BDC 0x40, then
  DME 0x12, then KOMBI 0x60, the first that answers) and the control units (22 F1 50), once, 30 s after the start,
  via `kit/runtime/readonly-diag.js` (new `_optional` InternalTasu signal); camera signs (type, value, plates, side,
  x / y, speed; the same sign within 2 s once; the camera is subscribed for this even with "Speed limit" off); for each
  warning / error log line, the 200 lines before it, without lines starting with media / cover / radio /
  finalDestinationInfo / CarPlay phone.
- **Outbox**: `<dataDir>/telemetry/outbox/<ms>-<n>.json` every 10 min and at exit, max 50 files; Off deletes it all.
  **Nothing is sent yet**: the native sender (Releases component, via mgu-uplink) and the server come next.
- Tests: `test/telemetry.test.js` (5), a consent test in `test/warn.test.js` (11). **Untested in the car**: does the
  InternalTasu signal install / answer, the VIN from 0x40 on the X5.
## 2026-12-09 – 0.12.0: app id `threeads_cluster`, B8 only, units

- **App id** `threeads_cluster` (folder `apps/threeads_cluster`, log `threeads_cluster.log`, log id `OATC`): it no
  longer collides with the personal theme in x5-termene (`av_cluster`). Settings / data of a 0.11 install don't carry over.
- **B8 only**: the Variant, Screen (slot diagnostics) and B2/B3 window settings are gone; the status screen's last row
  shows the version. The old variants' code stays (B8 is built on B6 / B5) and their tests still run.
- **Units** (setting): metric (default), UK (mph, miles, °C, mpg UK, psi), US (mph, miles, °F, mpg US, psi), in
  `units.js`; conversion for display only (the speed, the "mph" label, range, the bottom row, the BC circle, the
  outside temperature, the distance to go on the card). The camera's limit is the sign's number: not converted; the
  over-limit color compares it with the displayed speed. In mpg the bottom row shows whole mpg with tighter spaces, so
  the longest row still ends right of x 1450 (tested). The range warning colors still go by km. New test (60) and
  preview `b8-units-us`. **Untested in the car.**
## 2026-12-09 – 0.11.0: the theme starts with the car

Until now the theme started only with "Start theme" (a safety choice since 0.1.0: a theme that broke the cluster
would have come back at every ignition). Now app.json has `"autostart": true`: the platform starts the app by itself
and the kit calls `background()`, which reads the car and starts the theme when the new setting **Start with the
car** is on (default). Opening the app attaches the status screen and the button to the same engine (`engine()` /
`attach()` in main.js). Safety: the kit's safe boot (two failed starts in a row = no background), cluster-render's
loss guard, the setting, Stop theme. cluster-render may come up after the app: the client reconnects by itself.
New test in `test/warn.test.js` (10). **Untested in the car**: does the theme appear at ignition; with the engine
off the map window stays closed (0.8.36).
## 2026-12-09 – 0.10.0: "Cluster Threeads", everything in English, the car's clock, install guide

- The app is called **Cluster Threeads** (the icon stays "CLUSTER. by threeads").
- Everything in the repository is in English: code comments, log lines (e.g. `first raw`, `theme started`), error
  messages, tests, preview shot names (`b8-warning-red`...), this journal (was `docs/jurnal.md`). The sign
  sides in the log are now `L` / `R` / `up` (were `S` / `D` / `sus`). `README.ro.md` is the only Romanian file.
- The date / time and the arrival time follow **the car's clock**: the kit reads the time the cluster shows
  (`KombiIF.statusShowTimeDate`, `kit/runtime/carclock.js`) and keeps the UTC offset from iDrive's time zone and
  summer time; `turn.js` uses it (`localOffsetMs`), Romanian time only until it is known (and in tests / preview).
  New test (59). Untested in the car.
- README / README.ro: a complete install guide (root SSH once, mgu Store, Maps on cluster + Map view, the source,
  Start theme and the status lines, settings, updates, troubleshooting, uninstall).
## 2026-12-09 – 0.9.3: the title "Cluster Threeads"

The app is now called "Cluster Threeads" (Store, app list, app screen). The icon stays
the one with "CLUSTER. by threeads".
## 2026-12-09 – 0.9.2: everything in English

The user's decision: the public theme is in English by default, all of it. The app is called "Cluster map", the button
"Start theme" / "Stop theme", settings and options in English, the status screen in English. On the cluster: "Exit 2 - …",
"Stop", "Destination", "then", "Volume 23", "PRESSURE", "CONSUMPTION / l/100 km average / instant / avg speed",
"Connect your phone to CarPlay", the date with the weekday in English ("Tuesday, 08.12.2026 13:30"), "Warning" when the car
hasn't yet given the message name. Check Control names come from the car, in the iDrive language. Logs and code comments
stay in Romanian for now. Telemetry (planned): VIN, traffic signs with their position **relative to the car** (no GPS:
the user doesn't want the GPS position), map / theme errors.
## 2026-12-09 – av_cluster 0.9.1: ready for public

- Pressure card: the car outline drawn by us (`art.carOutline`, 64x130, as in 0.8.1) instead of the picture from Figma
  ("Top-Down Black BMW X5", probably from the internet); `car_img.js` deleted.
- `LICENSE`: MIT. README (EN + RO): the warnings, and that this version sends nothing (a future version will ask for
  consent and say exactly what it sends, maybe the VIN too).

## 2026-12-09 – av_cluster 0.9.0: the car's warnings written on the theme

While the theme is running, the panel covers the Check Control message and the triangle (seen in the car, x5-termene 0.6.2): a blocker
for public. The first idea (theme hidden on a warning) was rejected by the user: the warning is written on the theme, discreetly
(Figma 119:2 / 119:81 / 119:167): a row between the date and the bottom row, right-aligned (x <= 1824, y ~584), a triangle
drawn by us (red / yellow, not the BMW icon) + the message name (no diacritics, cut with ...) + "+N".
White = new message (15 s or until it goes out) or active red; grey = old yellow still active; informational messages only while
they are new. `warn.js` reads `CheckControlMaster.basicList` and `KombiInterface_2.ccList` / `newCCMessage`, like the DTC scanner
from idrive7-apps 22f120e; always read (also with the theme stopped), both `_optional`. Screen: the "Check Control" row; log:
the first raw value of each signal, "warning: …" / "no warnings". New test `test/warn.test.js` (9), preview
`b8-avertizare-*`. **Not tested in the car.** To check:
1. do the signals start on the X5 (log: `check control: first raw`, `ccList: first raw`)?
2. an open door: does the row appear (white) and disappear when the door is closed?
3. the real shape of the data (activeState, cCColor, language of the names).

## 2026-12-09 – new repo, started from x5-termene (av_cluster 0.8.36)

Copied: `apps/av_cluster`, `kit/`, `deploy/`, `mgu-repo.json`, `scripts/` (check-node8, radio, bake-barlow),
`test/cluster_tema.test.js`. Without the git history (it had the email, the VIN and locations in the journal; it stays in x5-termene).
Without the radio station images (`radio_img.js` empty). 58 tests OK, the `--preview-only` build works.

### To do before going public

- [ ] Warnings on the theme (0.9.0): to be confirmed in the car.

- [x] The car image on the pressure card: outline drawn by us (0.9.1).
- [x] License of the theme code: MIT (0.9.1).
- [x] App id: `threeads_cluster` (0.12.0; was `av_cluster`, the same as x5-termene's theme), log id `OATC`.
- [x] Test variants (A, B…B7), the slot diagnostics and the B2/B3 window settings removed from the app (0.12.0); B8 is fixed.
  Their code stays in layout.js / theme.js (B8 builds on B6 / B5). The ResetLogic subscription stays: removing it in 0.3.0 brought the black square.
- [x] Units (0.12.0): setting Metric / UK / US (`units.js`); no signal for the car's unit setting is known yet.
- [x] On-screen texts in English, all of them (0.9.2): the app (now "Cluster Threeads"), settings, status, card, date, BC, volume.
- [x] Time: the car's clock (0.10.0, kit `carclock.js`); Romanian time only as the fallback.
- [x] Everything in English (0.10.0): code comments, logs, tests, docs; `README.ro.md` is the only Romanian file.

### Phase 1: data from other cars (telemetry, with consent)

- The theme (an OAP app) has no internet; a small native service sends via `mgu-uplink` (like `av-tvlive-d` from
  x5-tvlive: a separate uid for internet). The user's car needs mgu-uplink.
- The report: random id, model, engine, firmware, cluster-render, version; the control units
  (`readonly-diag.js` → `discover()`, `22 F1 50`: cameras, hybrid, HUD...); the signals that respond (like Signal Hunter);
  the log of map / theme problems (not the car's faults); the VIN (F190, with consent, requested by the user); **traffic
  signs** read by the camera (type, value, plate, position relative to the car; no GPS), as many as possible, to build something with them.
  The limit shown by BMW is looked for only on the user's car (av_semnale in x5-termene), not in telemetry.
  Blocked: serial numbers, images, destinations, media, contacts.
- Server: to be chosen (proposed Cloudflare Worker + D1, the user's account).
- Offline fallback: the kit's QR log (`kit/runtime/qrlog.js`, `kit/tools/qrlog_decode.py`).
- Hybrid / electric: the "Engine" setting (diesel / petrol / PHEV / electric); the battery signals are found from the reports.
