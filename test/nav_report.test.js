'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const app = '../apps/threeads_cluster/';
const { Session, capture, reason } = require(app + 'nav_report');
const W = require(app + 'nav_wire');
const rows = require('../kit/runtime/qrlog');
const nav = require(app + 'nav');
const { Theme } = require(app + 'theme');
const { FakeCR } = require(app + 'fake_cr');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-test-'));
const file = path.join(tmp, W.FILE);
const secret = 'PRIVATE-ADDRESS';
const cr = new FakeCR();
const theme = new Theme(cr, { lang: 'ru', timers: false, mapSize: 'native', now: () => 0 }).build();
const st = { ready: true, texts: true, cuts: true, viewKnown: true, card: secret, speed: 73, vin: secret };
let host = '', now = 0, wall = 0;
const session = new Session({ dataDir: tmp, sample: () => capture(st, theme, n.health(), n.routing(), true, false),
    endpoint: () => host, mono: () => now, now: () => wall });
const n = nav.start({}, null, { onMetric: (code) => session.metric(code) });
function check(label, what) { what(); console.log('ok ' + label); }
try {
    check('off by default and no remote action without a host', () => {
        n.tap('events','error',secret);
        assert.strictEqual(session.r, null);
        assert.strictEqual(session.start(true), false);
        assert.strictEqual(session.status().running, false);
        assert.strictEqual(session.start(false), true);
        assert.strictEqual(session.r.counts.queryFailed, 0);
        assert.strictEqual(session.start(true), false);
        assert.strictEqual(fs.readdirSync(tmp).length, 0);
    });
    check('separate CarPlay state, reply categories and actual turn draw path', () => {
        n.tap('carplay','projectedGuidanceActive',1);
        n.tap('guidance','guidingProvider','CAR_PLAY');
        n.tap('events','reply',{viewContent:[{eventsInView:[]}]});
        now += 1000;
        session.tick();
        assert.ok(session.status().reason.includes('пустой'));
        n.tap('events','reply',{viewContent:[{eventsInView:[{intersection:{direction:'RIGHT',
            description:{elements:[{text:secret}]}, formattedDistance:{distance:315,unit:4}}}]}]});
        const turn = n.view('route').show;
        assert.strictEqual(turn.road, secret);
        const card = theme.setTurn(turn, {travelS:100,distM:1234});
        st.turnSource = turn.src; st.hasDistance = !!card.dist; st.hasEta = !!card.eta;
        now += 1000; session.tick();
        assert.strictEqual(session.r.counts.shown,1);
        assert.strictEqual(session.r.counts.distance,1);
        assert.strictEqual(session.r.counts.queryDecoded,1);
        assert.strictEqual(session.r.current.source,'events');
        assert.strictEqual(session.r.current.w,session.r.current.srcW);
        assert.strictEqual(session.r.current.h,session.r.current.srcH);
        assert.ok(session.status().reason.includes('отрисовку'));
        assert.ok(!JSON.stringify(session.r).includes(secret));
    });
    check('retain last active route without navigation strings or metrics from arbitrary names', () => {
        n.tap('carplay','projectedGuidanceActive',false);
        session.metric(secret);
        session.metric('__proto__');
        theme.setTurn(null,null);
        now += 1000; session.tick();
        assert.strictEqual(session.r.current.route,false);
        assert.strictEqual(session.r.lastRoute.route,true);
        assert.ok(W.valid(session.r));
        assert.ok(!session.text().includes(secret));
        assert.ok(!JSON.stringify(session.r).match(/PRIVATE|vin|speed|street|address|latitude|CarPlay phone/i));
        assert.strictEqual(rows.plainPages(session.text(), 'large', 'Threeads NAV 0.22.20').length,1);
        assert.deepStrictEqual(fs.readdirSync(tmp),[]);
        session.stop();
        assert.ok(session.text().includes('route'));
    });
    check('strict boundary rejects unknown keys, invalid enums, missing fields and unsafe host strings', () => {
        const c = () => JSON.parse(JSON.stringify(session.r));
        for (const change of [r=>r.current.road=secret,r=>r.current.provider=secret,r=>r.code='bad',
            r=>r.lastRoute.cp=true,r=>r.counts.queryDecoded=-1,r=>r.counts.vin=secret,
            r=>r.current.w=5000,r=>r.sec=901,r=>delete r.current.shown,r=>r.build=secret]) {
            const r = c(); change(r); assert.strictEqual(W.valid(r),false);
        }
        for(const x of ['http://x.test','https://user@x.test','https://x.test:443','https://127.0.0.1','https://x.test?z=1','https://x.test/']) {
            assert.strictEqual(W.host(x+W.PATH),'');
        }
        assert.strictEqual(W.host('https://x.test'+W.PATH),'x.test');
    });
    check('single replaceable snapshot, remote opt-in only, session-bound receipts, cancel and expire', () => {
        host = 'n.example.org';
        const s = new Session({dataDir:tmp, sample:session.sample, endpoint:()=>host, mono:()=>now, now:()=>wall});
        assert.ok(s.start(true));
        const first = s.r.code;
        s.metric('queryFailed');
        assert.ok(W.valid(JSON.parse(fs.readFileSync(file,'utf8')).report));
        fs.writeFileSync(path.join(tmp,W.STATUS), JSON.stringify({code: first,sec:0,state:'ok'}));
        now += 3000; s.tick();
        assert.strictEqual(s.status().delivery, 'Доставлено');
        now += 12000; s.tick();
        assert.strictEqual(JSON.parse(fs.readFileSync(file,'utf8')).report.counts.queryFailed,1);
        s.stop();
        assert.ok(!fs.existsSync(file));
        assert.ok(s.start(true));
        assert.notStrictEqual(s.r.code, first);
        assert.strictEqual(s.r.counts.queryFailed,0);
        now += 900000; s.tick();
        assert.ok(!s.status().running && !fs.existsSync(file));
        assert.ok(s.start(true));
        wall += 900000; s.tick();
        assert.ok(!s.status().running && !fs.existsSync(file));
        assert.ok(s.start(true));
        host = 'changed.test';
        now += 15000; s.tick();
        assert.ok(!s.status().running && !fs.existsSync(file));
        assert.ok(!s.start(true));
    });
    check('video, text layer, disabled card and two phones remain distinct', () => {
        const s = session.r.current;
        for (const [k,v,str] of [['ready',false,'cluster-render'],['texts',false,'Слой'],['noCard',true,'выключен'],
            ['mismatch',true,'Два телефона'],['guard',true,'Защита'],['blocked',true,'Вид карты']]) {
            assert.ok(reason(Object.assign({},s,{[k]:v}),session.r.counts).includes(str),k);
        }
    });
} finally {
    n.stop(); session.stop(); theme.stop();
    fs.rmSync(tmp, {recursive:true,force:true});
}
