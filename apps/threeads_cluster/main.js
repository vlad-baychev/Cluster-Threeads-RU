'use strict';
/**
 * main.js - the "Cluster Threeads" app: the theme on cluster-render's `panel` target (theme.js), started and
 * stopped from the central display.
 *
 * The theme starts with the car (0.11.0, setting "Start with the car", on by default), or with "Start theme"; it stays
 * on while the app is alive (even with the screen closed), until "Stop theme". If something goes wrong (the cluster goes
 * dark and comes back), press Stop theme, turn the setting off, or uninstall the app from the Store - do NOT stop it
 * any other way (kill = MainApp deletes the app's data, and uninstalls it on the second crash).
 *
 * The central display shows the status, for the in-car test: the cluster-render service (connected? supports text
 * and cutout?), the map (did it arrive in the panel?), the loop guard, speed / rpm as read, guidance (no street
 * names) and the keys of finalDestinationInfo (to find the distance field on the X5).
 *
 * Data: speed / rpm from kit/car.js; average consumption and range from the on-board computer (KombiIF, like Live Data), gear and drive mode; the turn, lanes and "then" from nav.js (bimmer-lab shared/nav.js, MIT);
 * time remaining from Guidance.finalDestinationInfo. Read-only, nothing is written to the car.
 *
 * Node 8.
 */
const fs = require('fs');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { ClusterRender } = require('./cluster_render_client.js');
const { Theme } = require('./theme');
const nav = require('./nav');
const NavReport = require('./nav_report');
const NavReportUI = require('./nav_report_ui');
const LightMonitor = require('./light_monitor').LightMonitor;
const T = require('./turn');
const L = require('./layout');
const MapControls = require('./map_controls');
const { MapRecovery } = require('./map_recovery');
const M = require('./media');
const J = require('./jpeg');
const RF = require('./radio_find');
const { Warn } = require('./warn');
const Doors = require('./doors');
const Standstill = require('./standstill');
const Lateral = require('./lateral');
const Cockpit = require('./cockpit');
const { Trip } = require('./trip');
const { Telemetry } = require('./telemetry');
const I = require('./i18n');
const Sg = require('./signs');
const CameraLimit = require('./camera_limit').CameraLimit;
const { BmwLimit, STALE_MS } = require('./bmw_limit');
const Hud = require('./hud');
const CarPic = require('./car');

const W = 1600, H = 560;
const SOCKET = '/dev/shm/cluster-render/render.sock';
const GUIDANCE = 'de.bmw.infotainment.navigation.guiding.Guidance';
const KOMBI = 'de.bmw.infotainment.KombiIF';
const CCM = 'de.bmw.infotainment.checkcontrol.CheckControlMaster';
const KOMBI2 = 'de.bmw.infotainment.KombiInterface_2';
const DOORS_IF = 'de.bmw.body.DoorsWindowsRoofMirrors';
const RESETLOGIC = 'de.bmw.infotainment.resetlogic.ResetLogic';
const LIGHT = 'de.bmw.body.Light';
const TPMS = 'de.bmw.infotainment.vehicle.TPMS';
const CDS2 = 'de.bmw.infotainment.vehicle.CDS2';
const CAMERA_SIGNS = 'de.bmw.environmentalmodel.SignRecognitionFrontCamera';
// 0.8.18: now playing and the volume (found with Stalk signals 0.6-0.7.2, 09.12.2026)
const MEDIA = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';
const AUDIO_CMD = 'org.genivi.am.commandinterface.CommandControl';
/** operationColumnStalks: the BC button bit (found with Stalk signals, 08.12.2026) */
const BC_BIT = 64;
const BC_NAMES = ['music', 'pressure', 'consumption', 'nothing', 'BMW overview'];

/**
 * 0.11.0: the theme starts with the car. app.json "autostart": the platform starts the app by itself, without its
 * screens, and the kit calls background(bg) (bg = { log, settings, signals, spec, dataDir, onPanic }): the car values
 * are read and, with the "Start with the car" setting on (the default), the theme starts. Opening the app later
 * calls start(ctx) with ctx.background = that same engine: attach() adds the status screen and the button. Safety: the
 * kit's safe boot (two failed starts in a row = no background), cluster-render's loss guard, the setting, Stop theme.
 */
const autoOn = (settings) => settings.get('autostart') !== 'off';

