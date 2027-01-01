'use strict';

let graphics;
try { graphics = require('./kit/canvas'); } catch (e) { graphics = require('../../kit/runtime/canvas'); }

const green = '#6feca1', amber = '#ffc654', grey = '#becbda', white = '#f7fbff', dark = '#090f16';
const ink = { green, grey, red: '#ff625f', amber };
const boxes = {
    cruise: [1052, 148, 322, 68], next: [1378, 151, 82, 124],
    side: [1388, 80, 260, 48], ban: [1468, 317, 100, 100], bc: [1051, 224, 324, 318]
};
function text(c, s, x, y, em, color, weight) {
    c.text(s, x, y, em, color || white, { literal: true, font: weight || 'bold', align: 'center' });
}
// Rear profiles for ACC and BC. The small cars get a dark glasshouse and the
// same shoulder line as the main vehicle, without bright brake-light cues.
function trafficCar(c, x, y, w, tone) {
    const k=w/48;
    const poly=(ps,colour)=>c.fill(ps.map(p=>[x+p[0]*k,y+p[1]*k]),colour);
    const line=(ps,t,colour)=>c.stroke(ps.map(p=>[x+p[0]*k,y+p[1]*k]),t*k,colour);
    const shade=(col,a)=>graphics.mix(graphics.rgba(col),[9,17,27,255],a);
    const rim=graphics.mix(graphics.rgba(tone),[255,255,255,255],0.46);
    c.rampRect(x-25*k,y+10*k,50*k,6*k,3*k,[[0,0,0,0],[0,0,0,196],[0,0,0,229],[0,0,0,196],[0,0,0,0]]);
    for (const d of [-1,1]) {
        c.roundRect(x+(d*16.5-3.5)*k,y+4*k,7*k,10.5*k,1.5*k,'#080e15');
        c.roundRect(x+(d*21-3)*k,y-5*k,6*k,3*k,1.3*k,shade(tone,.34));
    }
    poly([[-21,7],[-21,-1],[-18,-5],[-14,-12],[-11,-13],[-5,-13.6],[5,-13.6],[11,-13],[14,-12],[18,-5],[21,-1],
        [21,7],[19,10],[15,11],[-15,11],[-19,10]],tone);
    poly([[-16,-3.6],[-12.5,-10],[-9,-11],[9,-11],[12.5,-10],[16,-3.6],[11,-3],[-11,-3]],'#142332');
    poly([[-14,-4],[-11,-9.6],[9,-9.6],[-7,-4]],'#374b5e');
    line([[-13,-11.5],[-7,-12.4],[8,-12.4],[12,-11.7]],1,rim);
    c.rampRect(x-20.7*k,y-2*k,41.4*k,11*k,2.4*k,[shade(tone,.42),tone,rim,tone,shade(tone,.42)]);
    poly([[-20,6],[-9,7],[9,7],[20,6],[18,10],[14,11],[-14,11],[-18,10]],shade(tone,.75));
    for (const d of [-1,1]) {
        poly([[d*21,-1.7],[d*5,-1.2],[d*8,2.2],[d*17,2.4],[d*21,1]],shade(tone,.8));
        line([[d*19,-.4],[d*16,.5],[d*9,.5]],1.3,rim);
        line([[d*18,8],[d*12,8.5]],1,tone);
    }
    c.roundRect(x-4*k,y+3*k,8*k,2.4*k,.6*k,shade(tone,.65));
    line([[-16,11],[16,11]],1.1,tone);
}
function cruise(c, v, ru) {
    const alarm = v.state === 'takeover' || v.state === 'warning';
    const tone = alarm ? amber : v.state === 'active' ? green : grey;
    c.card(0,0,322,68,9,[[0,[14,24,36,244]],[1,[3,9,16,243]]]);
    c.rampRect(10,0,302,1.5,0,['#19222e','#7c8da1','#19222e']);
    if (alarm) {
        text(c, v.mode + '  !', 54, 45, 28, tone);
        const msg = v.state === 'takeover' ? (ru ? 'Возьмите управление' : 'Take control') :
            (ru ? 'Предупреждение' : 'Warning');
        text(c, msg, 202, 42, 21, tone);
        c.rampRect(10,64,302,3,1,['#362714',amber,'#362714']);
        return;
    }
    const names = ru ? {select:'Выбор', active:'Активен', standby:'Ожидание', override:'Вмешательство', go:'Запрос старта', brake:'Торможение'} :
        {select:'Selection', active:'Active', standby:'Standby', override:'Override', go:'Start request', brake:'Braking'};
    if (v.mode === 'LIM') {
        const x = v.speed ? 75 : 161;
        text(c, v.mode, x, 33, 32, tone);
        text(c, names[v.state] || '', x, 56, 20, grey, 'label');
        if (v.speed) {
            c.line(144,12,144,56,1,'#34414e');
            text(c, String(v.speed), 207, 50, 46, ink[v.speedTone]);
            text(c, ru ? 'км/ч' : 'km/h', 278, 48, 21, grey, 'label');
        }
        return;
    }
    text(c, v.mode, 61, 32, 29, tone);
    text(c, names[v.state] || '', 61, 55, 18, grey, 'label');
    if (v.speed) {
        c.line(114,15,114,52,1,'#34414e');
        text(c, String(v.speed), 160, 38, 36, ink[v.speedTone]);
        text(c, ru ? 'км/ч' : 'km/h', 160, 56, 17, grey, 'label');
    }
    if (v.target === true) trafficCar(c, 232, 34, 50, tone);
    if (v.bars) {
        for (let i = 0; i < 4; i++) {
            const w = 17 - i * 2.8, y = 52 - i * 11;
            c.quad([[284-w,y],[286-w,y-5],[288+w,y-5],[290+w,y]], i < v.bars ? tone : '#334354');
        }
    }
}
function future(c, v, ru) {
    c.rampRect(0,0,82,124,5,[[6,13,22,125],[6,13,22,214],[6,13,22,125]]);
    text(c,ru?'через':'in',41,20,19,'#cfdae8','label');
    text(c,v.metres+(ru?' м':' m'),41,46,v.metres>=1000?20:23);
    c.circle(41,85,32,'#df2324');
    c.circle(41,85,26,white);
    text(c,String(v.limit),41,96,v.limit>=100?26:32,dark);
}
function triangle(c, x, y) {
    c.stroke([[x-17,y+14],[x,y-16],[x+17,y+14],[x-17,y+14]],3,amber);
    c.line(x,y-4,x,y+3,3,amber);
    c.circle(x,y+9,1.7,amber);
}
function sides(c, v) {
    for (const dir of [-1, 1]) {
        const warning = dir === -1 ? v.left : v.right;
        const arrow = dir === -1 ? v.arrowLeft : v.arrowRight;
        if (!warning && !arrow) continue;
        const x = 130 + dir * 100;
        for (let j=0;j<4;j++) c.circle(x,24,24-j*2,[4,10,18,40]);
        if (warning) triangle(c,x,24);
        else {
            const a = ink[arrow];
            c.line(x-dir*15,24,x+dir*14,24,3.8,a);
            c.stroke([[x+dir*2,12],[x+dir*14,24],[x+dir*2,36]],3.8,a);
        }
    }
}
// Match the high-contrast red and black pictograms on a no-overtaking sign.
// Keep the window open at 100 px and the tyres distinct from the bumper.
function passing(c) {
    c.circle(50,50,49,'#ffffff');
    c.arc(50,50,40,49,0,360,'#db231e');
    for (const dir of [-1,1]) {
        const x=50+dir*17.6, y=50, ink=dir<0?'#da201e':'#101418';
        const shape=(pts,col)=>c.fill(pts.map(p=>[x+p[0],y+p[1]]),col);
        for (const d of [-1,1]) c.roundRect(x+d*10.8-3.1,y+4,6.2,9,1.3,ink);
        shape([[-15,6],[-15,-1],[-14.5,-2.5],[-13,-4],[-10.6,-10.7],[-9.6,-12.1],[-7.5,-12.7],
            [-3,-13.1],[3,-13.1],[7.5,-12.7],[9.6,-12.1],[10.6,-10.7],[13,-4],[14.5,-2.5],
            [15,-1],[15,6],[14.6,7.3],[13,8.5],[-13,8.5],[-14.6,7.3]],ink);
        shape([[-10.7,-3.6],[-8.7,-9.6],[-7.6,-10.3],[-3,-10.6],[3,-10.6],[7.6,-10.3],
            [8.7,-9.6],[10.7,-3.6]],'#ffffff');
    }
}
function noPassSign(d) {
    const c=new graphics.ScaledCanvas(100,100,d/100);
    c.clear([0,0,0,0]);
    passing(c);
    return Buffer.from(c.canvas.d.buffer,c.canvas.d.byteOffset,c.canvas.d.length);
}

