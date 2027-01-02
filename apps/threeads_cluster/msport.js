'use strict';
// M Sport. Fixed 1:1 video, independent from the adjustable Threeads viewport.
// The camera notch and the native BMW mode/gear aperture are never covered.
const Classic = require('./classic');
const Music = require('./sport_music');
const U = require('./units');
const S = require('./shaders');
const baked = require('./msport_art');
const zlib = require('zlib');
const sign = {x:1644,y:152,w:80,h:80};
// Centre the confirmed BMW speed limit under the full speed box, below
// even three digits and above the red trim. Camera observations stay right.
const limits = {bmw:{x:910,y:410}, camera:{x:1645,y:254}};
const assist = {x:224,y:77,w:152,h:47};
const boxes = {
    cruise:[385,77,222,47], next:[1742,149,66,100],
    side:[205,605,196,36], ban:[sign.x,sign.y,sign.w,sign.h], bc:[280,216,324,318]
};
function layout(base) {
    const v = Classic.layout(base), g = v.gauges.speed;
    v.name = 'M Sport';
    // BG_FS uses smoothstep(0, vig, ...). Keep edges distinct even without a visible vignette.
    v.map = {x:8,y:138,w:864,h:480,r:0,vig:0.5,crop:{src_x:168,src_y:0,src_w:864,src_h:480}};
    g.box = {x:788,y:249,w:320,h:136};
    g.num = {x:788,y:249,w:320,h:92,align:.5};
    g.label = {x:902,y:349,w:92,h:34,text:'km/h',align:'center',color:'#c3ddff'};
    g.idle = Object.assign({},g.idle,{x:813,y:288,w:270,em:37});
    v.clock = Object.assign({},v.clock,{right:734,y:74});
    v.temps.ext = Object.assign({},v.temps.ext,{right:1312,y:74});
    v.turn = {x:118,y:187,w:490,h:84};
    v.shade = {x:18,y:146,w:739,h:235,a:.9,withCard:true};
    v.bc.card.x=280; v.bc.card.y=216;
    v.bc.car.x-=518; v.bc.car.y-=33;
    return v;
}
function decode(key) {
    const a=baked[key];
    return {w:a[0],h:a[1],d:zlib.inflateSync(Buffer.from(a[2],'base64')),aspect:a[0]/13/a[1]};
}
function digitAtlas() { return decode('speed'); }
function gear(th,value) {
    const s=th.sport;
    if (!s) return;
    if (typeof value !== 'string' || !/^(?:[PNR]|D[1-8])$/.test(value)) value=null;
    if (value===s.gear) return;
    s.gear=value;
    const codes=[99,99,99,99];
    if (value) for(let i=0;i<value.length;i++) codes[i]='D12345678PRN-'.indexOf(value[i]);
    th.cr.uniform(s.gearRef,'u_text',codes);
    th.cr.uniform(s.gearRef,'u_fmt',[value?value.length:0,.5,s.gearAspect]);
}
// One program for the three parallel scales. A missing measurement is -1.
// The white line locates the measurement, including zero and the top stop.
const FS=`#version 100
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_rev;
uniform vec2 u_aux;
void main(){
    float rise=492.0-504.0*v_uv.y;
    float x=688.0*v_uv.x-14.0-0.56*rise;
    if(x<160.0){
        float edge=min(x,106.0-x);
        float delta=rise-u_rev.x*480.0;
        float cap=min(edge,min(rise,480.0-rise));
        float a=smoothstep(-1.0,1.0,cap)*(1.0-smoothstep(0.0,24.0,delta));
        float shine=1.0-smoothstep(1.0,42.0,abs(x-38.0));
        vec3 col=vec3(.69+.31*shine,.012+.06*shine,.109+.06*shine);
        if(x>83.0) col*=.67;
        float band=1.0-smoothstep(4.0,24.0,abs(delta));
        float lit=smoothstep(-6.0,-4.0,edge)*band;
        vec3 hot=mix(vec3(1.,.04,.16),vec3(1.,.99,1.),1.0-smoothstep(5.0,15.0,abs(delta)));
        gl_FragColor=vec4(mix(col,hot,band),max(a,lit)*u_rev.y);
    }else{
        float level=x<440.0?u_aux.x:u_aux.y;
        float xx=x<440.0?x-338.0:x-530.0;
        float rail=min(min(xx,24.0-xx),min(rise,192.0-rise));
        float mark=rise-level*192.0;
        float a=smoothstep(-1.,1.,rail)*(1.0-smoothstep(-.5,.5,mark));
        float tip=smoothstep(-6.,-4.,min(xx,24.0-xx))*(1.0-smoothstep(2.,3.,abs(mark)));
        vec3 cursor=x<440.0?vec3(.17,.70,1.):vec3(1.,.06,.15);
        gl_FragColor=vec4(mix(vec3(.94,.97,1.),cursor,tip),max(a,tip)*step(0.,level));
    }
}`;
// Same coordinates and transfer function in the desktop compositor.
function smooth(a,b,n) { const t=Math.max(0,Math.min(1,(n-a)/(b-a))); return t*t*(3-2*t); }
function sample(u) {
    return function(px,py) {
        const rise=492-py, x=px-14-.56*rise;
        if(x<160) {
            const edge=Math.min(x,106-x), d=rise-u.u_rev[0]*480;
            const a=smooth(-1,1,Math.min(edge,rise,480-rise))*(1-smooth(0,24,d));
            const shine=1-smooth(1,42,Math.abs(x-38)), k=x>83 ? .67 : 1;
            const b=1-smooth(4,24,Math.abs(d)), hot=1-smooth(5,15,Math.abs(d));
            return [(.69+.31*shine)*k*(1-b)+b,(.012+.06*shine)*k*(1-b)+(.04+.95*hot)*b,
                (.109+.06*shine)*k*(1-b)+(.16+.84*hot)*b,Math.max(a,smooth(-6,-4,edge)*b)*u.u_rev[1]];
        }
        const level=u.u_aux[x<440?0:1], xx=x<440?x-338:x-530;
        const rail=Math.min(xx,24-xx,rise,192-rise), d=rise-level*192;
        const tip=smooth(-6,-4,Math.min(xx,24-xx))*(1-smooth(2,3,Math.abs(d)));
        const alpha=level<0?0:Math.max(smooth(-1,1,rail)*(1-smooth(-.5,.5,d)),tip);
        return x<440?[.94-.77*tip,.97-.27*tip,1,alpha]:[.94+.06*tip,.97-.91*tip,1-.85*tip,alpha];
    };
}
// Display scale for oil temperature in degrees Celsius, not warning thresholds.
const oilScale = [50,105,160];
function oilLevel(value) { return (value-oilScale[0])/(oilScale[2]-oilScale[0]); }
function auxiliary(th,key,value) {
    const s=th.sport, oil=key==='rpm';
    const ok=Number.isFinite(value)&&(oil?value>=-40&&value<=200:value>=0&&value<=100);
    const normalized=ok?Math.max(0,Math.min(1,oil?oilLevel(value):value/100)):-1;
    if (s.aux[oil?0:1]===normalized) return;
    s.aux[oil?0:1]=normalized;
    th.cr.uniform(s.ref,'u_aux',s.aux.slice());
}
function send(th,n) {
    const value=n==null?null:Math.min(1,n/5000), s=th.sport;
    if(s.rev===value) return;
    s.rev=value;
    th.cr.uniform(s.ref,'u_rev',[value||0,value==null?0:1]);
}
function stopRpm(th) {
    const s=th.sport;
    if (!s) return;
    if (s.timer) clearTimeout(s.timer);
    if (s.anim) th.cr.stop(s.ref,s.anim);
    s.timer=s.anim=null;
    s.moving=false;
}
function rpmStep(th) {
    const s=th.sport, m=s.motion, now=th.rpmNow();
    if (!s.moving) return;
    if(now>=m.start+m.ms || now<m.start) {
        send(th,m.to); stopRpm(th);
    } else {
        if(!s.anim && !th.cr.blocked) send(th,Classic.rpmAt(m,now));
        if(th.timers) s.timer=setTimeout(()=>rpmStep(th),16);
    }
}
function setRpm(th,n) {
    const s=th.sport, cr=th.cr;
    const m=Classic.rpmPlan(s.motion,th.quarantine?null:n,th.rpmNow());
    if(m===s.motion) return;
    s.motion=m;
    if(!m.ms) { send(th,m.to); stopRpm(th); return; }
    if(s.timer) clearTimeout(s.timer);
    s.moving=true;
    if (th.timers && cr.ready && !cr.blocked && !s.local && cr.animate && cr.stop) {
        const steps=Math.ceil(m.ms/8), keys=[];
        for(let i=0;i<=steps;i++){
            const t=Math.round(m.ms*i/steps);
            keys.push([t,+(Classic.rpmAt(m,m.start+t)/5000).toFixed(6),1]);
        }
        send(th,m.from);
        const id=cr.animate(s.ref,{property:'uniform',name:'u_rev',anim:s.anim,keys});
        if(id) {
            s.anim=id;
            s.timer=setTimeout(()=>rpmStep(th),m.ms+24);
            return;
        }
        s.local=true;
    }
    if(s.anim) { send(th,m.from); stopRpm(th); s.moving=true; }
    rpmStep(th);
}

