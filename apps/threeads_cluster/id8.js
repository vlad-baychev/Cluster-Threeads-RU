// SPDX-License-Identifier: MIT
'use strict';
// Fixed ID8 and F90 layouts use the M Sport data lifecycle and native RPM animation.
const M = require('./msport');
const C = require('./classic');
const U = require('./units');
const L = require('./layout');
const S = require('./shaders');
const zlib = require('zlib');
const art = require('./id8_art');
const FS = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_rev;
uniform vec2 u_aux;
uniform vec2 u_drive;
float box(float x,float y,float w,float h) {
    return smoothstep(-.8,.8,min(min(x,w-x),min(y,h-y)));
}
void main() {
    float x=1920.*min(v_uv.x,1.-v_uv.x), y=80.+560.*v_uv.y;
    bool rpm=v_uv.x>.5;
    float p=x-164.-abs(y-302.)*.55;
    vec2 v=rpm?u_rev:u_drive;
    float d=y-592.+464.*v.x;
    float fill=box(p-9.,y-115.,48.,487.)*smoothstep(-1.,1.,d);
    float needle=box(p+8.,d+4.,78.,8.);
    float k=1.-smoothstep(0.,35.,abs(p-26.));
    vec3 col=rpm?vec3(.69+.3*k,.02,.14+.08*k):vec3(.065+.12*k,.41+.24*k,.86+.13*k);
    float a=max(needle,fill)*v.y;
    if (a>0.) {
        gl_FragColor=vec4(mix(col,vec3(1.),needle),a);
    } else {
        float level=rpm?u_aux.x:u_aux.y;
        float g=x-298.-(y-393.)*.55, pos=y-565.+172.*level;
        float mark=box(g-1.,pos+2.,22.,4.);
        float f=box(g-1.,y-393.,22.,172.)*smoothstep(-1.,1.,pos);
        gl_FragColor=vec4(mix(vec3(.92,.94,.98),vec3(1.),mark),max(mark,f)*step(0.,level));
    }
}`;
function clamp(n) { return Math.min(1,Math.max(0,n)); }
function smooth(x) { const n=clamp(x);return n*n*(3-2*n); }
function box(x,y,w,h) { return smooth(.5+Math.min(x,w-x,y,h-y)/1.6); }
function sample(u) {
    return (px,py)=>{
        const x=Math.min(px,1920-px),y=80+py,rpm=px>960;
        const p=x-164-Math.abs(y-302)*.55,v=rpm?u.u_rev:u.u_drive,d=y-592+464*v[0];
        const f=box(p-9,y-115,48,487)*smooth(.5+.5*d),n=box(p+8,d+4,78,8),a=Math.max(n,f)*v[1];
        if(a>0){
            const k=1-smooth(Math.abs(p-26)/35);
            const c=rpm?[.69+.3*k,.02,.14+.08*k]:[.065+.12*k,.41+.24*k,.86+.13*k];
            return c.map(b=>b*(1-n)+n).concat(a);
        }
        const level=u.u_aux[rpm?0:1],g=x-298-(y-393)*.55,pos=y-565+172*level;
        const mark=box(g-1,pos+2,22,4),fill=box(g-1,y-393,22,172)*smooth(.5+.5*pos);
        return [.92+.08*mark,.94+.06*mark,.98+.02*mark,level<0?0:Math.max(mark,fill)];
    };
}
function decode(arr) {
    return {w:arr[0],h:arr[1],d:zlib.inflateSync(Buffer.from(arr[2],'base64')),aspect:arr[0]/13/arr[1]};
}
function layout(base,style) {
    const v=C.layout(base),g=v.gauges.speed;
    v.name={id8road:'ID8 Road',id8sport:'ID8 Sport Display',id8map:'ID8 Map view',f90:'F90'}[style];
    v.map={x:580,y:134,w:760,h:480,r:32,vig:38,crop:{src_x:164,src_y:0,src_w:760,src_h:480}};
    g.max=330;
    g.box={x:298,y:286,w:278,h:101};
    g.num={x:298,y:286,w:278,h:72,align:.5};
    g.idle=Object.assign({},g.idle,{x:298,y:301,w:278,em:36});
    g.label={x:394,y:358,w:86,h:30,align:'center',color:'#f1f5ff',text:'km/h'};
    Object.assign(v.clock,{right:226,y:656,w:142,em:37});
    Object.assign(v.temps.ext,{right:1840,y:656,w:151,em:34});
    Object.assign(v.warn,{right:1664,cy:62,maxW:476,em:26});
    v.turn={x:715,y:154,w:490,h:84};
    v.shade={x:610,y:134,w:700,h:226,a:.9,withCard:true};
    return v;
}
function bitmap(th,x,y,img,k,z) {
    const w=img.w,h=img.h;
    const r=th.cr.image({target:'panel',klass:'content',z:z||1,x,y,w:w*k,h:h*k,iw:w,ih:h,sampling:'bilinear',fps:1});
    th.cr.pixels(r,null,img.d);
    return r;
}
function label(th,cv,text,cx,top,w,h,color) {
    cv.blit({w,h,d:th.art.label(text,w,h,color||'#edf2fa','center')},cx-w/2,top);
}
function face(th) {
    const map=th.id8==='id8map',name=map?'plain':'side',ru=th.lang==='ru';
    const plate=map?'map':th.id8==='id8sport'?'sport':'road';
    for (const right of [false,true]) {
        const alt=right?th.u.temp==='F':th.u.speed==='mph';
        const img=decode(art[name+(right?'R':'L')+(alt?'US':'')]);
        const cv=new th.art.Canvas(img.w,img.h);
        cv.d.set(img.d);
        if(right) {
            label(th,cv,ru?'об/мин × 1000':'1/min × 1000',188,1,160,20,'#ca939c');
            label(th,cv,'°'+th.u.temp,66,353,38,22);
        } else label(th,cv,th.tr(th.u.speed),261,1,66,22,'#95bad5');
        bitmap(th,right?1384:40,80,{w:img.w,h:img.h,d:Buffer.from(cv.d.buffer)},1);
    }
    bitmap(th,536,80,decode(art[plate]),2);
    bitmap(th,320,646,decode(art.foot),1);
}
function footer(th) {
    th.bot={};
    const fr=th._fonts();
    if(!fr) return;
    function text(x,w,em,align) {
        const h=th.fonts.small.px(em);
        return th.cr.text({target:'panel',klass:'overlay',z:2,x,y:Math.round(681-h/2),w,h,
            font:fr.small,size:h,color:[1,1,1,1],align,max:24,text:'',visible:false});
    }
    // A single short bitmap keeps the low-fuel colour without three text layers.
    th.refs.range=th.cr.image({target:'panel',klass:'overlay',z:2,x:376,y:656,w:196,h:48,iw:196,ih:48,visible:false});
    th.refs.tail=text(1458,239,28,'center');
}
function values(th,patch) {
    const b=Object.assign(th.bot,patch),u=th.u;
    const p=L.bottomParts(U.dist(b.range,u),null,U.cons(b.cons,u),b.tank,{dist:th.tr(u.dist),cons:th.tr(u.cons)});
    const tail=p.post||p.pre, r=th.refs;
    if(r.tail && tail!==b.tail) {
        if(tail) th.cr.setText(r.tail,tail);
        th.cr.set(r.tail,{visible:!!tail});
        b.tail=tail;
    }
    const warn=L.rangeWarn(b.range),key=p.mid+warn;
    if(r.range && key!==b.mid) {
        if(p.mid) th.cr.pixels(r.range,null,th.art.label(p.mid,196,48,['#ffffff','#ffcc18','#ff3434'][warn],'left'));
        th.cr.set(r.range,{visible:!!p.mid});
        b.mid=key;
    }
}
const track={x:1186,y:42};
function trackLayer(th) {
    const f=th._fonts();
    if(!f) return 0;
    const h=th.fonts.small.px(29);
    return th.cr.text({target:'panel',klass:'overlay',z:2,x:th.scene.track.x,y:th.scene.track.y,w:478,h,
        font:f.small,size:h,color:[.86,.89,.95,1],align:'left',max:48,visible:false,text:''});
}
function update(th,key,n) {
    const s=th.sport, mph=th.u.speed==='mph';
    const q=Number.isFinite(n)&&n>=0?Math.round(n):null;
    if(s.speed===q)return;
    const p=q===null?0:th.id8==='f90'?q/(mph?200:330):
        mph?(q<=100?q/20:q<=130?5+(q-100)/30:6+(q-130)/35)/8:(q<=150?q/30:5+(q-150)/60)/8;
    th.cr.uniform(s.ref,'u_drive',[clamp(p),q===null?0:1]);
    s.speed=q;
}
function power(th,nm,hp) {
    const s=th.sport;
    const value=n=>Number.isFinite(n)&&n>=0&&n<=9999?Math.round(n):null;
    s.nm=value(nm); s.hp=value(hp);
    trip(th);
}
function trip(th) {
    const s=th.sport;
    if(!s)return;
    const hide=th.quarantine||th.ready===false||th.bcCentered;
    if(s.emblem) {
        const show=!th.tripVis&&!hide;
        if(s.show!==show){ th.cr.set(s.emblem,{visible:show});s.show=show; }
    }
    if(!s.power)return;
    if(hide) {
        if(s.displayed) th.cr.set(s.power,{visible:false});
        s.displayed=false;
        return;
    }
    const k=s.nm+'|'+s.hp;
    if(s.last!==k) {
        if(!s.powerRows)s.powerRows=powerRows(th);
        if(!s.powerRows(s.power,s.nm,s.hp)) {
            if(s.displayed)th.cr.set(s.power,{visible:false});
            s.displayed=false;
            return;
        }
        s.last=k;
    }
    if(!s.displayed)th.cr.set(s.power,{visible:true});
    s.displayed=true;
}
// Downsample the speed atlas once per size. Keep each glyph's ink edge for a
// fixed right margin, including narrow 1 and the no-signal dash.
function powerDigits(w) {
    const font=decode(art.speed),cell=font.w/S.CHARS.length,h=Math.round(w/font.aspect);
    const digits={};
    for(const ch of '0123456789-') {
        const start=S.CHARS.indexOf(ch)*cell,d=Buffer.alloc(w*h*4,255);
        let right=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
            let a=0;
            for(let j=0;j<4;j++)for(let i=0;i<4;i++) {
                const row=Math.floor((y+(j+.5)/4)*font.h/h);
                a+=font.d[row*font.w+start+Math.floor((x+(i+.5)/4)*cell/w)];
            }
            d[(y*w+x)*4+3]=Math.round(a/16);
            if(a>0)right=Math.max(right,x+1);
        }
        digits[ch]={w,h,d,right};
    }
    return digits;
}
function powerRows(th) {
    // Store both update rectangles contiguously for a single pixels() call.
    const w=384,h=28,cv=new th.art.Canvas(w,2*h),buf=Buffer.from(cv.d.buffer);
    const rows=[{x:30,y:21,w,h},{x:5,y:91,w,h}],bytes=w*h*4;
    const wide=powerDigits(31),cr=th.cr;
    let narrow,last;
    function draw(i,n) {
        const top=i*h,y=top+2,len=Math.round(clamp((n||0)/(i?500:1000))*267);
        buf.fill(0,i*bytes,(i+1)*bytes);
        for(let j=0;j<24;j++) {
            const dx=15-Math.round(.55*j);
            cv.fillRect(dx,y+j,268,1,j<3||j>20?'#e92048':'#530d24');
            if(len)cv.fillRect(dx,y+j,len,1,j<9?'#ff3656':'#db0230');
            if(n!==null)cv.fillRect(dx+len-2,y+j,6,1,'#ffffff');
        }
        const str=n===null?'-':String(n);
        if(str.length>3&&!narrow)narrow=powerDigits(23);
        const digits=str.length>3?narrow:wide;
        let x=w-2-digits[str[str.length-1]].right;
        for(let j=str.length-1;j>=0;j--) {
            const g=digits[str[j]];
            cv.blit(g,x,top+(h-g.h)/2);
            x-=g.w;
        }
    }
    return (ref,nm,hp)=>{
        const next=[nm,hp],dirty=[];
        for(let i=0;i<2;i++)if(!last||last[i]!==next[i]) {
            draw(i,next[i]);
            dirty.push(rows[i]);
        }
        let ok=false;
        if(last&&typeof cr.frameBytes==='function'&&cr.frameBytes(ref)===482*136*4) {
            const off=dirty[0]===rows[0]?0:bytes;
            ok=cr.pixels(ref,dirty,buf.slice(off,off+dirty.length*bytes));
        }
        // Seed the renderer's image mirror, also used by whole-frame previews.
        if(!ok) {
            const face=new th.art.Canvas(482,136),ru=th.lang==='ru';
            rows.forEach((r,i)=>{
                face.copyRows({w,h,d:buf.slice(i*bytes,(i+1)*bytes)},r.x,r.y);
                label(th,face,i?(ru?'л.с.':'hp'):(ru?'Нм':'Nm'),r.x+413,r.y,56,28,'#ccd8e5');
            });
            ok=cr.pixels(ref,null,Buffer.from(face.d.buffer));
        }
        last=ok?next:null;
        return ok;
    };
}
function build(th) {
    const cr=th.cr, f=th.id8==='f90'?require('./f90'):null;
    const s=th.sport={aux:[-1,-1],nm:null,hp:null};
    if(f)f.face(th,bitmap,label,decode);else face(th);
    s.ref=cr.effect({target:'panel',klass:'content',z:3,x:0,y:80,w:1920,h:560,fs:f?f.FS:FS});
    cr.uniform(s.ref,'u_aux',s.aux.slice());
    cr.uniform(s.ref,'u_rev',[0,0]);s.rev=null;
    update(th,'speed',null);
    cr.on('refused',(op,ref)=>{
        if(op!=='animate'||ref!==s.ref)return;
        s.local=true;
        if(s.anim){M.stopRpm(th);s.moving=true;M.rpmStep(th);}
    });
    const font=decode(f?f.atlases.gear:art.gear);
    const asset=cr.asset({target:'panel',format:'r8',w:font.w,h:font.h,sampling:'bilinear'});
    cr.pixels(asset,null,font.d);
    const x=f?852:1375,y=f?342:286,w=216,h=f?58:72;
    s.gearRef=cr.effect({target:'panel',klass:'overlay',z:2,x,y,w,h,fs:S.DIGITS_FS});
    s.gearAspect=font.aspect;
    cr.bind(s.gearRef,'u_font',asset);
    cr.uniform(s.gearRef,'u_size',[w,h]);
    cr.uniform(s.gearRef,'u_color',[1,1,1,1]);
    M.gear(th,null);
    if(th.id8==='id8sport')s.power=cr.image({target:'panel',klass:'overlay',z:1,
        x:719,y:320,w:482,h:136,iw:482,ih:136,fps:10,visible:false});
    if(!f) {
        const cv=new th.art.Canvas(176,44);
        label(th,cv,th.id8==='id8map'?'MAP':th.id8==='id8sport'?'SPORT':'ROAD',88,4,162,32);
        s.emblem=bitmap(th,872,656,{w:176,h:44,d:Buffer.from(cv.d.buffer)},1);
    }
}
function create(style) {
    const f=style==='f90'?require('./f90'):null;
    const sign={x:1347,y:147,w:76,h:76};
    const scene=Object.assign({},M,{
        track,trackLayer,footer,values,build,update,trip,power,
        digitAtlas:()=>decode(f?f.atlases.speed:art.speed),
        layout:base=>layout(base,style),
        sign,assist:{x:343,y:48,w:152,h:47},limits:{bmw:{x:650,y:630},camera:{x:1434,y:147}},
        boxes:{cruise:[501,48,222,47],next:[1520,137,66,100],side:[862,590,196,36],
            ban:[sign.x,sign.y,sign.w,sign.h],bc:[798,249,324,318]}
    });
    if(f) f.configure(scene,layout);
    return scene;
}
module.exports={create,FS,sample};