// Main vehicle. Broad surfaces and a continuous roofline stay legible in
// the 324 px card. The running lights are decorative, never brake status.
function vehicle(c,x,y) {
    const both=(half)=>half.concat(half.slice(1,-1).reverse().map(p=>[-p[0],p[1]]));
    const at=pts=>pts.map(p=>[x+p[0],y+p[1]]);
    const band=(half,col)=>c.fill(at(both(half)),col);
    const line=(pts,w,col)=>c.stroke(at(pts),w,col);
    const across=(half,w,col)=>line(half.slice(1).reverse().map(p=>[-p[0],p[1]]).concat(half),w,col);
    c.rampRect(x-76,y+23,152,17,8,[[0,0,0,0],[0,0,0,190],[0,0,0,250],[0,0,0,190],[0,0,0,0]]);
    for (const d of [-1,1]) {
        c.roundRect(x+d*44-8.5,y+5,17,29,4,'#05080c');
        c.roundRect(x+d*55-7,y-14,14,7,3.2,'#192330');
        c.rampRect(x+d*55-7,y-14,14,3.5,1.7,['#688094','#cedbe4','#4a6074']);
    }
    band([[0,-40],[19,-39.5],[30,-38],[35,-36],[38,-33],[46,-15],[53,-10],[56,-5],[56,12],[53,23],[48,27],[36,30],[0,30]],'#455769');
    band([[0,-39.6],[27,-38],[34,-36],[38,-32],[46,-14],[54,-8],[55,2],[0,2]],'#a8b8c6');
    band([[0,-37],[29,-36],[34,-34],[37,-29],[44,-11],[40,-9],[0,-9]],'#08111e');
    band([[0,-34],[28,-33.5],[32,-31.5],[35,-27],[40,-13],[28,-12],[0,-12]],'#16293d');
    c.fill(at([[-39,-13],[-33,-30],[-29,-33],[30,-33],[-23,-13]]),'#263e54');
    c.fill(at([[-39,-13],[-33,-30],[-29,-33],[2,-33],[-32,-13]]),'#304b62');
    across([[0,-39],[22,-38.5],[30,-37.4],[34,-36]],1.3,'#ecf6fa');
    c.rampRect(x-35,y-37,70,3,1.5,['#536579','#afbdcc','#dae5ec','#7a8ea3','#39465a']);
    c.roundRect(x-17,y-34,34,1.25,.6,'#742329');
    across([[0,-13],[7,-13.7],[17,-14]],1.4,'#070d14');
    c.rampRect(x-55.4,y-8,110.8,29,6,['#344353','#70869d','#c2d0dd','#dae4ed','#a6b8c8','#6b7d93','#2b3c50']);
    across([[0,-9],[29,-9.4],[45,-10.7],[51,-9]],1.45,'#e1ebf3');
    band([[0,1.5],[25,1.5],[22,4],[18,11],[0,11]],'#76899f');
    band([[0,3.5],[19.5,3.5],[16,10.3],[0,10.3]],'#445569');
    c.roundRect(x-12,y+4.4,24,5.2,.65,'#d7e1eb');
    c.circle(x,y-4,2.95,'#192a39');
    c.circle(x,y-4,1.52,'#93b7d7');
    band([[0,15],[26,14.7],[49,12],[55,9],[53,21],[48,26],[28,29],[0,29]],'#263344');
    across([[0,14.5],[26,14.3],[46,12],[53,9]],1.1,'#d2dee9');
    band([[0,20],[19,19],[38,16],[50,17],[48,24],[29,27],[0,27]],'#0c1620');
    across([[0,27],[17,27],[24,26],[29,24]],1.15,'#556a80');
    for(const d of [-1,1]){
        const side=pts=>pts.map(p=>[p[0]*d,p[1]]);
        c.fill(at(side([[54,-9],[44,-9],[19,-7],[13,-4],[20,-1],[41,.5],[53,3],[55,-2]])),'#2c1622');
        line(side([[52,-7],[47,-7],[23,-5],[18,-4]]),2.3,'#ee2636');
        line(side([[52,-6],[49,-2],[42,-2],[27,-3]]),2.1,'#ff3342');
        line(side([[50,-7.2],[32,-6.1]]),.85,'#ffb3ab');
        line(side([[51,3],[50,7],[44,9],[34,10]]),1,'#4c6076');
        line(side([[48,14],[36,16]]),1.7,'#c71f2c');
        line(side([[45,19],[32,20],[29,24],[41,24],[45,22],[45,19]]),1.4,'#b2c2d1');
    }
}