// One localized static plate, one small changing BC readout. Upload the
// latter only on changed displayed values and only while it is visible.
function label(th,c,text,cx,top,w,h,color) {
    const d=th.art.label(text,w,h,color||'#ffffff','center');
    c.blit({w,h,d},cx-w/2,top);
}
function trip(th) {
    const s=th.sport, b=th.bcState;
    if(!s || !b || !s.trip) return;
    if(s.mapVisible!==th.open) {
        th.cr.set(s.glass,{visible:!th.open});
        s.mapVisible=th.open;
    }
    const visible=!th.open && !th.bcCentered && !th.cardVis && !th.quarantine && th.ready!==false;
    // Keep fuel consumption and average speed legible when no video is hosted.
    const inset=!!(visible && (s.cameraKey || s.lightKey));
    if(inset!==!!s.inset) {
        th.cr.set(s.trip,inset ? {x:314,y:246,w:380,h:223} : {x:191,y:232,w:464,h:272});
        th.cr.set(s.cameraRef,{y:inset?278:403});
        s.inset=inset;
    }
    if(!visible) {
        if(s.tripShown) th.cr.set(s.trip,{visible:false});
        s.tripShown=false;
        return;
    }
    const u=th.u, ru=th.lang==='ru', c=U.inst(b.inst,u), avg=U.cons(b.cons,u);
    const ok=c && Number.isFinite(c.n) && c.n>=0;
    const num=x=>Number.isFinite(x)&&x>=0?x.toFixed(1):'–';
    const dist=x=>Number.isFinite(x)&&x>=0?String(Math.round(x)):'–';
    const unit=ru&&!u.gal?'л/100 км':u.gal?'mpg':'l/100 km';
    const instant=ok && c.u==='l/h' ? (ru?'л/ч':'l/h') : ok && c.u==='gal/h'?'gal/h':unit;
    const speed=ru && u.speed==='km/h'?'км/ч':u.speed;
    const strings=[ok?num(c.n):'–',instant,num(avg)+' '+unit,dist(U.speed(b.speed,u))+' '+speed];
    const key=strings.join('|');
    if(s.tripKey!==key) {
        const cv=new th.art.Canvas(464,272), muted='#9ec6ff';
        label(th,cv,ru?'Текущий расход':'Current consumption',232,5,424,33,'#c4ddff');
        label(th,cv,strings[0],185,54,208,69);
        label(th,cv,strings[1],348,84,138,29,muted);
        cv.roundRect(27,147,410,6,3,'#334d80');
        if(ok && c.n>0) cv.roundRect(27,147,Math.max(6,410*Math.min(1,c.n/(u.gal?60:instant===unit?20:5))),6,3,'#f4faff');
        label(th,cv,ru?'Средний расход':'Average use',116,186,225,24,muted);
        label(th,cv,ru?'Средняя скорость':'Average speed',345,186,226,24,muted);
        label(th,cv,strings[2],116,220,226,30);
        label(th,cv,strings[3],345,220,224,30);
        cv.roundRect(231,188,2,58,1,'#365aa4');
        th.cr.pixels(s.trip,null,Buffer.from(cv.d.buffer));
        s.tripKey=key;
    }
    if(!s.tripShown) th.cr.set(s.trip,{visible:true});
    s.tripShown=true;
}
function build(th) {
    const cr=th.cr, m=th.v.map, s=th.sport={aux:[-1,-1]};
    const glass=decode('glass'), plate=decode('plate');
    const bg=cr.image({target:'panel',klass:'content',z:1,x:m.x,y:m.y,w:m.w,h:m.h,iw:glass.w,ih:glass.h,sampling:'bilinear',fps:1});
    cr.pixels(bg,null,glass.d);
    s.glass=bg; s.mapVisible=false;
    // The full-resolution rim masks the video corners. It ends before the native BMW strip.
    const shell=decode('shell');
    const fascia=cr.image({target:'panel',klass:'content',z:2,x:0,y:134,w:shell.w*2,h:shell.h*2,
        iw:shell.w,ih:shell.h,sampling:'bilinear',fps:1});
    cr.pixels(fascia,null,shell.d);
    const cv=new th.art.Canvas(plate.w,plate.h);
    cv.d.set(plate.d);
    const tag=(txt,x,y,w,h,tone)=>label(th,cv,txt,x-1120,y-72,w,h,tone);
    const ru=th.lang==='ru';
    tag(ru?'об/мин × 1000':'RPM × 1000',1445,73,170,22,'#f7d8df');
    for(let i=0;i<3;i++) {
        const y=575-i*96, dx=i*53.76;
        tag(String(Math.round(U.temp(oilScale[i],th.u))),1443+dx,y,56,24,'#dee6f3');
        tag(['R','1/2','1/1'][i],1634+dx,y,56,24,i===0?'#ff5257':'#dee6f3');
    }
    tag('°'+th.u.temp,1472,350,42,23,'#d7e5fd');
    const rim=cr.image({target:'panel',klass:'content',z:2,x:1120,y:72,w:plate.w,h:plate.h,iw:plate.w,ih:plate.h,fps:1});
    cr.pixels(rim,null,Buffer.from(cv.d.buffer));
    s.ref=cr.effect({target:'panel',klass:'content',z:3,x:1136,y:96,w:688,h:504,fs:FS});
    cr.uniform(s.ref,'u_aux',s.aux.slice());
    send(th,null);
    cr.on('refused',(op,ref)=>{
        if(op!=='animate'||ref!==s.ref) return;
        s.local=true;
        if(!s.anim) return;
        stopRpm(th); s.moving=true; rpmStep(th);
    });
    const font=decode('gear');
    const asset=cr.asset({target:'panel',format:'r8',w:font.w,h:font.h,sampling:'bilinear'});
    cr.pixels(asset,null,font.d);
    s.gearRef=cr.effect({target:'panel',klass:'overlay',z:2,x:856,y:506,w:184,h:72,fs:S.DIGITS_FS});
    s.gearAspect=font.aspect;
    cr.bind(s.gearRef,'u_font',asset);
    cr.uniform(s.gearRef,'u_size',[184,72]);
    cr.uniform(s.gearRef,'u_color',[.87,.93,1,1]);
    gear(th,null);
    s.trip=cr.image({target:'panel',klass:'overlay',z:1,x:191,y:232,w:464,h:272,iw:464,ih:272,fps:4,visible:false});
}
// A speed sign belongs to one identified SpeedCAM event. Never use the
// current BMW road sign or the driver's LIM setting as its camera limit.
const SPEEDCAM_LABELS = {
    speed: ['Скорость', 'Speed'],
    stop: ['Стоп-линия', 'Stop line'],
    red: ['На красный', 'Red light'],
    section: ['Участок', 'Section'],
    lane: ['Полоса', 'Lane'],
    traffic: ['Контроль', 'Traffic'],
    mobile: ['Мобильная', 'Mobile']
};
function speedcamType(event) {
    return event.source === 'speedcam' && typeof event.type === 'string' &&
        Object.prototype.hasOwnProperty.call(SPEEDCAM_LABELS, event.type) ? SPEEDCAM_LABELS[event.type] : null;
}
function cameraText(event, ru) {
    if (!event) return null;
    if (event.kind === 'inside') return [ru ? 'Контроль' : 'Zone', ru ? 'На участке' : 'In zone'];
    if (event.kind !== 'point' && event.kind !== 'section') return null;
    const m = event.metres;
    if (!Number.isInteger(m) || m < 1 || m > 2000) return null;
    const length = m < 1000 ? m + (ru ? ' м' : ' m') :
        (m / 1000).toFixed(1).replace('.', ru ? ',' : '.') + (ru ? ' км' : ' km');
    const type = speedcamType(event);
    if (type) return [type[ru ? 0 : 1], length];
    return [event.kind === 'point' ? (ru ? 'Камера' : 'Camera') : (ru ? 'До участка' : 'Zone ahead'), length];
}
// Use one image per panel. Horizontal pairs stay between the
// Classic/F90 dials or below the Sport power rows. On map layouts stack by
// the edge so that both the current position and the turn remain visible.
function roadBox(th) {
    if (th.classic) return {x:790,y:439,w:340,h:62,row:true};
    if (th.id8 === 'f90') return {x:th.open?1138:768,y:th.open?590:466,w:384,h:70,row:true};
    if (th.id8 === 'id8map') return {x:600,y:420,w:212,h:162};
    if (th.id8) return {x:744,y:474,w:432,h:78,row:true};
    return th.msport ? {x:94,y:403,w:212,h:162} : {x:105,y:479,w:212,h:162};
}
// B8 can exhaust the panel layer budget after music, signs and BC pages.
// Reserve its hidden slot before optional widgets. Other panels allocate lazily.
function roadLayer(th) {
    const s=th.roadCards, box=roadBox(th), width=box.row?432:212, h=box.row?78:162;
    // Keep F90 within the renderer's two-buffer budget at display resolution.
    const scale=th.id8==='f90'?box.w/width:2;
    if (!s.cameraRef) s.cameraRef = th.cr.image({target:'panel',klass:'overlay',z:5,
        x:box.x,y:box.y,w:box.w,h:box.h,iw:Math.round(width*scale),ih:Math.round(h*scale),sampling:'bilinear',visible:false});
    if (!s.cameraRef) s.cameraFailed=true;
    return {box,width,h,scale};
}
function routeCamera(th, event, light) {
    const s = th.roadCards;
    if (!s || s.cameraFailed) return;
    const ru = th.lang === 'ru', text = cameraText(event, ru);
    const speedcam = text && speedcamType(event);
    const limit = speedcam && Number.isInteger(event.limit) && event.limit > 0 && event.limit <= 250 ? event.limit : null;
    const over = limit !== null && event.over === true;
    const key = text && text.join('|') + (speedcam ? '|' + event.type + '|' + (limit || '') + '|' + (over ? 1 : 0) : '');
    const m = light && light.metres;
    const signal = Number.isInteger(m) && m > 0 && m <= 500 ?
        [ru ? 'Светофор' : 'Lights', m + (ru ? ' м' : ' m')] : null;
    const lightKey = signal && signal.join('|'), wasVisible = s.cameraKey || s.lightKey;
    if (!text && !signal) {
        if (wasVisible) th.cr.set(s.cameraRef,{visible:false});
        s.cameraKey = s.lightKey = null;
        return;
    }
    if (s.cameraKey === key && s.lightKey === lightKey) return;
    const {box,width,h,scale}=roadLayer(th), w=212;
    if (!s.cameraRef) return;
    let gfx;
    try { gfx=require('./kit/canvas'); } catch(e) { gfx=require('../../kit/runtime/canvas'); }
    const c=new gfx.ScaledCanvas(width,h,scale), amber='#ffbf52', dark='#081322', white='#f8fbff';
    c.clear([0,0,0,0]);
    function card(x, y, lines, color, size, stripe) {
        c.card(x+1,y+1,w-2,76,12,[[0,[14,25,40,248]],[1,[4,10,19,247]]]);
        c.strokeRoundRect(x+1,y+1,w-2,76,12,1,'#405268');
        c.line(x+74,y+14,x+74,y+64,1,'#354554');
        if (stripe) c.roundRect(x+11,y+1,w-22,4,2,stripe);
        const label={literal:true,align:'center',font:'label'};
        const em=stripe && c.textWidth(lines[0],21,label)>126 ? 18 : 21;
        c.text(lines[0],x+142,y+28,em,color,label);
        c.text(lines[1],x+142,y+63,size,white,{literal:true,align:'center',font:'bold'});
    }
    if (signal) {
        // A neutral symbol indicates a junction only, never permission to proceed.
        const x=box.row&&!text?110:0, y=box.row||text?0:84;
        card(x,y,signal,white,34);
        c.strokeRoundRect(x+25,y+12,27,54,9,3,white);
        for (const cy of [24,39,54]) c.circle(x+38.5,y+cy,4.7,white);
    }
    if (text) {
        const x=box.row?(signal?220:110):0, y=box.row?0:84;
        const stripe=speedcam && (over?'#ff3e4b':'#ffd13a');
        card(x,y,text,over?'#ff897f':amber,event.kind==='inside'?24:34,stripe);
        if (limit !== null) {
            const size=limit<100 ? 34 : 28;
            c.circle(x+38,y+40,29,'#ffffff');
            c.arc(x+38,y+40,23.5,29,0,360,'#db231e');
            c.text(String(limit),x+38,y+40+size*.36,size,'#101318',{font:'bold',literal:true,align:'center'});
        } else {
            c.strokeRoundRect(x+17,y+21,44,31,5,3,amber);
            c.circle(x+42,y+36,10,amber); c.circle(x+42,y+36,7,dark);
            c.circle(x+42,y+36,3.8,amber); c.circle(x+24,y+28,2,amber);
            c.line(x+39,y+53,x+39,y+59,3,amber); c.line(x+28,y+59,x+50,y+59,3,amber);
        }
    }
    const d=c.canvas.d;
    if (!th.cr.pixels(s.cameraRef,null,Buffer.from(d.buffer,d.byteOffset,d.length))) {
        routeCamera(th,null);
        s.cameraFailed=true;
        return;
    }
    if (!wasVisible) th.cr.set(s.cameraRef,{visible:true});
    s.cameraKey=key;
    s.lightKey=lightKey;
}

module.exports={roadLayer,routeCamera,cameraText,layout,boxes,assist,sign,limits,oilLevel,digitAtlas,build,gear,trip,auxiliary,FS,sample,setRpm,rpmStep,stopRpm,
    turnCard:Classic.turnCard,shade:Classic.shade,media:Music.render,recoverMusic:Music.recover,resetMusic:Music.reset};
