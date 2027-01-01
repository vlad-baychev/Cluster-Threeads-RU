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
    vec2 d=p-vec2(left ? 198. : 1722.,461.);
    vec2 q=along(d,(left ? 128. : 52.)+(left ? 104. : -104.)*v);
    float h=6.5-.081*(q.x-24.);
    float a=edge(min(h-abs(q.y),min(q.x-24.,97.-q.x)));
    float light=1.-smoothstep(.1,2.1,abs(q.y+.33*h));
    vec3 red=mix(vec3(.58,.005,.044),vec3(1.,.045,.14),smoothstep(-.2,2.,h-abs(q.y)));
    return vec4(mix(red,vec3(1.,.52,.46),.62*light),a);
}
vec4 hub(vec2 d,float r) {
    // Layer a turned rim, a recessed red reflection and a satin top.
    float lit=clamp(.5-.006*d.x-.008*d.y,0.,1.);
    float glint=1.-smoothstep(0.,9.,abs(d.x+.55*d.y+11.));
    float bottom=smoothstep(-10.,35.,d.y);
    vec3 rim=mix(vec3(.11,.13,.16),vec3(.76,.80,.85),lit)+.23*glint;
    vec3 side=mix(vec3(.06,.07,.095),vec3(.90,.018,.105),bottom);
    float l=1.-smoothstep(0.,38.,abs(d.x+.45*d.y+19.));
    vec3 face=vec3(.025,.028,.041)+(.08+.21*lit)*lit*vec3(.82,.88,1.)+.052*l;
    vec3 metal=mix(rim,side,smoothstep(1.0,2.2,46.-r));
    metal=mix(metal,vec3(.035,.035,.048),smoothstep(3.,4.,46.-r));
    float cap=length((d+vec2(0.,1.4))*.25)*4.;
    metal=mix(metal,mix(.50*rim,face,smoothstep(.35,2.,40.-cap)),edge(40.-cap));
    return coat(vec4(0.,0.,0.,.70*(1.-smoothstep(46.,54.,r-.08*d.y))),metal,edge(46.-r));
}
void main() {
    vec2 p=v_uv*vec2(1920.,560.);
    bool left=p.x<960.;
    if(p.x<236. || p.x>1684.) {
        gl_FragColor=p.y>=354. ? smallHand(p,left) : vec4(0.);
        return;
    }
    vec2 d=p-vec2(left ? 530. : 1390.,310.);
    // The scaled norm keeps intermediate squares in mediump range.
    float r=length(d*.25)*4.;
    if(r>294.) { gl_FragColor=vec4(0.); return; }
    vec4 c=vec4(0.);
    if(r<60.) c=hub(d,r);
    vec2 drive=left ? u_drive : u_rev;
    if(drive.y>.5) {
        vec2 q=along(d,(left ? 126. : 180.)+234.*drive.x);
        float x=q.x, y=q.y;
        if(x> -96. && x<292. && abs(y)<23.) {
            // Shallow trapezoid, silver counterweight and a narrow bright tip.
            float h=6.-.019*abs(x)-.006*max(-x,0.);
            float ends=min(283.-x,x+88.);
            float bevel=min(h-abs(y),ends);
            float shade=smoothstep(-5.,1.,min(h-abs(y-4.),ends+1.));
            c=coat(c,vec3(0.),.64*shade);
            float glow=smoothstep(-3.,.6,min(h-abs(y-2.2),ends));
            float tint=smoothstep(-22.,9.,x)*(1.-smoothstep(54.,177.,x))+.91*smoothstep(246.,279.,x);
            c=coat(c,vec3(.91,.006,.046),glow*tint*.70);
            float f=y/max(h,.45);
            float spec=1.-smoothstep(0.,.38,abs(f+.40));
            float ridge=1.-smoothstep(.10,.99,abs(f));
            vec3 silver=mix(vec3(.40,.47,.54),vec3(.96,.97,1.),ridge)+.36*spec;
            vec3 enamel=mix(vec3(.56,.005,.043),vec3(1.,.046,.14),ridge)+vec3(.42,.40,.34)*spec;
            vec3 top=mix(silver,enamel,tint);
            top=mix(top,vec3(1.,.98,.96),.55*(1.-smoothstep(.1,1.1,abs(x+85.))));
            c=coat(c,top,edge(bevel));
        }
    }
    gl_FragColor=straight(c);
}`;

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
    function smallHand(dx,dy,v) {
        const x=dx*v[0]+dy*v[1], y=dy*v[0]-dx*v[1];
        const h=6.5-.081*(x-24), a=edge(min(h-abs(y),x-24,97-x));
        if(!a) return clear;
        const light=1-smooth(.1,2.1,abs(y+.33*h));
        const red=blend([.58,.005,.044],[1,.045,.14],smooth(-.2,2,h-abs(y)));
        const c=blend(red,[1,.52,.46],.62*light);
        return [c[0],c[1],c[2],a];
    }
    function hub(dx,dy,r) {
        const lit=min(1,max(0,.5-.006*dx-.008*dy));
        const glint=1-smooth(0,9,abs(dx+.55*dy+11));
        const rim=blend([.11,.13,.16],[.76,.80,.85],lit).map(n=>n+.23*glint);
        const side=blend([.06,.07,.095],[.90,.018,.105],smooth(-10,35,dy));
        const l=1-smooth(0,38,abs(dx+.45*dy+19));
        const t=(.08+.21*lit)*lit;
        const face=[.025+t*.82+.052*l,.028+t*.88+.052*l,.041+t+.052*l];
        let metal=blend(rim,side,smooth(1,2.2,46-r));
        metal=blend(metal,[.035,.035,.048],smooth(3,4,46-r));
        const cap=Math.sqrt(dx*dx+(dy+1.4)*(dy+1.4));
        metal=blend(metal,blend(rim.map(n=>.50*n),face,smooth(.35,2,40-cap)),edge(40-cap));
        const c=[0,0,0,.70*(1-smooth(46,54,r-.08*dy))];
        coat(c,metal,edge(46-r));
        return c;
    }
    return function(px,py) {
        const left=px<960;
        if(px<236 || px>1684) {
            const v=left?tank:oil;
            return py>=354 && v ? smallHand(px-(left?198:1722),py-461,v) : clear;
        }
        const dx=px-(left?530:1390), dy=py-310, r=Math.sqrt(dx*dx+dy*dy);
        if(r>294) return clear;
        const v=left?speed:tach;
        let c=r<60 ? hub(dx,dy,r) : null;
        if(v) {
            const x=dx*v[0]+dy*v[1], y=dy*v[0]-dx*v[1];
            if(x> -96 && x<292 && abs(y)<23) {
                if(!c) c=[0,0,0,0];
                const h=6-.019*abs(x)-.006*max(-x,0);
                const ends=min(283-x,x+88), bevel=min(h-abs(y),ends);
                coat(c,black,.64*smooth(-5,1,min(h-abs(y-4),ends+1)));
                const glow=smooth(-3,.6,min(h-abs(y-2.2),ends));
                const tint=smooth(-22,9,x)*(1-smooth(54,177,x))+.91*smooth(246,279,x);
                coat(c,[.91,.006,.046],glow*tint*.70);
                const f=y/max(h,.45);
                const spec=1-smooth(0,.38,abs(f+.40));
                const ridge=1-smooth(.10,.99,abs(f));
                const silver=blend([.40,.47,.54],[.96,.97,1],ridge).map(n=>n+.36*spec);
                const enamel=blend([.56,.005,.043],[1,.046,.14],ridge);
                enamel[0]+=.42*spec; enamel[1]+=.40*spec; enamel[2]+=.34*spec;
                const top=blend(blend(silver,enamel,tint),[1,.98,.96],.55*(1-smooth(.1,1.1,abs(x+85))));
                coat(c,top,edge(bevel));
            }
        }
        if(!c || !c[3]) return clear;
        return [min(1,c[0]/c[3]),min(1,c[1]/c[3]),min(1,c[2]/c[3]),c[3]];
    };
}




const U=require('./units');
const C=require('./classic');
const baked=require('./f90_art');

// Print small unit names along the outside edge without requiring a second font.
function tangent(th,cv,str,cx,cy,angle,w) {
    const s=Math.sin(angle),c=Math.cos(angle),h=44, data=th.art.label(str,w*2,h,'#e1e9f4','center');
    for(let j=-80;j<=80;j++)for(let i=-66;i<=66;i++){
        const x=Math.round(w+2*(i*c+j*s)),y=Math.round(22+2*(j*c-i*s));
        if(x<0||x+1>=2*w||y<0||y+1>=h) continue;
        const k=(y*2*w+x)*4+3, dy=w*8;
        const a=(data[k]+data[k+4]+data[k+dy]+data[k+dy+4])*.25;
        if(!a||cx+i<0||cx+i>=cv.w)continue;
        const p=4*((cy+j)*cv.w+cx+i);
        cv.d[p]=215; cv.d[p+1]=226; cv.d[p+2]=240; cv.d[p+3]=Math.round(a);
    }
}
function face(th,bitmap,label,decode) {
    const ru=th.lang==='ru',us=th.u.temp==='F',mph=th.u.speed==='mph';
    bitmap(th,0,80,decode(baked.base),4);
    bitmap(th,480,440,decode(baked.ribbon),2,2);
    for(const right of [false,true]) {
        const d=decode(baked[right?'rev':mph?'driveUS':'drive']);
        const cv=new th.art.Canvas(d.w,d.h);
        cv.d.set(d.d);
        // Patch is outside the ring, the small end labels face the centre.
        if(right) tangent(th,cv,ru?'об/мин × 1000':'1/min × 1000',24,171,-1.18,135);
        else tangent(th,cv,th.tr(th.u.speed),579,171,1.18,72);
        bitmap(th,right?1090:230,90,{w:d.w,h:d.h,d:Buffer.from(cv.d.buffer)},1,2);
    }
    bitmap(th,52,394,decode(baked.tank),1);
    const d=decode(baked[us?'oilUS':'oil']), cv=new th.art.Canvas(d.w,d.h);
    cv.d.set(d.d);
    label(th,cv,'°'+th.u.temp,32,135,55,26);
    bitmap(th,1678,394,{w:d.w,h:d.h,d:Buffer.from(cv.d.buffer)},1);
    th.sport.meter=th.cr.image({target:'panel',klass:'overlay',z:1,x:730,y:608,w:460,h:84,
        iw:460,ih:84,fps:4,visible:false});
    // The upper part of the dial crosses the hand between 160 and 245 km/h.
    // A soft recess keeps the white digital readout legible at those angles.
    const inset=new th.art.Canvas(110,44);
    for(let y=0;y<44;y++) for(let x=0;x<110;x++) {
        const k=4*(y*110+x), a=Math.min(x,109-x,y,43-y,7)/7;
        inset.d[k]=12; inset.d[k+1]=14; inset.d[k+2]=23; inset.d[k+3]=Math.round(a*236);
    }
    bitmap(th,420,227,{w:110,h:44,d:Buffer.from(inset.d.buffer)},2,4);
}
function meter(th,c) {
    const s=th.sport, show=!!c && !th.tripVis && !th.quarantine && th.ready!==false && !th.bcCentered;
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
    poly([[0,56],[42,12],[55,8],[405,8],[418,12],[460,56],[417,29],[43,29]],'#455872');
    poly([[4,56],[46,15],[58,12],[402,12],[414,15],[456,56],[415,21],[45,21]],'#d5e0eb');
    poly([[20,55],[46,20],[414,20],[440,55]],'#131e2c');
    for(let i=-5;i<16;i++) {
        const v=131+17*i, skew=1.1*(8-i);
        poly([[v+skew,26],[v+16+skew,26],[v+16,42],[v,42]],i<0?'#317cac':'#495467');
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
function trip(th) {
    const s=th.sport;
    if(!s||!s.gearRef)return;
    const gearOn=!th.bcCentered&&!th.quarantine&&th.ready!==false;
    if(s.gearOn!==gearOn){th.cr.set(s.gearRef,{visible:gearOn});s.gearOn=gearOn;}
    // On the main view ACC and steering sit in the road. Move them clear
    // of the BC pages while the trip computer occupies the middle.
    const top=!!th.bcCentered;
    if(s.top!==top) {
        const r=th.refs;
        if(r.lateral)th.cr.set(r.lateral,top?{x:343,y:48}:{x:884,y:496});
        if(r.cockpit&&r.cockpit.cruise)th.cr.set(r.cockpit.cruise,top?{x:501,y:48}:{x:849,y:405});
        s.top=top;
    }
    const raw=th.bcState && th.bcState.inst;
    meter(th,raw&&Number.isFinite(raw.n)&&raw.n>=0&&raw.n<1000&&['l/100','l/h'].includes(raw.u)?U.inst(raw,th.u):null);
}
function configure(scene,layout) {
    scene.layout=base=>{
        const v=layout(base,'f90'),g=v.gauges.speed;
        g.num={x:428,y:259,w:204,h:50,align:.5};
        g.box={x:428,y:230,w:204,h:80};
        g.idle=Object.assign({},g.idle,{x:420,y:254,w:220,em:31});
        g.label={x:486,y:231,w:88,h:26,align:'center',color:'#f0f3f9',text:'km/h'};
        v.turn={x:809,y:151,w:302,h:75};
        v.shade={x:796,y:149,w:328,h:133,a:.7,withCard:true};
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
    scene.trip=trip;
    scene.sign={x:688,y:492,w:76,h:76};
    scene.limits={bmw:{x:573,y:497},camera:{x:676,y:493}};
    Object.assign(scene.boxes,{ban:[688,492,76,76],next:[1270,486,66,100],side:[862,553,196,36]});
}
module.exports={FS,sample,face,configure};
