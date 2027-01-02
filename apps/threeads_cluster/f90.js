// SPDX-License-Identifier: MIT
'use strict';
// Local origin is panel (0,80). All dynamic layers use straight RGBA at
// the compositor boundary. Keep the metal hubs when a sensor drops out.
const FS = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_drive, u_rev, u_aux;
uniform vec4 u_band;

float edge(float d) { return smoothstep(-.75,.75,d); }
vec4 coat(vec4 bg,vec3 fg,float a) { return mix(bg,vec4(fg,1.),a); }
vec4 straight(vec4 c) { return c.a>0. ? vec4(c.rgb/c.a,c.a) : vec4(0.); }
vec2 along(vec2 d,float deg) {
    float a=radians(deg);
    vec2 axis=vec2(cos(a),sin(a));
    return vec2(dot(d,axis),dot(d,vec2(-axis.y,axis.x)));
}
vec4 smallHand(vec2 p,bool left) {
    float v=left ? u_aux.y : u_aux.x;
    if(v<0.) return vec4(0.);
    vec2 d=p-vec2(left ? 198. : 1722.,472.);
    vec2 q=along(d,(left ? 128. : 52.)+(left ? 104. : -104.)*v);
    float h=3.4-.047*(q.x-52.);
    float a=edge(min(h-abs(q.y),min(q.x-52.,101.-q.x)));
    float light=1.-smoothstep(.1,2.1,abs(q.y+.33*h));
    vec3 red=mix(vec3(.58,.005,.044),vec3(1.,.045,.14),smoothstep(-.2,2.,h-abs(q.y)));
    return vec4(mix(red,vec3(1.,.52,.46),.62*light),a);
}
vec4 hub(vec2 d,float r) {
    // Thin steel bezel with two opposing highlights and a recessed black cap.
    float k=(d.x+.60*d.y)*.018;
    float glint=1.-smoothstep(.0,.56,abs(k));
    float bounce=smoothstep(.57,1.04,-k);
    vec3 rim=mix(vec3(.045,.065,.11),vec3(.75,.86,.98),glint)+.59*bounce;
    rim+=.31*(1.-smoothstep(0.,1.4,abs(r-47.6)));
    float halo=1.-smoothstep(2.,33.,abs(d.x+.9*d.y+19.));
    float t=smoothstep(.0,1.,(d.x-d.y)/56.);
    rim=mix(rim,vec3(.35+.65*halo,.016,.075),t);
    vec3 cap=vec3(.008,.010,.018)+vec3(.029,.032,.041)*halo;
    vec3 metal=mix(cap,.32*rim,smoothstep(38.,40.,r));
    metal=mix(metal,rim,smoothstep(40.,44.,r));
    return coat(vec4(0.,0.,0.,.70*(1.-smoothstep(49.,57.,r-.08*d.y))),metal,edge(49.-r));
}
void main() {
    vec2 p=v_uv*vec2(1920.,560.);
    bool left=p.x<960.;
    float w=u_band.w;
    if(p.x<236.-40.*w || p.x>1684.+40.*w) {
        gl_FragColor=p.y>=354. ? smallHand(p+vec2((left?30.:-30.)*w,0.),left) : vec4(0.);
        return;
    }
    vec2 d=(p-vec2(left?532.-52.*w:1388.+52.*w,317.))/(1.-.1*w);
    // The scaled norm keeps intermediate squares in mediump range.
    float r=length(d*.25)*4.;
    if(r>294.) { gl_FragColor=vec4(0.); return; }
    vec4 c=vec4(0.);
    if(r<60.) c=hub(d,r);
    if(!left && u_band.z>.5 && abs(r-280.)<4.) {
        float a=dot(d,vec2(-u_band.y,u_band.x));
        float b=along(d,385.92).y;
        c=coat(c,vec3(1.,.659,.071),edge(min(min(a,-b),2.65-abs(r-280.))));
    }
    vec2 drive=left ? u_drive : u_rev;
    if(drive.y>.5) {
        vec2 q=along(d,(left ? 126. : 180.)+234.*drive.x);
        float x=q.x, y=q.y;
        if(x> -108. && x<292. && abs(y)<23.) {
            // Polished twin rails with a black centre channel and illuminated tip.
            float h=6.45-.010*max(x,0.)-.056*max(-x,0.);
            float ends=min(282.-x,x+105.);
            float rail=h-abs(y), foot=min(rail,ends);
            float hot=smoothstep(133.,150.,x);
            float gleam=1.-smoothstep(.0,1.6,abs(rail-1.42));
            float spine=1.-smoothstep(.0,1.6,abs(y+.33*h));
            float bevel=smoothstep(.4,2.4,rail);
            float tail=smoothstep(-106.,0.,x);
            c=coat(c,vec3(.0),.8*smoothstep(-4.,.75,min(h-abs(y-3.),ends)));
            c=coat(c,vec3(.91,.006,.046),hot*.24*smoothstep(-6.,1.,foot));
            vec3 steel=mix(vec3(.04,.071,.11),vec3(.47,.57,.72),1.-bevel);
            steel+=vec3(.93,.95,1.)*gleam*(.35+.65*tail);
            vec3 red=mix(vec3(.65,.0,.035),vec3(1.,.017,.09),bevel)+vec3(.2,.48,.43)*spine;
            c=coat(c,mix(steel,red,hot),edge(foot));
        }
    }
    gl_FragColor=straight(c);
}`.replace(/ *\/\/[^\n]*/g,'').replace(/^ +/gm,'');

// Desktop sampler, pixel centres in the same local axes as v_uv above.
function sample(u) {
    const clear=[0,0,0,0], black=[0,0,0];
    const {abs,min,max}=Math;
    function smooth(a,b,n) {
        const t=min(1,max(0,(n-a)/(b-a)));
        return t*t*(3-2*t);
    }
    const edge=d=>smooth(-.75,.75,d);
    const mix=(x,y,n)=>x+(y-x)*n;
    function blend(a,b,t) { return [mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)]; }
    function coat(c,fg,t) {
        c[0]=mix(c[0],fg[0],t); c[1]=mix(c[1],fg[1],t); c[2]=mix(c[2],fg[2],t);
        c[3]=mix(c[3],1,t);
    }
    function axis(deg) { return [Math.cos(deg*Math.PI/180),Math.sin(deg*Math.PI/180)]; }
    const speed=u.u_drive[1]>.5 ? axis(126+234*u.u_drive[0]) : null;
    const tach=u.u_rev[1]>.5 ? axis(180+234*u.u_rev[0]) : null;
    const tank=u.u_aux[1]>=0 ? axis(128+104*u.u_aux[1]) : null;
    const oil=u.u_aux[0]>=0 ? axis(52-104*u.u_aux[0]) : null;
    const band=u.u_band||[0,0,0,0], wide=band[3], k=1-.1*wide;
    const end=axis(385.92);
    function smallHand(dx,dy,v) {
        const x=dx*v[0]+dy*v[1], y=dy*v[0]-dx*v[1];
        const h=3.4-.047*(x-52), a=edge(min(h-abs(y),x-52,101-x));
        if(!a) return clear;
        const light=1-smooth(.1,2.1,abs(y+.33*h));
        const red=blend([.58,.005,.044],[1,.045,.14],smooth(-.2,2,h-abs(y)));
        const c=blend(red,[1,.52,.46],.62*light);
        return [c[0],c[1],c[2],a];
    }
    function hub(dx,dy,r) {
        const k=(dx+.60*dy)*.018;
        const glint=1-smooth(0,.56,abs(k)),bounce=smooth(.57,1.04,-k);
        const halo=1-smooth(2,33,abs(dx+.9*dy+19)), t=smooth(0,1,(dx-dy)/56);
        const rim=blend([.045,.065,.11],[.75,.86,.98],glint).map((n,i)=>
            mix(n+.59*bounce+.31*(1-smooth(0,1.4,abs(r-47.6))),[.35+.65*halo,.016,.075][i],t));
        const cap=[.008,.010,.018].map((n,i)=>n+[.029,.032,.041][i]*halo);
        let metal=blend(cap,rim.map(n=>.32*n),smooth(38,40,r));
        metal=blend(metal,rim,smooth(40,44,r));
        const c=[0,0,0,.70*(1-smooth(49,57,r-.08*dy))];
        coat(c,metal,edge(49-r));
        return c;
    }
    return function(px,py) {
        const left=px<960;
        if(px<236-40*wide || px>1684+40*wide) {
            const v=left?tank:oil;
            return py>=354 && v ? smallHand(px-(left?198-30*wide:1722+30*wide),py-472,v) : clear;
        }
        const dx=(px-(left?532-52*wide:1388+52*wide))/k, dy=(py-317)/k, r=Math.sqrt(dx*dx+dy*dy);
        if(r>294) return clear;
        const v=left?speed:tach;
        let c=r<60 ? hub(dx,dy,r) : null;
        if(!left && band[2]>.5 && abs(r-280)<4) {
            const a=dy*band[0]-dx*band[1], b=dy*end[0]-dx*end[1];
            c=[0,0,0,0];
            coat(c,[1,.659,.071],edge(min(a,-b,2.65-abs(r-280))));
        }
        if(v) {
            const x=dx*v[0]+dy*v[1], y=dy*v[0]-dx*v[1];
            if(x> -108 && x<292 && abs(y)<23) {
                if(!c) c=[0,0,0,0];
                const h=6.45-.010*max(x,0)-.056*max(-x,0);
                const ends=min(282-x,x+105);
                const rail=h-abs(y), foot=min(rail,ends);
                const hot=smooth(133,150,x);
                const gleam=1-smooth(0,1.6,abs(rail-1.42));
                const spine=1-smooth(0,1.6,abs(y+.33*h));
                const bevel=smooth(.4,2.4,rail),tail=smooth(-106,0,x);
                coat(c,black,.8*smooth(-4,.75,min(h-abs(y-3),ends)));
                coat(c,[.91,.006,.046],hot*.24*smooth(-6,1,foot));
                const steel=blend([.04,.071,.11],[.47,.57,.72],1-bevel)
                    .map((n,i)=>n+[.93,.95,1][i]*gleam*(.35+.65*tail));
                const red=blend([.65,0,.035],[1,.017,.09],bevel)
                    .map((n,i)=>n+[.2,.48,.43][i]*spine);
                coat(c,blend(steel,red,hot),edge(foot));
            }
        }
        if(!c || !c[3]) return clear;
        return [min(1,c[0]/c[3]),min(1,c[1]/c[3]),min(1,c[2]/c[3]),c[3]];
    };
}

const U=require('./units');
const L=require('./layout');
const C=require('./classic');
const baked=require('./f90_art');

// Print small unit names along the outside edge without requiring a second font.
function tangent(th,cv,str,cx,cy,angle,w) {
    const s=Math.sin(angle),c=Math.cos(angle),h=40, data=th.art.label(str,w*2,h,'#e1e9f4','center');
    for(let j=-80;j<=80;j++)for(let i=-66;i<=66;i++){
        const x=Math.round(w+2*(i*c+j*s)),y=Math.round(h/2+2*(j*c-i*s));
        if(x<0||x+1>=2*w||y<0||y+1>=h) continue;
        const k=(y*2*w+x)*4+3, dy=w*8;
        const a=(data[k]+data[k+4]+data[k+dy]+data[k+dy+4])*.25;
        if(!a||cx+i<0||cx+i>=cv.w)continue;
        const p=4*((cy+j)*cv.w+cx+i);
        cv.d[p]=215; cv.d[p+1]=226; cv.d[p+2]=240; cv.d[p+3]=Math.round(a);
    }
}
// Display guide only. Do not derive the start angle from the oil needle:
// the gauge itself bottoms out at 50 C, including the cold-start range.
function warmupStart(oil) {
    if(!Number.isFinite(oil)||oil< -40||oil>200)return null;
    return 1500+40*Math.min(60,Math.max(0,oil-30));
}
function band(th) {
    const s=th.sport, rpm=s.warmup, wide=!!s.mapShown;
    if(!s.ref || (s.bandRpm===rpm && s.bandWide===wide))return;
    const a=(180+234*rpm/5000)*Math.PI/180;
    th.cr.uniform(s.ref,'u_band',[Math.cos(a),Math.sin(a),rpm==null?0:1,wide?1:0]);
    s.bandRpm=rpm;s.bandWide=wide;
}
function face(th,bitmap,label,decode) {
    const ru=th.lang==='ru',us=th.u.temp==='F',mph=th.u.speed==='mph';
    th.bot.icons=['band','pace','mean','fuel'].map(id=>decode(baked[id]));
    const s=th.sport;
    s.warmup=null;
    s.sky=decode(baked.base);
    if(th.f90Navigation==='map'||th.f90Navigation==='auto')s.navSky=decode(baked.mapBase);
    s.skyRef=bitmap(th,0,60,s.sky,8);
    s.rails=bitmap(th,480,436,decode(baked.ribbon),2,2);
    s.dials=[];
    for(const right of [false,true]) {
        const d=decode(baked[right?'rev':mph?'driveUS':'drive']);
        const cv=new th.art.Canvas(d.w,d.h);
        cv.d.set(d.d);
        // Patch is outside the ring, the small end labels face the centre.
        if(right) tangent(th,cv,ru?'об/мин × 1000':'1/min × 1000',28,213,-1.19,128);
        else tangent(th,cv,th.tr(th.u.speed),604,205,1.18,72);
        s.dials.push(bitmap(th,right?1084:206,76,{w:d.w,h:d.h,d:Buffer.from(cv.d.buffer)},1,2));
    }
    s.tankFace=bitmap(th,60,422,decode(baked.tank),1);
    const d=decode(baked[us?'oilUS':'oil']), cv=new th.art.Canvas(d.w,d.h);
    cv.d.set(d.d);
    label(th,cv,'°'+th.u.temp,73,184,42,23);
    s.oilFace=bitmap(th,1624,422,{w:d.w,h:d.h,d:Buffer.from(cv.d.buffer)},1);
    th.sport.meter=th.cr.image({target:'panel',klass:'overlay',z:1,x:730,y:628,w:460,h:84,
        iw:460,ih:84,fps:4,visible:false});
    // The upper part of the dial crosses the hand between 160 and 245 km/h.
    // A soft recess keeps the white digital readout legible at those angles.
    const inset=new th.art.Canvas(87,39);
    for(let y=0;y<39;y++) for(let x=0;x<87;x++) {
        const k=4*(y*87+x), a=Math.min(x,86-x,y,38-y,7)/7;
        inset.d[k]=4; inset.d[k+1]=6; inset.d[k+2]=11; inset.d[k+3]=Math.round(a*236);
    }
    s.inset=bitmap(th,445,251,{w:87,h:39,d:Buffer.from(inset.d.buffer)},2,4);
}
// The stock gear and drive mode have their own physical aperture. Use the
// gap beside the tank for range and free the centre for navigation as needed.
function footer(th) {
    th.bot={};
    function image(x,y,w,h) {
        return th.cr.image({target:'panel',klass:'overlay',z:2,x,y,w,h,iw:w,ih:h,fps:4,visible:false});
    }
    th.refs.range=image(203,593,86,62);
    th.refs.tail=image(794,152,332,80);
}
function caption(th,cv,str,cx,y,w,h,color) {
    if(str)cv.blit({w,h,d:th.art.label(str,w,h,color||'#edf2fa','center')},cx-w/2,y);
}
function reading(n) { return Number.isFinite(n)&&n>=0; }
function values(th,patch) {
    Object.assign(th.bot,patch);
    summary(th);
}
function summary(th) {
    const b=th.bot, u=th.u, r=th.refs;
    if(!b||!b.icons)return;
    const valid=!th.quarantine && th.ready!==false;
    const km=valid&&reading(b.range)?b.range:null;
    const range=km===null?'':String(Math.round(U.dist(km,u)));
    const warn=L.rangeWarn(km), mid=range+'|'+warn;
    if(b.mid!==mid) {
        if(range) {
            const cv=new th.art.Canvas(86,62), color=['#f8faff','#ffcc18','#ff3434'][warn];
            caption(th,cv,range,43,0,86,range.length>3?31:35,color);
            caption(th,cv,th.tr(u.dist),43,32,84,24,color);
            th.cr.pixels(r.range,null,Buffer.from(cv.d.buffer));
        }
        th.cr.set(r.range,{visible:!!range});
        b.mid=mid;
    }
    const compact=!!(th.cardVis || th.bcCentered || th.open);
    const avg=th.bcState && th.bcState.speed, cons=U.cons(b.cons,u);
    const speed=reading(avg)&&avg<1000?(th.lang==='ru'?'ср. ':'avg ')+Math.round(U.speed(avg,u))+' '+th.tr(u.speed):'';
    const fuel=reading(b.tank)&&b.tank<=100?Math.round(b.tank)+'%':'';
    const usage=reading(cons)?(u.gal?Math.round(Math.min(cons,999))+' mpg':
        L.fmtCons(cons,null)+' '+th.tr(u.cons)+(compact?'':'/100')):'';
    const show=valid && !!(fuel || usage || (!compact && speed));
    const key=show?[compact,compact?'':speed,usage,fuel].join('|'):'';
    if(key===b.sk)return;
    if(show) {
        const cv=new th.art.Canvas(332,80);
        if(compact) {
            const str=[fuel,usage].filter(Boolean).join('   ');
            caption(th,cv,str,86,28,172,str.length>12?21:24);
        } else {
            cv.blit(b.icons[0],0,0);
            [speed,usage,fuel].forEach((value,i)=>{
                if(!value)return;
                const x=54+i*112;
                caption(th,cv,value,x,0,108,value.length>11?16:value.length>8?19:23);
                cv.blit(b.icons[i+1],x-22,28);
            });
        }
        th.cr.pixels(r.tail,null,Buffer.from(cv.d.buffer));
    }
    th.cr.set(r.tail,{visible:show,x:compact?435:794,y:compact?640:152});
    b.sk=key;
}
function meter(th,c) {
    const s=th.sport, show=!!c && !th.open && !th.tripVis && !th.quarantine && th.ready!==false && !th.bcCentered;
    if(!show){
        if(s.meterKey)th.cr.set(s.meter,{visible:false});
        s.meterKey='';
        return;
    }
    const key=c.n.toFixed(1)+'|'+c.u;
    if(key===s.meterKey)return;
    const cv=new th.art.Canvas(460,84),ru=th.lang==='ru',h=c.u.endsWith('/h');
    const max=c.u==='mpg'?60:c.u==='gal/h'?3:h?10:30;
    const units=ru?({'l/100':'л/100 км','l/h':'л/ч','gal/h':'гал/ч'}[c.u]||c.u):c.u;
    const p=Math.min(1,c.n/max), x=131+272*p;
    function txt(text,cx,y,w,sz,col) {
        cv.blit({w,h:sz,d:th.art.label(text,w,sz,col||'#edf2fa','center')},cx-w/2,y);
    }
    const poly=(ps,color)=>cv.fillPolys([ps],color);
    poly([[4,56],[42,12],[55,8],[405,8],[418,12],[456,56],[417,29],[43,29]],'#334152');
    poly([[8,56],[46,15],[58,12],[402,12],[414,15],[452,56],[415,21],[45,21]],'#cbd1d7');
    poly([[20,55],[46,20],[414,20],[440,55]],'#131e2c');
    for(let i=-5;i<16;i++) {
        const v=131+17*i, skew=1.1*(8-i);
        poly([[v+skew,26],[v+16+skew,26],[v+16,42],[v,42]],i<0?'#367790':'#5a6472');
        const end=Math.min(16,x-v);
        if(i>=0 && end>0)poly([[v+skew,26],[v+end+skew,26],[v+end,42],[v,42]],'#f5f8ff');
    }
    poly([[x,36],[x-8,48],[x+8,48]],'#ff243c');
    txt(units,66,50,118,22,'#98c9e6');txt('0',131,50,24,24);
    txt(c.n.toFixed(1),267,46,124,32);txt(String(max),406,50,48,24);
    th.cr.pixels(s.meter,null,Buffer.from(cv.d.buffer));
    if(!s.meterKey)th.cr.set(s.meter,{visible:true});
    s.meterKey=key;
}
// Switch only on a confirmed map window transition. Keep the same layer
// references, texture sizes, RPM animation, alert feed and native BMW cutout.
function placeMap(th) {
    const s=th.sport, wide=!!th.open, r=th.refs, cr=th.cr, scene=th.scene;
    if(!!s.mapShown===wide)return;
    const at=(ref,x,y)=>{if(ref)cr.set(ref,{x,y});};
    s.mapShown=wide;
    band(th);
    cr.pixels(s.skyRef,null,wide?s.navSky.d:s.sky.d);
    cr.set(s.rails,{visible:!wide});
    for(let i=0;i<2;i++){
        cr.set(s.dials[i],wide?
            {x:i?1166:187,y:108,w:567,h:526}:
            {x:i?1084:206,y:76,w:630,h:584});
    }
    const shift=wide?-52:0, dy=wide?10:0;
    at(s.tankFace,wide?30:60,422);
    at(s.oilFace,wide?1654:1624,422);
    at(r.range,wide?178:203,593);
    at(s.inset,445+shift,251+dy);
    at(r.speed.num,449+shift,284+dy);
    at(r.speed.labels[0],488+shift,257+dy);
    const gear=wide?{x:1315,y:514,w:146,h:44}:{x:852,y:342,w:216,h:58};
    cr.set(s.gearRef,gear);
    cr.uniform(s.gearRef,'u_size',[gear.w,gear.h]);
    const b=scene.boxes;
    b.next=wide?[1250,477,66,100]:[1270,486,66,100];
    b.side=wide?[567,596,260,48]:[830,565,260,48];
    b.ban=wide?[583,502,76,76]:[688,492,76,76];
    for(const key of ['next','side','ban'])at(r.cockpit[key],b[key][0],b[key][1]);
    scene.sign.x=b.ban[0];scene.sign.y=b.ban[1];
    at(r.signBan,scene.sign.x,scene.sign.y);
    at(r.signRoad,scene.sign.x,scene.sign.y);
    scene.limits.bmw=wide?{x:483,y:502}:{x:564,y:505};
    scene.limits.camera=wide?{x:483,y:502}:{x:676,y:493};
    const limit=scene.limits[th.limitSource==='sli'||th.limitSource==='dass'?'bmw':'camera'];
    at(r.cameraLimit,limit.x,limit.y);
    at(s.cameraRef,wide?1138:768,wide?590:466);
}
function trip(th) {
    const s=th.sport;
    if(!s||!s.gearRef)return;
    placeMap(th);
    band(th);
    summary(th);
    // Shared BC text layers start in a 324 px card. Centre each column once
    // inside the narrower space between the inner ends of the 6WB scales.
    if(th.refs.bc&&!s.bcPlaced) {
        const t=th.refs.bc.t;
        function column(ref,cx,w,em) {
            if(!ref)return;
            th.cr.set(ref,{x:cx-w/2,w});
            if(em) th.cr.textStyle(ref,{size:th.fonts.small.px(em)});
        }
        column(t[1].title,960,224);
        for(const pos of ['fl','fr','rl','rr'])column(t[1][pos],pos[1]==='l'?883:1037,76);
        for(const pos of ['title','cons','consU'])column(t[2][pos],960,232);
        for(const pos of ['inst','instU','speed','speedU'])
            column(t[2][pos],pos[0]==='i'?904:1016,108,pos.endsWith('U')?17:24);
        if(t[2].consU&&th.lang==='ru'&&!th.u.gal)
            th.cr.setText(t[2].consU,'ср. л/100 км');
        s.bcPlaced=true;
    }
    const gearOn=!th.bcCentered&&!th.quarantine&&th.ready!==false;
    if(s.gearOn!==gearOn){th.cr.set(s.gearRef,{visible:gearOn});s.gearOn=gearOn;}
    // Keep assistance between the dials. The cruise row fits between
    // the gear and road alerts. The wheel moves below the alerts or BC.
    const hasAlert=!!(s.cameraKey||s.lightKey);
    const wheelY=th.open?596:th.bcCentered?575:hasAlert?565:496;
    const cruiseY=th.open?596:th.bcCentered?170:407;
    const r=th.refs;
    if(r.lateral && s.wheelY!==wheelY) {
        th.cr.set(r.lateral,{x:th.open?625:884,y:wheelY});
        s.wheelY=wheelY;
    }
    if(r.cockpit && r.cockpit.cruise && s.cruiseY!==cruiseY) {
        th.cr.set(r.cockpit.cruise,{x:th.open?412:849,y:cruiseY});
        s.cruiseY=cruiseY;
    }
    const raw=th.bcState && th.bcState.inst;
    meter(th,raw&&Number.isFinite(raw.n)&&raw.n>=0&&raw.n<1000&&['l/100','l/h'].includes(raw.u)?U.inst(raw,th.u):null);
}
function configure(scene,layout) {
    const auxiliary=scene.auxiliary;
    scene.auxiliary=(th,key,value)=>{
        if(key==='rpm') {
            th.sport.warmup=warmupStart(value);
            band(th);
        }
        auxiliary(th,key,value);
    };
    scene.layout=base=>{
        const v=layout(base,'f90'),g=v.gauges.speed;
        // Tint only the two sides of the native mode and gear aperture.
        v.map.y=160;
        v.footerColor=[14/255,18/255,24/255,1];
        g.num={x:449,y:284,w:166,h:37,align:.5};
        g.box={x:449,y:257,w:166,h:64};
        // The F90 speed display uses the numeric layer's dashes until BMW supplies a value.
        g.idle=null;
        g.label={x:488,y:257,w:88,h:24,align:'center',color:'#f0f3f9',text:'km/h'};
        Object.assign(v.clock,{right:709,y:662,w:126,em:31});
        Object.assign(v.temps.ext,{right:1844,y:669,w:130,em:29});
        Object.assign(v.bc.card,{x:836,w:248});
        v.turn={x:809,y:133,w:302,h:75};
        v.shade={x:796,y:131,w:328,h:133,a:.7,withCard:true};
        return v;
    };
    scene.turnCard=base=>{
        const v=C.turnCard(base);
        v.arrow={x:0,y:0,w:61,h:61};
        Object.assign(v.texts.dist,{x:67,em:35,w:230});
        Object.assign(v.texts.road,{x:68,em:23,y:38,w:230});
        Object.assign(v.strip,{y:72,cell:27,pad:7,maxW:302});
        return v;
    };
    scene.track={x:1186,y:35};
    scene.assist={x:884,y:496,w:152,h:47};
    scene.footer=footer;
    scene.values=values;
    scene.trip=trip;
    scene.sign={x:688,y:492,w:76,h:76};
    scene.limits={bmw:{x:564,y:505},camera:{x:676,y:493}};
    Object.assign(scene.boxes,{cruise:[849,407,222,47],bc:[836,282,248,244],ban:[688,492,76,76],next:[1270,486,66,100],side:[830,565,260,48]});
}
module.exports={FS,sample,face,configure,warmupStart,atlases:baked};