function engine(ctx) {
        const raw = ctx.log, settings = ctx.settings;
        // 0.13.0: data sharing, only with the driver's OK (setting "Data sharing"; telemetry.js). Every log line also goes to
        // telemetry, which keeps the lines before a warning / error (never the ones about media or the destination)
        const consent = () => settings.get('telemetry') || 'ask';
        const tel = new Telemetry({ dataDir: ctx.dataDir, log: raw, version: ctx.spec && ctx.spec.version,
            units: () => settings.get('units') || 'metric', consent: consent });
        const log = {
            info: (m) => { raw.info(m); tel.line('info', m); },
            warn: (m) => { raw.warn(m); tel.line('warn', m); },
            error: (m) => { raw.error(m); tel.line('error', m); },
        };
        // 0.17.0: the language of the texts (setting "Language", i18n.js)
        const lang = () => I.of(settings.get('lang'));
        const style = () => MapControls.style(settings);
        const tr = (x) => I.tr(lang(), x);
        const readable = (x) => lang() === 'ru' ? T.clean(I.status('ru', x)) : T.ascii(x);
        const quantity = (x) => I.quantity(lang(), x);
        let ui = null, screen = null;    // the app's screen, once it is opened (attach)
        // the state shown on screen
        const st = { on: false, ready: false, texts: false, cuts: false, map: '', quarantine: '', card: 'no route',
            destKeys: '', speed: null, rpm: null, err: '', consAvg: null, consRaw: '', range: undefined, ext: null, oil: null,
            bc: 0, bcN: 0, inst: null, tank: null, tyres: null, target: null, avgSpeed: null };
        let cr = null, theme = null, timer = null, standstill = null, gear = null, power = null;
        function resetDrivetrain() {
            if (power) {
                power.update(false, null, null);
                theme.setPower(null, null);
            }
            if (!gear) return;
            gear.reset();
            theme.setGear(null);
        }

        // car values: always read (even with the theme off), so the screen shows that they arrive
        // temperatures (B6): oil (CDS, with speed and rpm) and outside (EnvironmentalInformation, sent only
        // on change), read-only; the first raw value goes to the log
        const firstRaw = {};
        const logFirst = (k, v) => { if (!firstRaw[k]) { firstRaw[k] = true; log.info(k + ': first raw ' + String((() => { try { return JSON.stringify(v); } catch (e) { return String(v); } })()).slice(0, 160)); } };
        const cockpit = new Cockpit.Cockpit(ctx.signals, nav.mono);
        const LimCheck = require('./lim_check');
        const roadAlerts = require('./road_alerts');
        const ahead = new roadAlerts.RoadAlerts(nav.mono);
        const roadMap = new (require('./road_map').RoadMap)(ctx.signals, nav.mono);
        const cameraDB = require('./speedcam');
        const speedCam = new cameraDB.SpeedCam(ctx.signals, nav.mono);
        const limTrace = new (require('./lim_trace'))(nav.mono);
        let mapRecovery = null, syncMapButton = null;
        // Never count an RPM packet as a fresh speed or infer standstill from P.
        let speedEpoch = 0, nextSpeedRead = 0;
        function resetSportSpeed() {
            if (!theme || !theme.msport) return;
            speedEpoch++;
            nextSpeedRead = 0;
            st.speedAt = -Infinity;
        }
        function syncSportSpeed(initial) {
            if (!theme || !theme.msport || !st.ready || st.quarantine || car.demoActive || settings.get('demo') === 'on') return;
            const now = nav.mono(), sample = car.speedSample;
            const age = sample && sample === st.speedSample ? now - st.speedAt : Infinity;
            const fresh = age >= 0 && age < 2000;
            // An ID7 theme switch replaces the renderer, not the Vehicle2 subscription.
            if (theme.id8 === 'f90' && initial && fresh) theme.setValues(sample.value, null, true, false);
            if (theme.id8 === 'f90' && !fresh && theme.shown.speed !== '--') theme.setValues(null, null, true, false);
            if ((fresh && age < 1000) || now < nextSpeedRead) return;
            nextSpeedRead = now + 1000;
            const current = theme, epoch = speedEpoch;
            car.refreshSpeed(() => {
                const elapsed = nav.mono() - now;
                return theme === current && epoch === speedEpoch && st.ready && !st.quarantine &&
                    elapsed >= 0 && elapsed <= 800 && settings.get('demo') !== 'on';
            });
        }
        const stoppedSport = () => {
            const age = nav.mono() - st.speedAt;
            return !!(theme && theme.msport && st.ready && !st.quarantine && !car.demoActive &&
                settings.get('demo') !== 'on' && car.speedSample && car.speedSample === st.speedSample &&
                car.speedSample.value === 0 && age >= 0 && age < 2000);
        };
        const limCheck = new LimCheck.Check(nav.mono, settings, () => stoppedSport() && metric());
        // A manually started local session can run without the cluster renderer.
        // Only the existing SLI proxy reads the display data.
        let lightPoll = null;
        const lights = new LightMonitor(ctx.signals, nav.mono, running => {
            if (running) display.observer++;
            if (lightPoll) { clearInterval(lightPoll); lightPoll = null; }
            if (running) lightPoll = setInterval(() => { if (!theme) refreshLimit(st.drive); }, 1000);
            refreshLimit(st.drive);
        });
        const panelOn = () => settings.get('driverInfo') === 'panel';
        const car = new Car(ctx, ['rpm', 'speed', 'condition'], {
            'de.bmw.infotainment.vehicle.CDS': { statusEngineTemperature: (v) => {
                logFirst('oil', v); st.oil = L.oilOf(v); st.oilAt = nav.mono(); cockpit.engine('oil', st.oil); if (theme) theme.setTemps(st.ext, st.oil);
            } },
            'de.bmw.infrastructure.EnvironmentalInformation': { ExteriorTemperature: (v) => {
                logFirst('outside', v); st.ext = L.outsideOf(v); if (theme) theme.setTemps(st.ext, st.oil);
            } },
        });
        const trip = new Trip();   // 0.20.0: the last drive, under the car picture when the engine stops
        car.onSample((d) => {
            st.speed = d.speed; st.rpm = d.rpm;
            const newSpeed = !d.demo && car.speedSample && st.speedSample !== car.speedSample;
            if (newSpeed) {
                st.speedSample = car.speedSample;
                st.speedAt = nav.mono();
            }
            const newRpm = !d.demo && car.rpmSample && st.rpmSample !== car.rpmSample;
            if (newRpm) {
                st.rpmSample = car.rpmSample;
                st.rpmAt = nav.mono();
                cockpit.engine('rpm', st.rpm);
            }
            trip.speed(d.speed, Date.now());
            if (theme) {
                if ((theme.classic || theme.msport) && !d.demo) {
                    const sample = car.rpmSample;
                    theme.setValues(d.speed, sample ? sample.value : null, !!sample && !newRpm, !!newRpm && !newSpeed);
                } else theme.setValues(d.speed, d.rpm, false, !!newRpm && !newSpeed);
            }
        }, () => { resetSportSpeed(); resetDrivetrain(); });

        // guidance: the turn (nav.js) and the destination; street names never reach the log
        // 0.8.17: phone connected to CarPlay (CarPlayManager.entryButtonSetup: 15 connected, 0 not).
        // 0.22.4: or Android Auto guiding (AndroidAutoProjectedManager.projectedGuidanceActive): with CarPlay alone the
        // window never opened for Android Auto (GitHub issue #1, a G20: "CarPlay phone: not connected" all along, while
        // Maps on cluster had the AA map). No connection field of Android Auto's is known yet.
        // 0.22.8: Google Maps over Android Auto left the window closed ("Connect your phone", the user 11.12.2026; Waze over
        // Android Auto opened it): also BMW's own Guidance.guidingProvider naming Android Auto counts; its changes are logged
        // 0.22.10: without a route the window stayed closed with Android Auto (the user 11.12.2026): Android Auto's own
        // entryButtonSetup, if its interface has one, counts as CarPlay's; the interface's fields on this unit are logged
        // once (the unit's catalog), to find its connection field if that is another one
        let carplayOn = null, aaGuiding = false, aaProvider = false, aaOn = null;
        // (0.22.14: aaFields no longer called: the user's catalog line is in the journal)
        // 0.22.9: the turn card / ETA: on, off, or off while Android Auto guides (it draws its own on the cluster map)
        // 0.22.11: setting "Map window": with a phone (default, as before) or always (the user: "Harta mereu"); the car not
        // ready to drive still closes it
        const phoneFor = (p) => MapControls.sharedWindow(style()) && settings.get('mapwin') === 'always' ? true : p;
        function phoneSync() { if (theme) theme.setPhone(phoneFor(st.phone)); }
        function cardSync() { const c = settings.get('card'); if (theme) theme.setCardOff(c === 'off' || (c === 'noaa' && st.aa)); }
        function guidanceStatus(v, card) {
            if (theme.cardOff) return 'Turn card disabled';
            if (v.mismatch) return 'two phones: no arrow';
            if (!directions.routing()) return 'no route';
            if (!st.ready || !st.texts) return 'Waiting for text layers';
            if (v.show) {
                const source = v.show.src === 'cluster' ? tr('BMW cluster') : tr('Maneuver');
                const road = lang() === 'ru' && card && v.show.kind !== 'destination'
                    ? (T.clean(v.show.road) ? ' · дорога есть' : ' · без названия') : '';
                return source + (card && card.dist ? '  ' + card.dist : '') + road;
            }
            if (st.viewBlocked) return 'Select Map view in BMW';
            if (directions.queryFailed()) return 'No guidance response';
            return 'No maneuver received';
        }
        /** 0.22.10: Android Auto's fields in this unit's interface catalog, logged once per version (a warning, so the
         *  log reaches the telemetry when data sharing is on). Names only. */
        function aaFields() {
            try {
                const fs = require('fs'), path = require('path');
                const mark = ctx.dataDir ? path.join(ctx.dataDir, 'aafields.txt') : '';
                const ver = String(ctx.spec && ctx.spec.version);
                try { if (mark && fs.readFileSync(mark, 'utf8') === ver) return; } catch (e) { /* first time */ }
                const db = JSON.parse(fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8'));
                const have = (db && db.interfaces) || {};
                const out = Object.keys(have).filter((k) => /androidauto|\.aap\./i.test(k)).map((k) => {
                    const f = have[k] && have[k].fields;
                    const names = f && typeof f === 'object' ? (Array.isArray(f) ? f.map((x) => x && x.name) : Object.keys(f)) : [];
                    return k.split('.').pop() + ': ' + names.join(',');
                });
                log.warn('Android Auto fields: ' + (out.join(' | ') || 'none in the catalog').slice(0, 900));
                if (mark) fs.writeFileSync(mark, ver);
            } catch (e) { log.info('Android Auto fields: ' + String(e && e.message || e).slice(0, 120)); }
        }
        const metric = () => (settings.get('units') || 'metric') === 'metric';
        // Old settings restored from history may bypass the kit's startup aliases.
        const roadMode = () => roadAlerts.mode(settings.get('msportCameras'));
        function localRoadAllowed() {
            return !!(theme && st.on && st.ready && st.drive !== false && !st.quarantine &&
                !car.demoActive && settings.get('demo') !== 'on' && metric() && roadAlerts.sources(roadMode()).enabled);
        }
        // Only the route event list belongs to the phone. BMW display notifications,
        // map links and the offline database have no dependency on the video host.
        function camerasOn() {
            return localRoadAllowed() && carplayOn !== false && !st.aa;
        }
        function roadState() {
            return roadAlerts.status(roadMode(), metric(), speedCam.state);
        }
        function updateRoadAlerts() {
            const permitted = localRoadAllowed();
            const sources = roadAlerts.sources(roadMode());
            const fallback = roadMap.sync(permitted && sources.map);
            const live = display.displaySnapshot();
            const light = ahead.current(permitted && live && live.connected);
            const phone = directions.camera();
            const age = nav.mono() - st.speedAt;
            const speed = car.speedSample && car.speedSample === st.speedSample && age >= 0 && age < 2000 ?
                car.speedSample.value : null;
            const local = speedCam.sync(permitted && sources.gps, speed);
            const camera = cameraDB.choose(phone, local) || fallback.camera;
            theme.setRouteCamera(camera, light || fallback.light, !!camera && camera === phone);
        }
        const reports = new NavReport.Session({ dataDir: ctx.dataDir, mono: nav.mono,
            panelSample: () => ({
                source: media.source, direct: !!directPlayer.player, sport: sportSources.detail,
                layers: theme && theme.msport && theme.panelLayers && theme.panelLayers(), theme, mode: settings.get('cameraLimit'),
                metric: metric(), display: display.session, dass: bmw.session,
                gear: gear && gear.status(), cockpit, lim: limDass.status(),
                road: !theme ? null : {
                    mode: roadMode(), open: !!theme.open,
                    metric: metric(), permitted: localRoadAllowed(), gps: speedCam.diagnostics(),
                    map: roadMap.diagnostics(), display: !!ahead.current(true)
                },
                dassCode: !!limDass.request(), cameras: directions.cameraStats(), camerasOn: camerasOn(),
                wheelSource: sportSources.detail ? sportSources.detail.wheelSource : lateral.summary && lateral.summary.mode
            }),
            projected: () => directions.projectedAvailable(),
            sample: () => NavReport.capture(st, theme, directions.health(), directions.routing(), carplayOn, settings.get('demo') === 'on') });
        const directions = nav.start(ctx, log, { wanted: () => st.on || hudOn(), cameras: camerasOn,
            recoverPhone: () => theme && theme.id8 === 'f90' && theme.f90Navigation !== 'original' &&
                st.ready && !st.quarantine && !car.demoActive && settings.get('demo') !== 'on' && theme,
            onMetric: (code) => reports.metric(code), onField: (src, name, v) => {
            if (src === 'carplay' && name === 'available' && v === false && carplayOn === true) {
                carplayOn = false;
            } else if (src === 'carplay' && name === 'entryButtonSetup') {
                const on = Number(v) > 0;
                if (on === carplayOn) return;
                carplayOn = on;
                log.info('CarPlay phone: ' + (on ? 'connected' : 'not connected') + ' (entryButtonSetup ' + v + ')');
            } else if (src === 'androidauto' && name === 'isVideoStreaming') {
                log.info('Android Auto streaming: ' + JSON.stringify(v));   // 0.22.14: false with Android Auto on: only logged
                return;
            } else if (src === 'androidauto' && name === 'entryButtonVisibility') {
                // 0.22.14: {"main":true,"media":true,...} with Android Auto connected (the user's car, 11.12.2026) = a phone
                const on = !!(v && typeof v === 'object' && v.main === true);
                log.info('Android Auto entry button: ' + JSON.stringify(v).slice(0, 90));
                if (on === aaOn) return;
                aaOn = on;
            } else if (src === 'androidauto' && name === 'projectedGuidanceActive') {
                const on = nav.activeFlag(v);
                log.info('Android Auto guiding: ' + JSON.stringify(v));
                if (on === aaGuiding) return;
                aaGuiding = on;
            } else if (src === 'guidance' && name === 'guidingProvider') {
                const on = /ANDROID|AAP/i.test(String(v));
                log.info('guiding provider: ' + String(v).slice(0, 40));
                if (on === aaProvider) return;
                aaProvider = on;
            } else return;
            const aa = aaGuiding || aaProvider;
            st.aa = aa; cardSync();
            const phone = carplayOn === null && aaOn === null && !aa ? undefined : !!carplayOn || !!aaOn || aa;
            if (phone === st.phone) return;
            st.phone = phone;
            phoneSync();
        } });
        const destination = T.destinationTracker(directions, nav.mono);
        Promise.resolve().then(() => ctx.signals.watch(GUIDANCE, 'Main_Instance', {
            finalDestinationInfo: (v) => {
                destination.feed(v);
                const keys = v && typeof v === 'object' ? Object.keys(v).join(',') : '';
                if (keys && keys !== st.destKeys) { st.destKeys = keys; log.info('finalDestinationInfo: keys ' + keys); }
            },
        }, log)).catch((e) => log.warn('finalDestinationInfo: ' + e));

        // 0.18.0: the turn on the HUD (setting "HUD turn info", off by default; hud.js), with the theme on or off.
        // Its own cluster-render connection, made only while the setting is on.
        let hud = null, hudPanic = false, hudMode = settings.get('hud') || 'off', hudLine = '';
        function hudOn() { return (settings.get('hud') || 'off') !== 'off' && !hudPanic; }
        function hudEta(v) {
            const dest = destination.current(v);
            if (settings.get('hudEta') === false || !dest || dest.travelS == null) return null;
            return { at: T.clockRO(Date.now() + dest.travelS * 1000), left: T.fmtLeft(dest.travelS) };
        }
        function hudTick() {
            try {
                if (!hudOn()) { if (hud) { hud.close(); hud = null; log.info('hud: off'); } st.hud = ''; return; }
                if (!hud) hud = Hud.create(log, { place: () => ({ dx: settings.get('hudX'), dy: settings.get('hudY'), scale: (Number(settings.get('hudSize')) || 100) / 100 }) });
                const v = directions.view(settings.get('hud') === 'near' ? 'near' : 'route');
                // on a BMW route without readable turns nav.js says to give way to BMW's own card
                const m = v.giveWay ? null : v.show, e = v.giveWay ? null : hudEta(v);
                hud.update(m, e, { palette: settings.get('hudPalette') || 'colour', lang: lang() });
                const line = hud.sampling() ? 'sample' : m ? nav.describe(m).replace(/ <\d+ chars>/, '') : v.giveWay ? 'left to BMW' : 'nothing';
                const core = line.replace(/ [\d.,]+ (km|m|mi|yd|ft)\b/, '');
                if (core !== hudLine) { hudLine = core; log.info('hud: ' + line + (e ? ' | ' + tr('Arrival') + ' ' + e.at + ', ' + e.left : '')); }
                const hs = hud.status();
                st.hud = hs.absent ? 'HUD not found (retry in 5 min)' : (hs.connected ? tr('connected') + (hs.target ? ', ' + hs.target : '') : tr('connecting')) + '   ' + (hs.shown ? line : '-');
            } catch (err) {
                log.warn('hud tick: ' + (err && err.stack || err));
            }
        }
        /** Settings changed: position / size moved, the sample for 10 s when it is switched on. */
        function hudSettings() {
            const mode = settings.get('hud') || 'off';
            if (mode !== hudMode) {
                const was = hudMode; hudMode = mode;
                log.info('hud: setting ' + mode);
                if (was === 'off' && mode !== 'off') { hudTick(); if (hud) hud.sample(); }
            }
            if (hud) hud.move();
        }
        setInterval(hudTick, 250);

        // 0.19.0: the car picture (car.js, setting "Car picture"): the BMW type code (VIN characters 4-7) read once, locally,
        // with read-only diagnostics, 45 s after the start; only the code is kept (dataDir/car.json), never the VIN
        const CAR_FILE = ctx.dataDir ? require('path').join(ctx.dataDir, 'car.json') : '';
        let carCode = (() => { try { return String(JSON.parse(fs.readFileSync(CAR_FILE, 'utf8')).code || ''); } catch (e) { return ''; } })();
        // 0.22.1: the car picture is off (the user, 11.12.2026): at 1100 x 522 RGBA (2.2 MB) cluster-render sometimes refused
        // it ("the service's pixel memory is full", right after the engine stopped, seen in the shared data since 0.20.1).
        // car.js / car_img.js and the theme's code stay for something else in its place.
        // 0.22.7: the type code is read again, for the fuel tank's size (layout.js TANKS, setting "Fuel tank size")
        const CAR_PICTURE = false;
        function carPic() { return CAR_PICTURE ? CarPic.pick(carCode) : null; }
        const tankL = () => L.tankSize(settings.get('tank'), carCode);
        function tankInfo() { st.carPic = 'tank ' + tankL() + ' l' + (carCode ? ' (' + carCode + ')' : ''); }
        function tankAgain() { tankInfo(); if (st.tankRaw) { st.tank = L.tankOf(st.tankRaw, tankL()); if (theme) theme.setTank(st.tank); } }
        tankInfo();
        if (!carCode) {
            const t0 = setTimeout(() => {
                Promise.resolve().then(async () => {
                    const { ReadOnlyDiag } = require('./kit/readonly-diag');
                    const link = new ReadOnlyDiag(ctx.signals, raw);
                    await link.init();
                    for (const ecu of [0x40, 0x12, 0x60]) {
                        let u = null;
                        try { u = await link.physical(ecu, 0x22, [0xF1, 0x90], 1500, (r) => r[0] === 0x62 && r[1] === 0xF1 && r[2] === 0x90); } catch (e) { u = null; }
                        const code = u && u.length >= 20 ? CarPic.codeOf(String.fromCharCode.apply(null, Array.from(u).slice(3, 20))) : '';
                        if (!code) continue;
                        carCode = code;
                        try { fs.writeFileSync(CAR_FILE, JSON.stringify({ code: code })); } catch (e) { log.warn('type code: ' + e); }
                        log.info('type code ' + code + ': tank ' + L.tankSize('auto', code) + ' l' + (L.TANKS[code] ? '' : ' (not in the table)'));
                        tankAgain();
                        if (theme) theme.setCar(carPic());
                        render();
                        return;
                    }
                    log.info('type code: none (no VIN answer)');
                }).catch((e) => log.warn('type code: diagnostics: ' + (e && e.message || e)));
            }, 45000);
            if (t0.unref) t0.unref();
        }

        // average consumption (B4) and range (B5): the on-board computer, read-only; re-read every 10 s (like Live Data). Raw value on screen
        let rawCons = '';
        Promise.resolve().then(() => ctx.signals.watch(KOMBI, '1', {
            statusConfigurationKombi5: (v) => {
                st.viewKnown = !!(v && v.statusNavigationDisplayType != null);
                st.viewBlocked = nav.viewBlocked(v);
            },
            statusBordcomputerAverage: (v) => {
                const s = (() => { try { return JSON.stringify(v); } catch (e) { return String(v); } })();
                if (!rawCons) log.info('average consumption: first raw ' + String(s).slice(0, 160));
                rawCons = s;
                const m = v && typeof v === 'object' ? v.consumptionAverage1BC1 : v;
                st.consRaw = 'raw ' + String(m == null ? '-' : m).slice(0, 12);
                st.consAvg = L.bcAvgOf(v);
                st.avgSpeed = L.avgSpeedOf(v);
                if (theme) { theme.setCons(st.consAvg, null); theme.setAvgSpeed(st.avgSpeed); }
            },
            // remaining range (B5), km
            statusRangeTankStatus: (v) => {
                if (st.range === undefined) {
                    const s = (() => { try { return JSON.stringify(v); } catch (e) { return String(v); } })();
                    log.info('range: first raw ' + String(s).slice(0, 160));
                }
                st.range = L.rangeOf(v);
                st.tankRaw = v; st.tank = L.tankOf(v, tankL());
                if (theme) { theme.setRange(st.range); theme.setTank(st.tank); }
            },
        }, log, { pollMs: 10000 })).catch((e) => log.warn('consumption: ' + e));

        // 0.8.18: now playing (the iDrive texts), progress, volume; the cover from a file (coverTick)
        const media = { source: 'none', hmi: M.metaOf(null, null), preset: null, seen: {}, seenN: 0, metadata: M.createMetadata(), title: null, trackAt: Date.now(), first: true, key: '', img: null, fails: 0 };
        const directPlayer = new (require('./player_source').Monitor)(ctx.signals, nav.mono, mediaView);
        const Audio = require('./media_refresh');
        const hmiRead = new Audio.Refresh(nav.mono, mediaMeta);
        const frontProxy = () => media.watch && media.watch.available && !media.watch.error ? media.watch.proxy : null;
        const frontTrack = new (require('./front_track').Monitor)(ctx.signals, nav.mono, mediaView, frontProxy);
        function mediaMeta(source, value) {
            frontTrack.identity(value);
            media.hmi = media.metadata.update(source, value);
            mediaView();
        }
        // Keep the original menu and player as the primary text. Never
        // substitute a background phone's title for a selected radio station.
        function mediaView() {
            const phone = carplayOn !== false && frontTrack.carplay !== false;
            const queue = frontTrack.carplay === true && !phone ? null : frontTrack.value;
            const selected = Audio.choose(media.hmi, media.metadata.source, phone && directPlayer.value, queue);
            const m = selected.value;
            media.source = selected.source;
            if (m === st.media) return;
            if (m.title !== media.title) {
                const was = media.title;
                media.title = m.title;
                media.trackAt = Date.now();
                log.info('media source: ' + media.source);
                media.seen = {}; media.seenN = 0;
                // new track: drop the old cover until its own arrives (the first one, at startup, is taken anyway)
                if (was !== null && (media.img || media.logo)) { media.img = null; media.logo = null; if (theme) theme.setCover(null); }
                if (was !== null) media.first = false;
                media.fails = 0;   // 0.8.23: a broken file no longer stops covers for the whole trip
                // 0.8.25: the station's preset image (data/radio/ -> radio_img.js), by name, then by frequency
                media.preset = null;
                const p = m.radio ? RF.find(require('./radio_img'), m.title, m.freq) : null;
                if (p) {
                    try {
                        // 0.8.27: cover and / or logo (logo on the card, faded cover on the right)
                        const un = (o) => (o ? { width: o.w, height: o.h, data: require('zlib').inflateSync(Buffer.from(o.d, 'base64')) } : null);
                        const img = un(p.cover), logo = un(p.logo);
                        media.preset = p.file; media.img = img; media.logo = logo;
                        if (theme) theme.setCover(img, logo);
                        log.info('cover (radio, preset): ' + p.file);
                    } catch (e) { log.warn('radio ' + p.file + ': ' + (e && e.message || e)); }
                }
            }
            st.media = m;
            if (theme) theme.setMedia(m);
        }
        function watchMedia() {
            if (media.pending) return;
            media.pending = true;
            const session = media.session = {};
            const receive = (key, v) => {
                if (session !== media.session) return;
                hmiRead.notified(v);
                mediaMeta(key, v);
            };
            Promise.resolve().then(() => ctx.signals.watch(MEDIA, 'HMI_CID', {
                mainMenuMetadata: v => receive('menu', v),
                playerMetadata: v => receive('player', v),
                trackProgress: v => {
                    if (session !== media.session) return;
                    frontTrack.progress(v);
                    st.progress = M.progressOf(v);
                    if (theme) theme.setProgress(st.progress);
                },
            }, log)).then(w => {
                media.pending = false;
                media.watch = w;
                media.retry = nav.mono() + 30000;
            }, () => {
                media.pending = false;
                media.retry = nav.mono() + 30000;
            });
        }
        watchMedia();
        function refreshMusic(enabled) {
            if (enabled && (!media.watch || media.watch.error) && !media.pending && nav.mono() >= media.retry) {
                if (media.watch && media.watch.shutdown) media.watch.shutdown();
                media.watch = null;
                watchMedia();
            }
            const p = frontProxy();
            if (enabled && media.link && !p) mediaMeta('menu', null);
            media.link = enabled && p;
            const missing = Audio.needed(media.hmi);
            hmiRead.sync(p, enabled && missing);
            frontTrack.sync(enabled, missing && !directPlayer.value);
            directPlayer.sync(enabled && carplayOn !== false && !Audio.station(media.hmi), frontTrack.carplay);
            mediaView();
        }
        Promise.resolve().then(() => ctx.signals.watch(AUDIO_CMD, '1', {
            volumeChanged: (v) => { const n = M.volumeOf(v); if (n !== null && theme) theme.setVolume(n); },
        }, log)).catch((e) => log.warn('volume: ' + e));
        // 0.22.13: the Android Auto cover. Android Auto writes none to /var/cache/mediaramdisk (a user, 11.12.2026); its
        // player interface (AndroidAutoProjectedMediaPlayer.currentItemMetadata, in the unit's catalog) may carry it. The
        // value's shape is logged once per kind (keys, types, sizes; no texts), and a JPEG / PNG found in it is the cover.
        const AA_MP = ['de.bmw.infotainment.sdi.aap.androidautoprojectedmediaplayer.AndroidAutoProjectedMediaPlayer'];
        function aaShape(v, depth) {
            if (v === null || v === undefined) return String(v);
            if (Buffer.isBuffer(v) || ArrayBuffer.isView(v)) return 'bytes[' + v.length + ']';
            if (Array.isArray(v)) return v.length > 16 && typeof v[0] === 'number' ? 'nums[' + v.length + ']' : '[' + v.length + ']' + (v.length && depth < 3 ? aaShape(v[0], depth + 1) : '');
            if (typeof v === 'object') return depth >= 3 ? '{..}' : '{' + Object.keys(v).slice(0, 20).map((k) => k + ':' + aaShape(v[k], depth + 1)).join(',') + '}';
            if (typeof v === 'string') return 'str' + v.length + (/^(\/|file:|content:|https?:)/.test(v) ? '(' + v.slice(0, 48) + ')' : '');
            return typeof v;
        }
        function aaImage(v, depth) {
            if (v === null || v === undefined || depth > 4) return null;
            let b = null;
            if (Buffer.isBuffer(v)) b = v;
            else if (ArrayBuffer.isView(v)) b = Buffer.from(v.buffer, v.byteOffset, v.byteLength);
            else if (Array.isArray(v) && v.length > 500 && typeof v[0] === 'number') b = Buffer.from(v);
            if (b) return b.length > 500 && ((b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50)) ? { buf: b } : null;
            if (typeof v === 'string' && /^(\/|file:\/\/)/.test(v) && /\.(jpe?g|png)$/i.test(v)) return { path: v.replace(/^file:\/\//, '') };
            if (typeof v === 'object') for (const k of Object.keys(v)) { const r = aaImage(v[k], depth + 1); if (r) return r; }
            return null;
        }
        function aaCover(v) {
            try {
                const shape = aaShape(v, 0).slice(0, 600);
                if (shape !== media.aaShape) { media.aaShape = shape; log.info('Android Auto media: ' + shape); }
                const f = aaImage(v, 0);
                if (!f) return;
                const buf = f.buf || fs.readFileSync(f.path);
                const key = buf.length + ':' + buf.slice(-16).toString('hex');
                if (key === media.aaKey) return;
                media.aaKey = key;
                const img = J.decode(buf);
                media.aaImg = img; media.aaAt = Date.now();
                media.img = img; media.logo = null; media.key = 'aa ' + key;
                if (theme) theme.setCover(img);
                st.cover = 'Android Auto ' + img.width + 'x' + img.height;
                log.info('cover (Android Auto): ' + img.width + 'x' + img.height + (f.path ? ' from ' + f.path.split('/').pop() : ''));
            } catch (e) { log.info('Android Auto cover: ' + String(e && e.message || e).slice(0, 100)); }
        }
        (function aaWatch() {
            let inst = '*';
            try {
                const db = JSON.parse(fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8'));
                const ids = db && db.instanceIDs;
                AA_MP.forEach((i) => { const o = ids && ids[i]; if (o && typeof o === 'object' && inst === '*') inst = Object.keys(o)[0] || '*'; });
            } catch (e) { /* no catalog: '*' */ }
            AA_MP.forEach((iface) => {
                Promise.resolve().then(() => ctx.signals.watch(iface, inst, { currentItemMetadata: aaCover }, null)).then((res) => {
                    if (res && !res.error) log.info('Android Auto media: watching ' + iface.split('.').slice(-2).join('.') + ' / ' + inst);
                }).catch(() => { /* not this name */ });
            });
        })();
        /**
         * Every 2 s, while something plays: the newest cover, if it belongs to the current track, decoded once. 0.8.21: also
         * for radio (the station logo, if iDrive writes it there too), but only a file that appeared after the station
         * changed (otherwise it would be the cover of the last track from the phone). A new non-jpg file is logged once.
         */
        function coverTick() {
            const m = st.media;
            if (media.preset) st.cover = 'radio preset ' + media.preset;
            if (!m || !m.show || media.fails > 5 || media.preset) return;
            // 0.22.13: Android Auto's cover, if it came with this track (its metadata may arrive before the title changes)
            if (media.aaImg && media.aaAt >= media.trackAt - 5000) {
                if (!media.img) { media.img = media.aaImg; if (theme) theme.setCover(media.aaImg); }
                st.cover = 'Android Auto ' + media.aaImg.width + 'x' + media.aaImg.height;
                return;
            }
            const anyF = M.newestCover(fs, null, true);
            // 0.21.0: what the cover search sees, on the status screen (Android Auto showed no cover, a user 11.12.2026)
            const age = (f) => Math.round((Date.now() - f.mtime) / 1000) + ' s';
            if (!media.img) st.cover = 'none (covers/: ' + (anyF ? anyF.path.split('/').pop().slice(0, 28) + ', ' + age(anyF) + ' old' : 'empty') + ')';
            if (anyF && !/\.(jpe?g|png)$/i.test(anyF.path) && anyF.path !== media.other && anyF.mtime >= media.trackAt - 5000) {
                media.other = anyF.path;
                log.info('cover: new file ' + anyF.path.split('/').pop() + ' ' + anyF.size + ' B (not jpg/png, not shown)' + (m.radio ? ' - radio' : ''));
            }
            if (anyF && !/\.(jpe?g|png)$/i.test(anyF.path) && !media.img) st.cover = anyF.path.split('/').pop().slice(0, 28) + ' ' + anyF.size + ' B, not jpg/png';
            let c = M.newestCover(fs);
            // 0.8.25: for radio, the station image may be elsewhere in /var/cache/mediaramdisk: new files from
            // after the station change are logged (at most 8), and a jpg/png image from there is used.
            // 0.21.0: for any source when covers/ has nothing for this track (Android Auto: no cover, a user 11.12.2026)
            if (m.radio || !c || c.mtime < media.trackAt - 5000) {
                const nf = M.newFiles(fs, '/var/cache/mediaramdisk', media.trackAt - 5000, 2);
                nf.forEach((f) => {
                    if (media.seen[f.path] || media.seenN >= 8) return;
                    media.seen[f.path] = true; media.seenN++;
                    log.info((m.radio ? 'radio' : 'media') + ': new file ' + f.path + ' ' + f.size + ' B');
                });
                const im = nf.filter((f) => /\.(jpe?g|png)$/i.test(f.path) && f.size > 500)[0];
                if (im && (!c || im.mtime > c.mtime)) c = im;
            }
            if (!c) return;
            const key = c.path + ' ' + c.mtime;
            if (key === media.key) return;
            if ((m.radio || !media.first) && c.mtime < media.trackAt - 5000) return;   // from the previous track (station)
            media.key = key;
            try {
                const t0 = Date.now(), img = J.decode(fs.readFileSync(c.path));
                media.img = img; media.logo = null;
                if (theme) theme.setCover(img);
                log.info('cover' + (m.radio ? ' (radio)' : '') + ': ' + c.path.split('/').pop() + ' ' + img.width + 'x' + img.height + ', ' + (Date.now() - t0) + ' ms');
                st.cover = c.path.replace('/var/cache/mediaramdisk/', '').slice(-40) + ' ' + img.width + 'x' + img.height;
            } catch (e) { media.fails++; log.warn('cover ' + c.path.split('/').pop() + ': ' + (e && e.message || e)); st.cover = 'error ' + c.path.split('/').pop().slice(0, 24) + ': ' + String(e && e.message || e).slice(0, 30); }
        }

        // 0.3.8: the ResetLogic subscription, as in 0.2.1 (with it there was no black square on the right; in 0.3.0 it was
        // removed and the square appeared). The values are only logged once.
        const rlSeen = {};
        const onRl = (k) => (v) => { if (!rlSeen[k]) { rlSeen[k] = true; log.info('ResetLogic ' + k + ': ' + String((() => { try { return JSON.stringify(v); } catch (e) { return String(v); } })()).slice(0, 120)); } };
        Promise.resolve().then(() => ctx.signals.watch(RESETLOGIC, '1', {
            averageConsumption: onRl('avg'),
            currentConsumption: onRl('cur'),
        }, log)).catch((e) => log.warn('ResetLogic: ' + e));

        // 0.8.0: the BC button on the stalk (bit 64 of operationColumnStalks) cycles the circle: pressure -> consumption ->
        // hidden. Tyre pressure (TPMS) only for the circle. Both only with the "BC button" setting on: if the
        // black square comes back (as with the 0.3.0 subscriptions), the setting turns them off without a new version.
        let bcSubs = [], bcPrev = 0;
        // 0.8.5: instant consumption in the circle, from the injection counter (L.FuelFlow); km since start for the log
        const flow = new L.FuelFlow();
        let flowKm = 0, flowT = 0, flowLog = 0;
        function flowTick(now) {
            if (flowT && st.speed != null) flowKm += st.speed * (now - flowT) / 3600000;
            flowT = now;
            st.inst = L.instCons(flow.lph(now), st.speed);
            if (theme) theme.setInstCons(st.inst);
            if (flow.last && now - flowLog >= 60000) {
                flowLog = now;
                const l = flow.total * flow.k / 3600;
                log.info('instant consumption: ' + (flow.rate == null ? '-' : flow.rate.toFixed(1)) + ' steps/s, ' + L.fmtInst(st.inst) +
                    '; since start ' + flow.total + ' steps, ' + flowKm.toFixed(1) + ' km -> ' + (flowKm > 1 ? (l / flowKm * 100).toFixed(1) : '-') +
                    ' l/100 (scale ' + flow.k + '); BC average ' + (st.consAvg == null ? '-' : st.consAvg));
            }
        }
        const bcOn = () => settings.get('bc') !== 'off';
        function bcPress() {
            // Preserve the original four steps when the optional BMW page is off.
            st.bc = Cockpit.cycle(st.bc, panelOn()); st.bcN++;
            log.info('BC pressed: ' + BC_NAMES[st.bc]);
            if (theme) theme.setBc(st.bc);
            render();
        }
        // 0.20.8: the pressure as the car sends it, on the status screen when we can't read it (a car showing psi: all
        // four "--", the user 11.12.2026): the 4 values, or the keys when the expected ones are missing
        function tyreRaw(v, pre) {
            if (!v || typeof v !== 'object') return String(v).slice(0, 16);
            const ks = ['FLH', 'FRH', 'RLH', 'RRH'];
            if (ks.some((k) => v[pre + k] !== undefined)) return ks.map((k) => String(v[pre + k])).join('/');
            return Object.keys(v).slice(0, 3).join(',').slice(0, 40);
        }
        function bcSync() {
            if (!panelOn() && st.bc === 4) {
                st.bc = 0;
                if (theme) theme.setBc(0);
            }
            if (bcOn() && !bcSubs.length) {
                bcSubs.push(Promise.resolve().then(() => ctx.signals.watch(LIGHT, '1', {
                    IndicatorSteeringColumn: (v) => {
                        const n = Number(v && typeof v === 'object' ? v.operationColumnStalks : v) || 0, on = n & BC_BIT;
                        if (on && !bcPrev) bcPress();
                        bcPrev = on;
                    },
                }, log)).catch((e) => { log.warn('stalk: ' + e); return null; }));
                bcSubs.push(Promise.resolve().then(() => ctx.signals.watch(TPMS, '1', {
                    statusTyrePressure: (v) => { logFirst('pressure', v); st.tyreRaw = tyreRaw(v, 'actualValuePressureTyre'); st.tyres = L.tyresOf(v, 'actualValuePressureTyre'); if (theme) theme.setTyres(st.tyres, null); },
                    statusTargetTyrePressure: (v) => { logFirst('target pressure', v); st.targetRaw = tyreRaw(v, 'targetPressureTyre'); st.target = L.tyresOf(v, 'targetPressureTyre'); if (theme) theme.setTyres(null, st.target); },
                }, log)).catch((e) => { log.warn('TPMS: ' + e); return null; }));
                bcSubs.push(Promise.resolve().then(() => ctx.signals.watch(CDS2, '1', {
                    statusInjectionVolume: (v) => { logFirst('injection', v); flow.feed(v && typeof v === 'object' ? v.injectionVolumeFuelEngine : v, Date.now()); },
                }, log)).catch((e) => { log.warn('injection: ' + e); return null; }));
            } else if (!bcOn() && bcSubs.length) {
                bcSubs.splice(0).forEach((p) => p.then((r) => r && r.shutdown && r.shutdown()).catch(() => {}));
                st.bc = 0; bcPrev = 0;
                if (theme) theme.setBc(0);
            }
        }

        // 0.9.0: the car's warnings (Check Control) on the theme: our panel covers the BMW message, so we draw it ourselves,
        // discreetly, between the date and the bottom row (Figma 119:2). warn.js picks what is shown; always read (even with the theme off)
        const ccw = new Warn();
        st.ccSeen = null; st.warnTxt = '';
        // 0.16.0: which of the three answered, and why not (seen in the car: "no answer"), on the status screen
        st.cc = { list: false, names: false, fresh: false, err: '', gone: '' };
        // what the build left out because this unit's catalog does not have it (kit/missing-interfaces.json)
        (() => {
            let miss = {};
            try { miss = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'kit', 'missing-interfaces.json'), 'utf8')); } catch (e) { miss = {}; }
            Object.keys(miss).forEach((k) => {
                log.warn('not on this unit: ' + k);
                if (/checkcontrol|KombiInterface_2/.test(k)) st.cc.gone += (st.cc.gone ? '; ' : '') + k.replace(/^de\.bmw\.infotainment\./, '');
            });
        })();
        Promise.resolve().then(() => ctx.signals.watch(CCM, '1', {
            basicList: (v) => { logFirst('check control', v); st.cc.list = true; st.ccSeen = ccw.basicList(v); warnSync(); },
        }, log)).catch((e) => { st.cc.err = 'list: ' + (e && e.message || e); log.warn('check control: ' + e); });
        Promise.resolve().then(() => ctx.signals.watch(KOMBI2, '1', {
            ccList: (v) => { logFirst('ccList', v); st.cc.names = true; ccw.ccList(v); warnSync(); },
            newCCMessage: (v) => { logFirst('new message', v); st.cc.fresh = true; ccw.newMessage(v); warnSync(); },
        }, log)).catch((e) => { st.cc.err = 'names: ' + (e && e.message || e); log.warn('ccList: ' + e); });
        // no list a minute after the start: said once in the log (a warning: with Data sharing on it reaches the developer)
        setTimeout(() => { if (!st.cc.list) log.warn('check control: no basicList after 60 s (names ' + (st.cc.names ? 'yes' : 'no') + ', new ' + (st.cc.fresh ? 'yes' : 'no') + ')'); }, 60000).unref();
        // 0.19.4: an open door (not a Check Control message on this car): the doors signal, written on the same row
        let doorsOpen = [], doorsKnown = false, leaving = false;
        Promise.resolve().then(() => ctx.signals.watch(DOORS_IF, '1', {
            CentralLockingSystemAndPanelStatus: (v) => {
                doorsKnown = true;
                if (!firstRaw.doors) { firstRaw.doors = true; log.info('doors: first raw ' + String((() => { try { return JSON.stringify(v); } catch (e) { return String(v); } })()).slice(0, 700)); }
                const d = Doors.openOf(v);
                if (d.join() !== doorsOpen.join()) { doorsOpen = d; log.info('doors open: ' + (d.join(', ') || 'none')); warnSync(); }
            },
        }, log)).catch((e) => log.warn('doors: ' + (e && e.message || e)));
        function warnSync() {
            let w = ccw.view();
            const dt = Doors.textOf(doorsOpen, tr);
            if (dt && !(w && w.level === 'red')) w = { level: 'yellow', text: dt, fresh: true, more: w ? 1 + (w.more || 0) : 0, door: true, cc: w };
            if (theme) theme.setDoorText(dt);
            const txt = w ? w.level + (w.fresh ? ' new' : '') + ': ' + w.text + (w.more ? ' +' + w.more : '') : '';
            if (txt !== st.warnTxt) { st.warnTxt = txt; log.info(txt ? 'warning: ' + txt : 'no warnings'); render(); }
            if (theme) theme.setWarn(w);
        }
        setInterval(warnSync, 1000);

        function startTheme() {
            if (theme) return;
            const selected = style();
            const f90Navigation = selected === 'f90' ? MapControls.f90Mode(settings) : null;
            try {
                cr = new ClusterRender(ctx.spec.id, SOCKET);
                const opts = { log: log, units: settings.get('units') || 'metric', pressure: settings.get('pressure'),
                    lang: lang(), car: carPic(), classic: selected === 'classic' };
                if (MapControls.extraName(selected)) {
                    opts.msport = true;
                    opts.id8 = selected;
                    if (f90Navigation) opts.f90Navigation = f90Navigation;
                }
                if (selected === 'msport') opts.msport = true;
                if (opts.classic || opts.msport) opts.mono = nav.mono;
                else {
                    opts.mapSize = settings.get('mapsize');
                    opts.mapPosition = settings.get(L.mapPositionKey(opts.mapSize));
                    opts.turnPosition = settings.get('turnPosition');
                }
                opts.reserveRoad = metric();
                theme = new Theme(cr, opts).build();
                theme.setCons(st.consAvg);
                theme.setRange(st.range == null ? null : st.range);
                theme.setTank(st.tank);
                theme.setTemps(st.ext, st.oil);
                theme.setAvgSpeed(st.avgSpeed);
                theme.setTyres(st.tyres, st.target);
                theme.setBc(st.bc);
                phoneSync();
                cardSync();
                warnSync();
                if (st.media) { theme.setMedia(st.media); theme.setProgress(st.progress || null); if (media.img || media.logo) theme.setCover(media.img, media.logo); }
            } catch (e) {
                st.err = String(e && e.message || e).slice(0, 120);
                log.error('theme did not start: ' + (e && e.stack || e));
                cr = null; theme = null;
                return;
            }
            // In F90 Auto, suspend recovery while the map host is released.
            mapRecovery = MapControls.recoverable(selected, settings) ? new MapRecovery(theme, nav.mono, fs) : null;
            st.on = true; st.err = ''; st.map = ''; st.quarantine = '';
            st.conflict = st.hasDistance = st.hasEta = st.hasLanes = st.hasDestination = false;
            st.turnSource = 'none';
            const states = Standstill.observe(ctx.signals, nav.mono);
            standstill = states;
            // Threeads and Classic keep BMW's own gear display. M Sport, ID8 and F90 also show the gear.
            if (theme.msport) {
                if (selected === 'id8sport') power = require('./id8_power').observe(ctx.signals, nav.mono);
                const current = require('./msport_gear').observe(ctx.signals, nav.mono, true);
                gear = current;
                const clear = () => { if (gear === current) resetDrivetrain(); };
                cr.on('disconnected', clear);
                theme.on('quarantine', clear);
            }
            cr.on('ready', () => { st.ready = true; nextSpeedRead = 0; if (theme.id8 === 'f90') syncSportSpeed(true); st.texts = !!cr.texts; st.cuts = !!cr.cuts; log.info('cluster-render: connected (text ' + st.texts + ', cutout ' + st.cuts + ')'); render(); });
            cr.on('disconnected', () => { resetSportSpeed(); states.reset(); stopIndicators(); limits.hide(); reports.metric('disconnected'); st.ready = false; st.map = ''; log.warn('cluster-render: connection closed'); render(); });
            cr.on('refused', (op, ref, reason) => {
                reports.metric('renderRefused');
                log.warn('cluster-render refused ' + op + ' (' + ref + '): ' + reason);
            });
            // The detailed host reason is already logged. Placement alone does not confirm video.
            theme.on('hosting', (h) => { st.map = theme.open ? 'in panel' : h.state; render(); });
            // 0.22.4: in the log too (issue #1: whether the window opened could not be told from a QR log)
            theme.on('window', (open) => {
                st.map = open ? 'in panel' : 'gone';
                log.info('map window: ' + (open ? 'open' : 'closed'));
                render();
            });
            theme.on('quarantine', (r) => { if (r) resetSportSpeed(); states.reset(); stopIndicators(); limits.hide(); st.quarantine = r; if (!r && theme.id8 === 'f90') syncSportSpeed(true); render(); });
            cr.connect();
            let n = 0;
            timer = setInterval(() => {
                if (!theme) return;     // stopped in the meantime
                // 0.8.36: car ready to drive (8 start, 10 READY, also with the engine stopped by Start/Stop); otherwise the map closes
                const cond = car.data().condition, drive = cond === undefined ? undefined : cond === 8 || cond === 10;
                if (drive === false && st.drive !== false) limits = new CameraLimit();
                if (drive !== st.drive) { st.drive = drive; log.info('car state: ' + cond + (drive === false ? ' (map closed)' : '')); }
                refreshLimit(drive);
                // Media may remain available with the engine off. A stopped
                // theme, disconnect, phone loss or demo must drop the backup.
                refreshMusic(st.ready && theme.msport && !st.quarantine && !car.demoActive && settings.get('demo') !== 'on');
                if (theme.msport && st.ready) theme.scene.recoverMusic(theme);
                const inactive = drive === false || !st.ready || !st.texts || st.quarantine;
                if (inactive) states.reset();
                theme.setStandstill(states.current());
                if (gear) {
                    // The gear has its own bitmap atlas and does not depend on the text renderer.
                    if (drive === false || st.quarantine || car.demoActive || settings.get('demo') === 'on') resetDrivetrain();
                    else if (st.ready) {
                        theme.setGear(gear.current());
                        if (power) {
                            const rpm = car.rpmSample && car.rpmSample === st.rpmSample ? car.rpmSample.value : null;
                            const p = power.update(!inactive, rpm, st.rpmAt);
                            theme.setPower(p.nm, p.hp);
                        }
                    }
                }
                trip.ready(drive, Date.now());
                if (drive === false) theme.setTrip(trip.last ? { km: trip.last.km, min: trip.last.min, cons: st.consAvg } : null);
                // 0.20.4: engine off, the map stays until a door opens (the user: "only when I open the door"); then the
                // window closes and the car picture comes. Without the doors signal: as before, at the engine off
                if (drive !== false) leaving = false;
                else if (!doorsKnown || doorsOpen.some((x) => x === 'FL' || x === 'FR' || x === 'RL' || x === 'RR')) leaving = true;
                if (leaving !== st.leaving) { st.leaving = leaving; if (leaving) log.info('engine off and a door opened: map closed'); }
                // 0.22.12: "With a phone, engine off too": a phone connected keeps the map with the engine off and a door open
                const phoneKeeps = MapControls.sharedWindow(selected) && settings.get('mapwin') === 'phoneoff' && st.phone === true;
                // Speed events continue to carry old RPM after a lost or invalid
                // engine sample. Use the same freshness limit as the RPM digits.
                if ((theme.classic || theme.msport) && !car.demoActive) {
                    const age = nav.mono() - st.rpmAt;
                    if (!car.rpmSample || !(age >= 0 && age < 2000)) theme.clearRpm();
                }
                theme.setReady(phoneKeeps ? true : drive === false && !leaving ? true : drive);
                if (theme.id8 === 'f90') syncSportSpeed(false);
                theme.tick();
                if (mapRecovery) mapRecovery.tick(!car.demoActive && settings.get('demo') !== 'on');
                updateRoadAlerts();
                if (n % 4 === 0 && bcOn()) flowTick(Date.now());
                if (n % 8 === 0) coverTick();
                if (++n % 2) return;     // the card: twice per second
                const v = directions.view('route');
                // Request the map on a confirmed CarPlay connection even if Yandex
                // has no active route. Never infer a route, ETA or turn from this.
                if (f90Navigation === 'auto') {
                    const phoneMap = carplayOn === true && !aaOn && !st.aa;
                    theme.setRouting(!v.mismatch && (phoneMap || !!directions.routing()));
                }
                const fresh = destination.current(v);
                const drawable = st.ready && st.texts && !st.quarantine;
                const card = theme.setTurn(drawable ? v.show : null, drawable ? fresh : null);
                st.turnSource = v.show && v.show.src;
                st.conflict = !!v.mismatch;
                st.hasDistance = !!(card && card.dist);
                st.hasEta = !!(card && card.eta);
                st.hasDestination = !!(fresh && fresh.travelS != null);
                st.hasLanes = !!(v.show && v.show.lanes);
                if (reports.running && v.show) {
                    const visible = drawable && theme.cardVis && !!card;
                    reports.frame(st.hasLanes, visible && !!(card.lanes && card.lanes.n),
                        !!v.show.road, visible && !!card.road, v.show.roadOrigin, theme.roadLayerStatus());
                }
                st.card = guidanceStatus(v, card);
                if (card && card.eta) st.card = tr(st.card) + ' | ' + tr('Arrival') + ' ' + card.eta + ', ' + card.left + (card.km ? ', ' + card.km : '');
            }, 250);
            log.info('theme started');
            labels();
        }

        function stopTheme() {
            if (!theme) return;
            stopIndicators();
            limits.hide();
            clearInterval(timer); timer = null;
            if (mapRecovery) { mapRecovery.clearSource(); mapRecovery = null; }
            if (power) { power.stop(); power = null; }
            if (standstill) { standstill.stop(); standstill = null; }
            if (gear) { resetDrivetrain(); gear.stop(); gear = null; }
            try { theme.stop(); } catch (e) { log.warn('stop: ' + e); }
            theme = null; cr = null;
            st.on = false; st.ready = false; st.map = '';
            log.info('theme stopped');
            labels();
        }

        function labels() { if (ui) ui.text('BTN_TOGGLE', tr(consent() === 'ask' ? 'Yes, share' : st.on ? 'Stop theme' : 'Start theme')); render(); }

        process.on('exit', () => {
            reports.stop();
            lights.stop();
            try { stopTheme(); } catch (e) { /* exiting anyway */ }
            try { if (hud) hud.close(); } catch (e) { /* exiting anyway */ }
        });
        // "Stop all" from any kit app: the theme stops and the cluster goes back to the car
        if (ctx.onPanic) ctx.onPanic((on) => { hudPanic = on; if (on) { reports.stop(); lights.stop(); stopTheme(); if (hud) hud.hide(); } });

        // Recreate the host and mask together when the map rectangle changes.
        function themeKey() {
            const selected = style();
            const keys = [settings.get('units'), settings.get('pressure'), lang(), selected];
            if (selected === 'f90') keys.push(MapControls.f90Mode(settings));
            if (selected === 'threeads') keys.push(settings.get('mapsize'), settings.get('turnPosition'));
            return keys.join('|');
        }
        let lastKey = themeKey();
        settings.onChange((key) => {
            if (key === 'demo') { resetSportSpeed(); resetDrivetrain(); }
            if (key === 'demo' || key === 'units' || key === 'clusterStyle' || key === 'msportBar') {
                limCheck.clear();
                limTrace.clear();
            }
            if ((key === 'demo' || key === 'msportCameras' || key === 'units') && theme) {
                ahead.clear();
                roadMap.stop();
                speedCam.stop();
                directions.camera(); // invalidate any pending sample while disabled
                theme.setRouteCamera(null);
            }
            if (MapControls.isPositionKey(key)) {
                if (theme && style() === 'threeads' && key === L.mapPositionKey(settings.get('mapsize'))) theme.setMapPosition(settings.get(key));
                return;
            }
            hudSettings();
            if (theme) theme.setCar(carPic());
            const k = themeKey();
            if (k !== lastKey) { lastKey = k; if (theme) { stopTheme(); startTheme(); } }
            // 0.22.6: the tank size changed: the percentage again from the last reading
            tankAgain();
            phoneSync();
            cardSync();
            bcSync();
            cameraSync();
            consentChanged();
            render();
        });

        // The current BMW indication and an observed camera sign are mutually
        // exclusive. Existing warnings and the navigation report stay independent.
        const refresh = () => refreshLimit(st.drive);
        const bmw = new BmwLimit(ctx.signals, nav.mono, refresh);
        const display = new BmwLimit(ctx.signals, nav.mono, refresh, (event, kind) => {
            if (kind && lights.active()) lights.display(kind, event);
            if (reports.running && reports.panel && kind && !car.demoActive && settings.get('demo') !== 'on') {
                const valid = car.speedSample && car.speedSample === st.speedSample;
                reports.panel.compare(kind, event, valid ? car.speedSample.value : null, nav.mono() - st.speedAt);
            }
            if (localRoadAllowed()) ahead.display(kind, event);
            else ahead.clear();
            cockpit.read(event);
            if (theme && theme.msport) {
                if (cockpit.enabled && !car.demoActive && settings.get('demo') !== 'on') limTrace.display(cockpit.value);
                return Lateral.displaySample(event);
            }
            return Lateral.display(event) || (event && event.trafficJamAssist !== undefined ? {} : null);
        }, () => !!(theme && theme.msport));
        const lateral = new Lateral.Monitor(ctx.signals, nav.mono);
        const sportSources = new (require('./sport_sources'))(ctx.signals, nav.mono, refresh, limTrace);
        const limDass = new (require('./lim_dass').Monitor)(ctx.signals, nav.mono, limTrace, refresh);
        let missingWheelSince = null;
        function stopIndicators() {
            ahead.clear();
            roadMap.stop();
            speedCam.stop();
            missingWheelSince = null;
            sportSources.stop();
            limCheck.clear();
            limTrace.clear();
            refreshMusic(false);
            limDass.stop();
            bmw.stop();
            if (!lights.active()) display.stop();
            lateral.stop();
            cockpit.stop();
        }
        let camSub = null, cameraProvider = null, providerSeen = false, limits = new CameraLimit();
        const signStats = { events: 0, speed: 0, shown: 0 };
        const camTypes = {}, signs = new Sg.Signs();
        const signsOn = () => settings.get('signs') !== 'off';
        const limitsOn = () => settings.get('cameraLimit') === 'on' && metric();
        function refreshLimit(drive) {
            const active = drive !== false && theme && st.ready && !st.quarantine;
            const mode = active && metric() ? settings.get('cameraLimit') : 'off';
            // M Sport, ID8 and F90 have a dedicated strip. The general preferences remain
            // untouched when switching themes. Respect diagnostics-only mode.
            const info = active ? settings.get('driverInfo') : 'off';
            const liveSport = !!(active && theme.msport && !car.demoActive && settings.get('demo') !== 'on');
            const bar = liveSport && info !== 'report' ? settings.get('msportBar') : 'manual';
            const top = bar === 'bmw' || bar === 'dass' || bar === 'legacy' || bar === 'lsa';
            let assist = active ? settings.get('lateral') : 'off';
            if (bar === 'dass') assist = 'split';
            if (bar === 'legacy') assist = 'off';
            const autoWheel = bar === 'lsa' || (bar === 'bmw' && assist === 'off');
            if (autoWheel) assist = 'display';
            const expanded = cockpit.enable(top && info === 'off' ? 'strip' : info, metric());
            const dass = bmw.sync(mode === 'dass' ? 'dass' : 'off');
            const recording = lights.active();
            const comparing = active && reports.running && !car.demoActive && settings.get('demo') !== 'on';
            const sli = display.sync(expanded || localRoadAllowed() || mode === 'sli' || assist === 'display' || recording || comparing ? 'sli' : 'off');
            if (recording) lights.displayLink(display.link());
            const current = mode === 'sli' ? sli : mode === 'dass' ? dass : null;
            const shared = display.displaySnapshot();
            if (!shared || !shared.connected || !localRoadAllowed()) ahead.clear();
            // Avoid repeatedly opening proxies for short gaps. Explicit BMW
            // steering data always takes back the whole indicator at once.
            if (!autoWheel || (shared && shared.value)) missingWheelSince = null;
            else {
                const now = nav.mono();
                if (missingWheelSince === null || now < missingWheelSince) missingWheelSince = now;
                if (now - missingWheelSince >= Lateral.TTL) assist = 'split';
            }
            const wheel = lateral.sync(assist, shared);
            const diagnose = liveSport && info === 'report';
            const fallback = limDass.sync(diagnose || (bar !== 'legacy' && (top || (liveSport && info === 'panel'))));
            const request = limDass.request();
            if (liveSport && request) cockpit.observeDass(request);
            const displayAge = nav.mono() - cockpit.at;
            const recent = shared && shared.connected && cockpit.value && displayAge >= 0 && displayAge < STALE_MS;
            const picked = sportSources.pick(top ? bar : null, shared, lateral, wheel, fallback, {
                diagnose, hasLdm: !!(recent && cockpit.hasLdm),
                dassSample: !!(limDass.session && limDass.session.sample && limDass.status() !== 'stale')
            }, autoWheel, comparing && liveSport);
            const symbol = picked.symbol;
            const view = cockpit.view(shared && shared.connected, settings.get('setSpeedScale'), symbol, picked.lim);
            if (view && picked.direct) {
                // In direct mode neither cruise state nor the set speed from
                // DisplayDataServer2 may be attached to a different source.
                view.mode = picked.lim && picked.lim.mode;
                view.state = picked.lim && picked.lim.state;
                view.speed = view.speedTone = view.bars = view.target = null;
                view.arrowLeft = view.arrowRight = null;
            }
            if (liveSport && metric()) {
                const primary = recent && cockpit.value;
                const allow = bar !== 'legacy' && (bar === 'dass' || !primary || !cockpit.hasLdm ||
                    (primary.mode === 'LIM' && fallback && primary.state === fallback.state && cockpit.compatibleUnits));
                const snapshot = sportSources.legacy.displaySnapshot();
                const old = snapshot && snapshot.value;
                // The exact BMW 1 snapshot must have won arbitration. A DASS
                // withdrawal or warning cannot revive an earlier HUD number.
                const hud = old && old.lim && picked.lim === old.lim ? old : null;
                limCheck.observe(bar !== 'dass' && bar !== 'legacy' && primary,
                    allow && request, fallback, diagnose && settings.get('msportBar') !== 'dass' ? old : hud);
                if (hud) LimCheck.hudSpeed(view, hud, settings.get('hudLimScale'), true);
                else if (allow) LimCheck.fallbackSpeed(view, fallback, picked.direct, bar, limDass,
                    settings.get('dassLimScale'), true);
            }
            if (theme) {
                theme.setLateral(symbol);
                theme.setCockpit(view);
                const now = nav.mono(), fresh = (at, ttl) => now >= at && now - at < ttl;
                theme.setEngineNumbers(active && !car.demoActive && settings.get('engineNumbers') === 'on',
                    fresh(st.oilAt, 15000) ? st.oil : null,
                    car.rpmSample && st.rpmSample === car.rpmSample && fresh(st.rpmAt, 2000) ? car.rpmSample.value : null);
            }
            if (cameraProvider && cameraProvider.available) providerSeen = true;
            if (mode !== 'on' || (cameraProvider && (cameraProvider.error ||
                (providerSeen && cameraProvider.available === false)))) limits.hide();
            if (theme) {
                const old = theme.cameraLimit;
                theme.setCameraLimit(mode === 'on' ? limits.read(nav.mono()) : current, mode);
                if (mode === 'on' && theme.cameraLimit && theme.cameraLimit !== old) signStats.shown++;
            }
        }
        function cameraStatus() {
            const ru = lang() === 'ru';
            const mode = settings.get('cameraLimit');
            if (!mode || mode === 'off') return '';
            if (!metric()) return ru ? 'Знаки BMW · нужны км/ч' : 'BMW signs · km/h only';
            if (mode === 'dass' || mode === 'sli') return (mode === 'sli' ? display : bmw).status(ru) ||
                'BMW ' + mode.toUpperCase() + (ru ? ' · ожидание приборки' : ' · waiting for cluster');
            if (cameraProvider && cameraProvider.error) return ru ? 'Знаки BMW · нет сигнала' : 'BMW signs · unavailable';
            return (ru ? 'BMW · событий ' : 'BMW · events ') + signStats.events +
                (ru ? ' · с лимитом ' : ' · limits ') + signStats.speed + (ru ? ' · показано ' : ' · shown ') + signStats.shown;
        }
        function cameraSync() {
            const want = tel.on || signsOn() || limitsOn();
            refreshLimit(st.drive);
            if (want && !camSub) {
                const watching = Promise.resolve().then(() => ctx.signals.watch(CAMERA_SIGNS, '1', {
                    TrafficSignRecognitionFrontCamera: (v) => {
                        if (watching !== camSub) return;
                        if (limitsOn()) {
                            signStats.events++;
                            if (v && Array.isArray(v.trafficSign) && v.trafficSign.some((s) => s && s.type === 'SPEED_LIMIT')) signStats.speed++;
                            limits.feed(v, nav.mono());
                            refreshLimit(st.drive);
                        }
                        tel.camera(v, st.speed);
                        const sk = signsOn() ? signs.feed(v, Date.now()) : null;
                        if (sk) { log.info('sign shown: ' + sk + (st.speed == null ? '' : ' (speed ' + Math.round(st.speed) + ')')); if (theme) theme.showSign(sk); }
                        // every event with a limit (or its end), short, with each sign's position; other types once
                        const brief = L.signsBrief(v), n = L.limitOf(v);
                        if (n !== undefined || /LIMIT|WITHDRAWAL/.test(brief)) log.info('camera: ' + brief.slice(0, 600) + '  (speed ' + (st.speed == null ? '-' : Math.round(st.speed)) + ')');
                        else L.signTypesOf(v).forEach((t) => { if (!camTypes[t]) { camTypes[t] = true; log.info('camera: new sign ' + brief.slice(0, 300)); } });
                    },
                }, log)).catch((e) => { log.warn('camera: ' + e); return { error: true }; });
                camSub = watching;
                watching.then((r) => { if (camSub === watching) cameraProvider = r; });
            } else if (!want && camSub) {
                camSub.then((r) => r && r.shutdown && r.shutdown()).catch(() => {});
                camSub = null;
                providerSeen = false;
                cameraProvider = null;
            }
        }

        bcSync();
        cameraSync();

        // 0.13.0: the VIN and the control units, once, 30 s after the start (read-only diagnostics); the outbox every minute
        let carTimer = null;
        function telSync() {
            if (!tel.on) { clearTimeout(carTimer); carTimer = null; return; }
            if (tel.car || carTimer) return;
            carTimer = setTimeout(() => {
                Promise.resolve().then(async () => {
                    const { ReadOnlyDiag } = require('./kit/readonly-diag');
                    const link = new ReadOnlyDiag(ctx.signals, raw);
                    await link.init();
                    await tel.readCar(link);
                }).catch((e) => log.warn('telemetry: diagnostics: ' + (e && e.message || e)));
            }, 30000);
            if (carTimer.unref) carTimer.unref();
        }
        let lastConsent = consent();
        telSync();
        const telTimer = setInterval(() => { try { tel.flush(false); } catch (e) { raw.warn('telemetry: ' + e); } }, 60000);
        if (telTimer.unref) telTimer.unref();
        process.on('exit', () => { try { tel.flush(true); } catch (e) { /* exiting anyway */ } });
        function consentChanged() {
            const c = consent();
            if (c === lastConsent) return;
            lastConsent = c;
            raw.info('data sharing: ' + c);
            if (c !== 'on') tel.forget();
            telSync(); cameraSync(); labels();
        }

        /** The driver's answer to the data sharing question. */
        function answer(c) { settings.set('telemetry', c, 'user'); consentChanged(); }

        /** 0.13.0: the question, at the first start (Figma 121:2, in English): what is sent and what never is. */
        function consentPage(cv, t) {
            const txt = t.text || '#ffffff', dim = t.dim || '#8a96a8';
            cv.text(tr('Help improve Cluster Threeads'), 60, 66, 42, txt, { literal: true, font: 'bold' });
            cv.text(tr('With your OK, the theme sends to its developer:'), 60, 116, 26, dim, { literal: true });
            ['the car\'s VIN and its control units (model, engine, software versions)',
                'traffic signs read by the camera, with their position relative to the car (no GPS)',
                'map and theme problems, with the app\'s log'].forEach((s, i) => cv.text('+  ' + tr(s), 80, 160 + i * 38, 26, txt, { literal: true }));
            cv.text(tr('Never sent:'), 60, 290, 26, dim, { literal: true });
            ['your location or destinations', 'music, radio, contacts', 'camera images'].forEach((s, i) => cv.text('-  ' + tr(s), 80, 330 + i * 34, 24, dim, { literal: true }));
            cv.text(tr('You can change it any time: Settings > Data sharing. The theme works either way.'), 60, 450, 22, dim, { literal: true });
            const B = [{ x: 960, label: 'Yes, share', c: 'on', fill: '#2f7de1' }, { x: 1260, label: 'No', c: 'off', fill: '#3a4250' }];
            B.forEach((b) => {
                if (cv.roundRect) cv.roundRect(b.x, 470, 280, 64, 32, b.fill);
                cv.text(tr(b.label), b.x + 140, 512, 28, '#ffffff', { literal: true, align: 'center' });
                if (cv.target) cv.target(b.x, 470, 280, 64, () => answer(b.c), 'consent-' + b.c, 32);
            });
        }

        /** 0.16.0: the reports waiting and what the sender tool last said (its telemetry/sender.json). */
        function senderLine() {
            const n = tel.outboxCount(), s = tel.senderStatus();
            // the unit's clock zone may not be the car's: how long ago, not the time
            const ago = (ms) => Math.max(0, Math.round((Date.now() - ms) / 60000)) + tr(' min ago');
            const last = s && s.last ? (s.last.status ? tr(s.last.status) : String(s.last.error || '').slice(0, 30)) + (s.last.at ? ' ' + ago(s.last.at) : '') : '';
            const tool = !s ? tr('sender: none') : s.stale ? tr('sender: not running') : tr('sender: ') + tr(String(s.state || '?')).slice(0, 24) + (s.sent ? tr(', sent ') + s.sent : '') + (last ? tr(', last ') + last : '');
            return tr('waiting ') + n + '   ' + readable(tool);
        }

        function line(cv, t, y, label, value, color, size) {
            cv.text(label, 60, y, 34, t.dim || '#8a96a8', { literal: true });
            cv.text(value, 520, y, size || 34, color || t.text || '#ffffff', { literal: true });
        }

        async function render() {
            if (!screen) return;
            const t = screen.theme();
            const cv = screen.canvas(W, H).clear(t.bg);
            const ok = '#45c46b', warn = '#e5b83a', bad = '#e5534b';
            if (consent() === 'ask') { consentPage(cv, t); await ui.image('MAIN_GFX', cv); return; }
            const selected = style();
            const heading = MapControls.extraName(selected) || (selected === 'msport' ? 'M Sport' : tr(selected === 'classic' ? 'Classic' : 'Cluster theme'));
            cv.text(heading, 60, 70, 48, t.text || '#ffffff', { literal: true, font: 'bold' });
            const showRoad = lang() === 'ru';
            const gpsMode = showRoad && roadAlerts.sources(roadMode()).gps;
            const cam = gpsMode ? roadState() : cameraStatus(), assist = sportSources.status(lang() === 'ru') || lateral.status(lang() === 'ru');
            const detail = (msg, y) => cv.text(msg, W * 0.59, y, 25, t.dim || '#8a96a8', { literal: true, align: 'center' });
            if (cam) detail(cam, assist ? 45 : 67);
            if (assist) detail(assist, cam ? 80 : 67);
            cv.text(tr(st.on ? 'ON' : 'OFF'), W - 60, 70, 44, st.on ? ok : t.dim || '#8a96a8', { literal: true, font: 'bold', align: 'right' });
            const sock = (() => { try { return fs.existsSync(SOCKET); } catch (e) { return false; } })();
            line(cv, t, 140, 'cluster-render', !sock ? tr('missing (install Maps on cluster)') : !st.on ? tr('found') : st.ready ?
                tr('connected') + (st.texts ? '' : tr(', NO text (card hidden)')) + (st.cuts ? '' : tr(', NO cutout')) : tr('connecting...'),
            !sock ? bad : st.on && st.ready && st.texts && st.cuts ? ok : warn);
            if (syncMapButton) syncMapButton();
            if (MapControls.withoutMap(selected, settings)) {
                line(cv, t, 195, tr('Map'), lang() === 'ru' ? 'Тема без карты' : tr('off'));
            } else if (mapRecovery && lang() === 'ru' && !car.demoActive && settings.get('demo') !== 'on') {
                const state = mapRecovery.status(!ui.isVisible || ui.isVisible('MAIN'));
                // Leave the right-hand 600 px to Check Control.
                const size = cv.textWidth && cv.textWidth(state, 34, { literal: true }) <= 400 ? 34 : 24;
                line(cv, t, 195, tr('Map'), state, theme.open && mapRecovery.source === 'showing' ? ok : warn, size);
            } else line(cv, t, 195, tr('Map'), st.on ? tr(st.map) || tr('waiting for Maps on cluster') : '-', st.map === 'in panel' ? ok : warn);
            line(cv, t, 250, tr('Loop guard'), st.quarantine ? tr('STOPPED BY SERVICE: ') + st.quarantine.slice(0, 60) : tr('ok'), st.quarantine ? bad : ok);
            // 0.15.0: the install id's first 8 characters, to ask for this install's data to be deleted (README, Data)
            const tid = tel.on ? tel.id() : tel.savedId();
            cv.text(tr('Data sharing: ') + tr(tel.on ? 'on' : 'off') + (tid ? '   id ' + tid.slice(0, 8) : '') + (tel.on ? '   ' + senderLine() : ''),
                W - 60, 250, 26, t.dim || '#8a96a8', { literal: true, align: 'right' });
            line(cv, t, 305, tr('Speed / rpm'), (st.speed == null ? '--' : Math.round(st.speed) + ' ' + tr('km/h')) + '   ' + (st.rpm == null ? '--' : Math.round(st.rpm) + ' ' + tr('rpm')));
            let guidance = readable(tr(st.card)).slice(0, 60);
            if (showRoad && !gpsMode) {
                const hint = !roadAlerts.sources(roadMode()).enabled ?
                    'Камеры и светофоры выключены' : 'База SpeedCAM выключена';
                cv.text(hint, W - 60, 360, 25, warn, { literal: true, align: 'right' });
                // Keep the guidance to the left of the mode hint.
                const fits = s => cv.textWidth ? cv.textWidth(s, 34, { literal: true }) <= 585 : s.length <= 27;
                if (!fits(guidance)) {
                    while (guidance.length && !fits(guidance + '…')) guidance = guidance.slice(0, -1);
                    guidance += '…';
                }
            }
            line(cv, t, 360, tr('Guidance'), guidance);
            const musicStatus = theme && theme.msport && lang() === 'ru' ?
                Audio.status(theme, media.source, st.media, frontTrack, directPlayer) :
                tr('cover: ') + (st.cover ? readable(st.cover).slice(0, 60) : st.media && st.media.show ? tr('looking') : tr('nothing playing'));
            cv.text(musicStatus, W - 60, 140, 26, t.dim || '#8a96a8', { literal: true, align: 'right' });
            const ccWhy = st.cc.gone ? tr('not on this unit: ') + st.cc.gone : st.cc.err ? st.cc.err : tr('list -  names ') + (st.cc.names ? 'ok' : '-') + tr('  new ') + (st.cc.fresh ? 'ok' : '-');
            const cc = tr('Check Control: ') + (st.ccSeen == null ? tr('no answer (') + readable(ccWhy).slice(0, 56) + ')' :
                ccw.active.size + tr(' active')) + (st.warnTxt ? ' - ' + readable(st.warnTxt).slice(0, 44) : '');
            const ccOpts = { literal: true, align: 'right' };
            const width = (s, px) => typeof cv.textWidth === 'function' ? cv.textWidth(s, px, ccOpts) : s.length * px * 0.55;
            const ccSize = width(cc, 26) > 600 ? 21 : 26;
            let shown = cc;
            while (shown.length && width(shown + (shown === cc ? '' : '…'), ccSize) > 600) shown = shown.slice(0, -1);
            cv.text(shown + (shown === cc ? '' : '…'), W - 60, 195, ccSize, st.warnTxt ? warn : t.dim || '#8a96a8', ccOpts);
            cv.text('HUD: ' + (st.hud ? readable(tr(st.hud)).slice(0, 48) : tr('off')), W - 60, 415, 26, st.hud ? t.text || '#ffffff' : t.dim || '#8a96a8', { literal: true, align: 'right' });
            line(cv, t, 415, tr('Destination (keys)'), st.destKeys ? readable(st.destKeys).slice(0, 24) : tr('nothing yet'));
            cv.text(tr('outside ') + (st.ext == null ? '--' : L.fmtTemp(st.ext).replace('°', '') + ' C') + tr('   oil ') + (st.oil == null ? '--' : Math.round(st.oil) + ' C'),
                W - 60, 305, 26, t.dim || '#8a96a8', { literal: true, align: 'right' });
            line(cv, t, 470, tr('Range / consumption'), (st.range == null ? '--' : Math.round(st.range) + ' ' + tr('km')) + (st.tank == null ? '' : ' (' + Math.round(st.tank) + '%)') + '   ' + (st.consAvg == null ? '--' : L.fmtCons(st.consAvg, null) + ' ' + tr('l/100 km')), null);
            const noTyres = st.tyreRaw && (!st.tyres || st.tyres.every((x) => x == null));
            cv.text(readable(st.consRaw).slice(0, 52), W - 60, 470, 26, t.dim || '#8a96a8', { literal: true, align: 'right' });
            cv.text('BC: ' + (!bcOn() ? tr('off') : tr(BC_NAMES[st.bc]) + ' (' + st.bcN + tr(' presses)')) +
                (noTyres ? tr('   tyres raw ') + readable(st.tyreRaw).slice(0, 24) + (st.targetRaw ? tr(' target ') + readable(st.targetRaw).slice(0, 24) : '')
                    : st.tyres ? '   ' + st.tyres.map((x) => (x == null ? '--' : x.toFixed(1))).join(' ') + ' ' + tr('bar') : '') +
                (bcOn() && flow.last ? tr('   instant ') + L.fmtInst(st.inst) : ''),
                W - 60, 525, 26, t.dim || '#8a96a8', { literal: true, align: 'right' });
            line(cv, t, 525, tr('Version'), (ctx.spec.version || '-') + (st.carPic ? '   ' + st.carPic : '') + (st.err ? tr('   error: ') + readable(st.err).slice(0, 50) : ''), st.err ? bad : null);
            await ui.image('MAIN_GFX', cv);
        }

        /** The app's screen opened: the status screen, the Start / Stop button. */
        function attach(c) {
            if (screen) return;
            screen = c; ui = c.ui;
            ui.onClick('BTN_TOGGLE', () => { if (consent() === 'ask') answer('on'); else if (theme) stopTheme(); else startTheme(); });
            syncMapButton = MapControls.attach(c, settings, {
                waitingForRoute: () => !!(mapRecovery && theme && !theme.videoPanel),
                waitingForPhone: () => st.phone !== true,
                allowed: () => !!(mapRecovery && stoppedSport() && mapRecovery.canRetry()),
                run: () => { mapRecovery.retry(); render(); }
            });
            NavReportUI.attach(c, reports, () => {
                const data = cockpit.report();
                if (theme && theme.msport && !car.demoActive && settings.get('demo') !== 'on') {
                    data.music = Audio.status(theme, media.source, st.media, frontTrack, directPlayer);
                    data.channels = limTrace.lines(display, limDass, sportSources.legacy);
                    if (metric() && (data.enabled || st.drive === false)) {
                        // Other sport themes also need a fresh zero when the car has
                        // stopped sending speed changes and the comparison is open.
                        if (theme.id8 !== 'f90') syncSportSpeed(false);
                        data.check = limCheck.choice();
                    }
                }
                return data;
            }, {
                read: () => lights.read(),
                road: () => !theme ? '' :
                    [roadState(), directions.cameraStatus(), ahead.status(), roadMap.status()].join('   '),
                roadInfo: () => !theme ? '' : roadState(),
                start: () => { if (!hudPanic) lights.start(); },
                stop: () => lights.stop(),
            });
            ui.onVisible((name, on) => {
                if (name !== 'MAIN') return;
                if (on) render();
                else if (mapRecovery) mapRecovery.clearSource();
            });
            c.loop('MAIN', 1, render);
            labels();
            render().catch((e) => log.warn('first frame: ' + e));
        }
        return { attach, startTheme, stopTheme, on: () => st.on };
}

mgu.run({
    background(bg) {
        const e = engine(bg);
        if (autoOn(bg.settings)) { bg.log.info('start with the car: on'); e.startTheme(); } else bg.log.info('start with the car: off');
        return e;
    },
    start(ctx) {
        // ctx.background: the engine from background() (null in safe mode; absent in the PC emulator)
        const e = ctx.background || engine(ctx);
        e.attach(ctx);
    },
});