// Lane membership, never an estimate of vehicle range or a clear-lane signal.
function road(c,v,ru) {
    const l=v.lateral || {}, alert=l.hands || l.wheel==='amber' || l.wheel==='red';
    c.gradientRect(1,44,322,186,[[0,'#0e1926'],[0.17,'#24374d'],[0.5,'#182633'],[1,'#0b111a']]);
    c.rampRect(2,75,320,1.3,0,['#192b3f','#aac3d7','#192b3f']);
    c.quad([[146,77],[178,77],[269,229],[55,229]],[73,94,115,95]);
    for (const dir of [-1,1]) {
        const b=dir<0?l.left:l.right;
        const x=y=>162+dir*(15+(y-77)*0.61);
        if (b) {
            const col=alert?grey:ink[b.tone]||white;
            if (b.tone==='green' && !alert)
                c.quad([[x(81),81],[x(81)-dir*3,81],[x(228)-dir*24,228],[x(228),228]],[36,205,147,36]);
            for (let n=0;n<4;n++) {
                const y=80+9*n*n, y2=Math.min(228,80+9*(n+1)*(n+1)), end=b.dashed?y+(y2-y)*0.64:y2;
                const line=(yy)=>dir*(0.6+(yy-80)*0.014);
                c.quad([[x(y)-line(y),y],[x(y)+line(y),y],[x(end)+line(end),end],[x(end)-line(end),end]],col);
            }
        }
        const warning=dir<0?v.left:v.right, adjacent=dir<0?v.nearLeft:v.nearRight;
        if (adjacent) trafficCar(c,162+dir*94,124,48,'#a9bacc');
        if (warning) triangle(c,162+dir*127,168);
    }
    if (v.target===true) {
        trafficCar(c,162,99,42,v.state==='active'?green:grey);
        c.line(143,116,181,116,1.5,v.state==='active'?green:grey);
    } else if (!l.wheel && !l.left && !l.right && !v.left && !v.right && !v.nearLeft && !v.nearRight) {
        text(c,ru?'Нет данных':'No data',162,113,22,grey,'label');
    }
    vehicle(c,162,177);
}
function pdc(c,p,ru) {
    vehicle(c,162,138);
    const label=(title,count,y)=>{
        text(c,title,104,y,20,grey,'label');
        text(c,count===8?'8 / 8':'–',223,y,22,white);
    };
    label(ru?'Передние':'Front',p.front,80);
    label(ru?'Задние':'Rear',p.rear,209);
}
function overview(c,v,ru) {
    c.card(0,0,324,318,15,[[0,'#111f2e'],[0.18,'#0c141f'],[1,'#090e15']]);
    if (v.parking) pdc(c,v.parking,ru);
    else road(c,v,ru);
    text(c,v.parking?(ru?'PDC    ·    Каналы':'PDC    ·    Channels'):(ru?'Ассистенты BMW':'BMW assistance'),162,33,25,white,'label');
    c.rampRect(16,230,292,1.5,0,['#111b29','#7692aa','#111b29']);
    text(c,ru?'Ремни':'Belts',65,266,21,grey,'label');
    text(c,v.parking?(ru?'PDC включён':'PDC active'):'PDC  –',82,294,19,v.parking?white:grey,'label');
    if (v.belts) {
        [[203,256],[251,256],[179,290],[227,290],[275,290]].forEach((pt,i)=>{
            const status=v.belts[i],x=pt[0],y=pt[1];
            if (!status || status==='empty') {
                text(c,status?'·':'–',x,y+6,21,grey);
                return;
            }
            const tone=status==='open'?'#ff685b':'#c3d1dc';
            c.roundRect(x-5,y-12,10,5,2,tone);
            c.strokeRoundRect(x-10,y-5,20,16,5,2,tone);
            if (status==='latched') c.line(x-7,y+9,x+8,y-4,2,tone);
            else { c.line(x,y-1,x,y+3,2,tone);c.circle(x,y+7,1,tone); }
        });
    } else text(c,'–',227,278,25,grey);
    c.strokeRoundRect(1,1,322,316,14,1.5,'#526176');
}
const draw = { cruise, next: future, side: sides, bc: overview, ban: passing };
function pixels(key, value, ru) {
    const box = boxes[key];
    const c = new graphics.ScaledCanvas(box[2], box[3], 2);
    c.clear([0, 0, 0, 0]);
    draw[key](c, value, ru);
    const d = c.canvas.d;
    return Buffer.from(d.buffer, d.byteOffset, d.length);
}

module.exports = { boxes, pixels, noPassSign };
