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
function car(c, x, y, scale, tone, glass) {
    const poly = (pts, col) => c.fill(pts.map(p => [x + p[0] * scale, y + p[1] * scale]), col);
    poly([[-22,10],[-22,-2],[-19,-5],[-14,-13],[-10,-14],[10,-14],[14,-13],[19,-5],[22,-2],
        [22,13],[16,13],[15,9],[-15,9],[-16,13],[-22,13]], tone);
    poly([[-16,-4],[-12,-11],[12,-11],[16,-4]],glass);
    poly([[-20,-1],[-9,0],[-7,2],[-18,2]],glass);
    poly([[20,-1],[9,0],[7,2],[18,2]],glass);
    poly([[-6,4],[6,4],[7,6],[-7,6]],glass);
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
    const names = ru ? {active:'Активен', standby:'Ожидание', override:'Вмешательство', go:'Запрос старта', brake:'Торможение'} :
        {active:'Active', standby:'Standby', override:'Override', go:'Start request', brake:'Braking'};
    text(c, v.mode, 61, 32, 29, tone);
    text(c, names[v.state] || '', 61, 55, 18, grey, 'label');
    if (v.speed) {
        c.line(114,15,114,52,1,'#34414e');
        text(c, String(v.speed), 160, 38, 36, ink[v.speedTone]);
        text(c, ru ? 'км/ч' : 'km/h', 160, 56, 17, grey, 'label');
    }
    if (v.target === true) car(c, 232, 34, 0.94, tone, dark);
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
function passing(c) {
    c.circle(50,50,49,white);
    c.arc(50,50,40,49,0,360,'#db231e');
    car(c,33,51,0.68,'#d21b20',white);
    car(c,67,51,0.68,'#151921',white);
}

// Rear silhouette at the near end of the perspective guide.
function vehicle(c,x,y) {
    const panel=(pts,color)=>c.fill(pts.map(p=>[x+p[0],y+p[1]]),color);
    const line=(pts,w,color)=>c.stroke(pts.map(p=>[x+p[0],y+p[1]]),w,color);
    c.rampRect(x-68,y+22,136,18,9,[[0,0,0,0],[0,0,0,195],[0,0,0,250],[0,0,0,195],[0,0,0,0]]);
    for (const d of [-1,1]) {
        c.roundRect(x+d*43-8,y+5,16,28,4,'#05080d');
        c.roundRect(x+d*54-7,y-14,14,7,3,'#688094');
        c.roundRect(x+d*54-7,y-11,14,4,2,'#192330');
    }
    panel([[-54,12],[-53,-7],[-46,-14],[-37,-34],[-29,-37],[29,-37],[37,-34],[46,-14],[53,-7],[54,12],[50,24],[40,28],[-40,28],[-50,24]],'#8ea0b5');
    panel([[-45,-13],[-36,-33],[-31,-35],[31,-35],[36,-33],[45,-13],[36,-10],[-36,-10]],'#172537');
    panel([[-40,-14],[-33,-30],[33,-30],[39,-14],[27,-12],[-27,-12]],'#293e53');
    panel([[-40,-14],[-33,-30],[31,-30],[5,-23],[-22,-16]],'#364f65');
    c.rampRect(x-37,y-37,74,5,2,['#6d8698','#e7f0f8','#a6bace','#587285']);
    c.roundRect(x-22,y-33,44,1.6,0.75,'#773132');
    c.rampRect(x-53,y-9,106,26,4,['#43566b','#acbdcd','#cbd7e1','#899fb6','#35485b']);
    line([[-51,-8],[-36,-10],[36,-10],[51,-8]],1.5,'#e1eaf2');
    panel([[-26,2],[26,2],[19,13],[-19,13]],'#74879b');
    c.roundRect(x-13,y+4,26,6,1,'#d7e1ec');
    c.circle(x,y-4,3.1,'#162736');
    c.circle(x,y-4,1.5,'#89b9e8');
    panel([[-51,17],[-27,20],[27,20],[51,17],[46,26],[31,29],[-31,29],[-46,26]],'#1b2835');
    line([[-49,16],[-26,19],[26,19],[49,16]],1.5,'#d4e4ee');
    for (const d of [-1,1]) {
        panel([[d*53,-7],[d*21,-5],[d*16,-1],[d*39,1],[d*52,5]],'#631c26');
        line([[d*50,-4],[d*25,-3],[d*21,-1]],2.2,'#ff4245');
        line([[d*50,-5],[d*29,-4]],0.85,'#ffc2b3');
        line([[d*50,-3],[d*45,0],[d*37,0]],1.7,'#ff433b');
        line([[d*48,12],[d*37,14]],1.8,'#ca2535');
        c.strokeRoundRect(x+d*34-7,y+21,14,5,2,1.3,'#b3c2d0');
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
        if (adjacent) car(c,162+dir*94,124,0.87,'#a9bacc','#253849');
        if (warning) triangle(c,162+dir*127,168);
    }
    if (v.target===true) {
        car(c,162,100,0.81,v.state==='active'?green:grey,'#263448');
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

module.exports = { boxes, pixels };
