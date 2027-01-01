'use strict';
// A separate scene, sharing Threeads' video, signal validation, text and BC logic.
// Dial masks are built once. Only directions change at driving speed.
let graphics;
try { graphics = require('./kit/canvas'); } catch (e) { graphics = require('../../kit/runtime/canvas'); }
const T = require('./turn');
const W = 736, H = 624, CX = 412, CY = 312, Y = 34, RAD = Math.PI / 180;
const RPM_MAX = 5000;
const sign = { x: 713, y: 439, w: 72, h: 72 };
const boxes = {
    cruise: [1057, 159, 181, 39], next: [1141, 449, 66, 100],
    side: [680, 524, 196, 36], ban: [sign.x, sign.y, sign.w, sign.h], bc: [798, 249, 324, 318]
};
function layout(base) {
    const b = base.bc;
    // The camera housing on the G05 obscures the top centre down to about
    // y=140. Keep the whole speed row below it, including units and startup.
    const speed = Object.assign({}, base.gauges.speed, {
        box: { x: 834, y: 150, w: 216, h: 60 },
        num: { x: 834, y: 150, w: 145, h: 60, align: 1 }, max: 300,
        label: { x: 989, y: 175, w: 63, h: 25, text: 'km/h', align: 'left', color: '#dde3eb' },
        idle: Object.assign({}, base.gauges.speed.idle, { x: 850, y: 152, w: 200, em: 36 })
    });
    return Object.assign({}, base, {
        name: 'Classic', slant: null, media: null,
        map: { x: 560, y: 176, w: 800, h: 480, r: 28, vig: 44,
            crop: { src_x: 144, src_y: 0, src_w: 800, src_h: 480 } },
        gauges: { speed, rpm: Object.assign({}, base.gauges.rpm, { max: RPM_MAX }) },
        clock: Object.assign({}, base.clock, { right: 705, w: 120, y: 58, em: 34 }),
        temps: { ext: Object.assign({},base.temps.ext,{ right: 1334, y: 58, w: 126, em: 34 }), oil: base.temps.oil },
        info: Object.assign({}, base.info, { em: 30, y: 663 }),
        warn: Object.assign({}, base.warn, { right: 550, maxW: 480, cy: 684, em: 26 }),
        turn: { x: 715, y: 220, w: 490, h: 84 },
        shade: { x: 578, y: 176, w: 764, h: 222, a: 0.82, withCard: true },
        noPhone: Object.assign({},base.noPhone, { x: 766, w: 388, y: 382, em: 24 }),
        bc: { card: Object.assign({},b.card, { x: 798, y: 249 }),
            dots: b.dots.map(d => [d[0] - 253, d[1] + 25]),
            car: Object.assign({}, b.car, { x: b.car.x - 253, y: b.car.y + 25 }) }
    });
}
function turnCard(base) {
    return {
        arrow: { x: 0, y: 0, w: 82, h: 82 },
        texts: { dist: Object.assign({},base.texts.dist,{ x: 92, y: -3, em: 43 }),
            road: Object.assign({},base.texts.road,{ x: 94, y: 50, w: 380, em: 27 }) },
        strip: Object.assign({},base.strip,{ y: 96, cell: 34, pad: 12, maxW: 490 }),
        trip: Object.assign({},base.trip,{ x: 744, y: 662, w: 432, em: 31 })
    };
}
// The graduations and the live needle use the same calibration.
// Angles start at six o'clock and increase clockwise.
function sweep(value, tach, mph) {
    if (tach) return 300 * Math.min(value, RPM_MAX) / RPM_MAX;
    if (mph) return value * 304 / 180;
    return value <= 60 ? 1.6 * value : value <= 100 ? 96 + 1.2 * (value - 60) : 144 + .8 * (value - 100);
}
function axis(deg) { return [-Math.sin(deg * RAD), Math.cos(deg * RAD)]; }
function clamp(t) { return Math.min(1, Math.max(0, t)); }

// Wide instrument lettering. The coordinates here are outlines in a 100 x 80
// cell. Quadratic corners are flattened once, before the plate is uploaded.
function outline(points) {
    const path = [];
    points.forEach(function(p) {
        if (p.length === 2) { path.push(p); return; }
        const start = path[path.length - 1];
        for (let i=1; i<=7; ++i) {
            const t=i/7, u=1-t;
            path.push([u*u*start[0]+2*t*u*p[0]+t*t*p[2], u*u*start[1]+2*t*u*p[1]+t*t*p[3]]);
        }
    });
    return path;
}
function rect(x,y,w,h,r) {
    return outline([[x+r,y],[x+w-r,y],[x+w,y,x+w,y+r],[x+w,y+h-r],[x+w,y+h,x+w-r,y+h],
        [x+r,y+h],[x,y+h,x,y+h-r],[x,y+r],[x,y,x+r,y]]);
}
const glyphs = [
    [rect(0,0,100,80,22), rect(20,16,60,48,9)],
    [outline([[0,15],[33,0],[53,0],[53,80],[32,80],[32,19],[0,32]])],
    [outline([[1,25],[1,0,25,0],[75,0],[100,0,100,21],[100,29],[100,48,78,49],[28,52],
        [20,53,20,60],[20,64],[99,64],[99,80],[0,80],[0,58],[0,38,22,37],[72,34],
        [80,34,80,27],[80,23],[80,16,71,16],[29,16],[21,16,21,25]])],
    [outline([[1,23],[1,0,26,0],[75,0],[99,0,99,19],[99,26],[99,36,89,39],[100,42,100,53],
        [100,61],[100,80,76,80],[25,80],[0,80,0,57],[20,57],[20,64,29,64],[71,64],
        [80,64,80,56],[80,55],[80,47,70,47],[33,47],[33,32],[69,32],[79,32,79,24],
        [79,16,69,16],[30,16],[21,16,21,23]])],
    [outline([[0,46],[60,0],[86,0],[86,46],[100,46],[100,62],[86,62],[86,80],[66,80],[66,62],[0,62]]),
        outline([[24,46],[66,46],[66,15]])],
    [outline([[3,0],[96,0],[96,16],[22,16],[22,32],[28,28,40,28],[74,28],[100,28,100,49],
        [100,58],[100,80,76,80],[24,80],[0,80,0,58],[20,58],[20,64,30,64],[70,64],
        [80,64,80,56],[80,51],[80,44,70,44],[31,44],[21,44,20,49],[2,49]])],
    [outline([[99,22],[80,22],[79,16,70,16],[31,16],[20,16,20,26],[20,34],[26,29,37,29],
        [75,29],[100,29,100,50],[100,58],[100,80,75,80],[26,80],[0,80,0,56],[0,24],
        [0,0,26,0],[75,0],[99,0,99,22]]),rect(20,44,60,20,8)],
    [outline([[0,0],[100,0],[100,16],[44,80],[17,80],[76,17],[0,17]])],
    [outline([[24,0],[76,0],[99,0,99,20],[99,25],[99,36,89,39],[100,42,100,54],[100,60],
        [100,80,76,80],[24,80],[0,80,0,60],[0,54],[0,42,11,39],[1,36,1,25],[1,20],[1,0,24,0]]),
        rect(21,15,58,17,7),rect(20,46,60,19,7)]
];
glyphs.push(glyphs[6].map(poly => poly.map(p => [100-p[0],80-p[1]])));
function letters(c, text, x, y, h, width, ink) {
    const s = String(text).split(''), sx=width/100, sy=h/80;
    const advance = n => (n==='1' ? .55 : 1)*width;
    const gap=h*.137;
    let left=x-(s.reduce((a,n)=>a+advance(n),0)+(s.length-1)*gap)/2;
    s.forEach(n => {
        c.fillPolys(glyphs[Number(n)].map(poly => poly.map(p=>[left+p[0]*sx,y+(p[1]-40)*sy])),ink);
        left+=advance(n)+gap;
    });
}
// Print the small unit on the tangent of the scale. Render at 3x and
// average the samples to keep the diagonal and Cyrillic letters smooth.
function imprint(c, text, x, y, size, angle) {
    const plate = new graphics.Canvas(510,96), a=angle*RAD, cos=Math.cos(a), sin=Math.sin(a);
    plate.text(text,255,48+size,3*size,'#ffffff',{font:'bold',align:'center',literal:true});
    const stride=plate.w;
    for(let j=-64;j<=64;j++) for(let i=-86;i<=86;i++) {
        const u=(i*cos+j*sin)*3+255, v=(j*cos-i*sin)*3+48;
        if(u<2 || v<2 || u>=508 || v>=94) continue;
        let sum=0;
        for(let l=-1;l<=1;l++) for(let k=-1;k<=1;k++)
            sum+=plate.d[4*((Math.round(v)+l)*stride+Math.round(u)+k)+3];
        if(!sum) continue;
        const b=4*((y+j)*W+x+i);
        c.d[b]=c.d[b+1]=c.d[b+2]=230;
        c.d[b+3]=Math.round(sum/9);
    }
}
function tick(c, cx, d, start, end, w, tone) {
    const point=(r,k)=>[cx+r*d[0]-k*d[1],CY+r*d[1]+k*d[0]];
    const k=w*.5;
    c.fill([point(start,k),point(start,-k),point(end,-k),point(end,k)],tone);
}
function mainScale(c,cx,tach,u,ru,red) {
    const mph = u.speed==='mph', max=tach ? RPM_MAX : mph ? 180 : 300;
    const white='#fbfbfb', soft='#e9e9e9';
    for (let n=0; n<=max; n+=tach ? 100 : mph || n<100 ? 5 : 10) {
        const d=axis(sweep(n,tach,mph));
        const labelled = n % (tach ? 1000 : !mph && n>=100 ? 20 : 10) === 0;
        const middle=tach && n%500===0;
        const step = labelled || middle;
        const long = tach ? labelled : labelled && (n<100 ? n%20===0 : n%40===20);
        tick(c,cx,d,long ? 243 : step ? 248 : 252,265,long ? 5.1 : step ? 3.8 : 3.1,step ? white : soft);
        if (!labelled) continue;
        const prominent = mph ? n%20===0 : n<100 ? n%20===0 || n===50 : n%40===20;
        // Compact secondary markings sit further out near twelve o'clock.
        // On the sides allow for the width of the three-digit labels.
        const r=tach ? 207 : (prominent ? 205 : n===90 ? 224 : 218) - (n>=100 ? Math.abs(d[0])*10 : 0);
        const height=tach ? 31 : prominent ? 20.5 : 14.5;
        const width=tach ? 38 : prominent ? 20 : 14;
        letters(c,tach?n/1000:n,cx+d[0]*r,CY+d[1]*r,height,width,prominent || tach ? white : soft);
    }
    if(tach) {
        // Individual luminous red blocks begin at the same mark as in Threeads.
        for(let n=red;n<max;n+=100) {
            const a=sweep(n,true,false)-180;
            c.arc(cx,CY,268,282,a+.52,a+5.48,white);
        }
    }
    const label=tach ? (ru ? 'об/мин × 1000' : 'rpm × 1000') : (ru && !mph ? 'км/ч' : u.speed);
    imprint(c,label,cx+126,CY+191,tach ? 20 : 22,-33);
}
function secondary(c,cx,tach,u) {
    const side=tach?-1:1;
    const labels=tach ? (u.temp==='F' ? ['122','194','266'] : ['50','90','130']) : ['R','1/2','1/1'];
    for(let i=0;i<=8;i++) {
        const a=(36-4.5*i)*RAD, d=[side*Math.cos(a),Math.sin(a)];
        const major=i%4===0;
        tick(c,cx,d,major ? 367 : 374,389,major?5:3.3,major?'#ffffff':'#cdcdcd');
        if(!major) continue;
        const x=cx+334*d[0],y=CY+334*d[1];
        if(tach) letters(c,labels[i/4],x,y,15,15,'#f9f9f9');
        else c.text(labels[i/4],x,y+8,24,'#f3f3f3',{font:'bold',align:'center',literal:true});
    }
    if (tach) {
        c.text('°'+u.temp,cx-331,CY+61,24,'#eeeeee',{font:'bold',align:'center',literal:true});
        const x=cx-294, y=CY+155;
        const path=ps=>c.polyline(ps.map(p=>[x+p[0],y+p[1]]),2,'#eeeeee');
        path([[-15,-4],[-14,6],[1,6],[12,-5],[17,-3],[12,-9],[2,-4],[-15,-4],[-20,-6],[-20,-1],[-14,3]]);
        path([[-7,-4],[-7,-10]]); path([[-11,-10],[-3,-10]]); c.circle(x+16,y+3,2.4,'#eeeeee');
    } else {
        const x=cx+324, y=CY+53;
        const path=ps=>c.polyline(ps.map(p=>[x+p[0],y+p[1]]),2.4,'#eeeeee');
        path([[-10,9],[-10,-11],[3,-11],[3,9]]); path([[-13,9],[6,9]]); path([[-9,-2],[2,-2]]);
        path([[3,0],[7,0],[7,6],[12,6],[12,-6],[8,-10]]);
    }
}
// Static matte face, two machined chamfers and recessed spindle. The entire
// plate uses one luminance texture, including the lettering and side scale.
function plate(tach, u, ru, red) {
    const cx=tach ? CX : W-CX;
    const c=new graphics.Canvas(W,H);
    const out=Buffer.alloc(W*H);
    mainScale(c,cx,tach,u,ru,red);
    secondary(c,cx,tach,u);
    for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
        const i=y*W+x, dx=x+.5-cx, dy=y+.5-CY, r=Math.sqrt(dx*dx+dy*dy);
        const a=c.d[4*i+3]/255;
        const grain=((x*7+y*13+x*y*3)&7)*.21;
        let v=0;
        if(r<307) {
            const nx=dx/Math.max(1,r), ny=dy/Math.max(1,r);
            const l=nx*.68+ny*.733;
            const key=l*l*l*l;
            const edge=nx*nx;
            if(r<42) {
                const b=ny*.38+nx*.925, shine=b*b*b*b;
                v = 13+11*(1-ny)+grain;
                if(r>24) v=7 + (24+33*key)*clamp(1-Math.abs(r-26)/2)
                    + (62+143*shine+30*ny)*clamp(3.2-Math.abs(r-30.5))
                    + (125-58*ny)*clamp(1-Math.abs(r-28.6))
                    + (57+101*shine)*clamp(1.7-Math.abs(r-34))
                    + 12*clamp((r-35)/7);
            } else if (r<283) {
                // Very shallow falloff across the glass with darker recesses
                // immediately under the cap and the retaining ring.
                v = 25-7*dy/282+grain+(r/282)*4;
                v -= 10*clamp((r-241)/42)+8*clamp((78-r)/36);
                v += (6-3*ny)*clamp(1-Math.abs(r-264)/15);
                v += 2.4*clamp(1-Math.abs(r-238)/1.5);
            } else {
                const b=r-283;
                const band=clamp(b-2)*clamp(14-b);
                const metal=54+80*key+52*edge-13*ny;
                v = 7+(18+44*edge)*clamp(1.6-Math.abs(b-1.6))
                  + band*(.36+.56*clamp(1-Math.abs(b-9)/6))*metal
                  + (50+75*edge)*clamp(2-Math.abs(b-8))
                  + (40+84*key)*clamp(1.9-Math.abs(b-11.6))
                  + (12+26*key)*clamp(2-Math.abs(b-15));
            }
        }
        out[i]=Math.min(255,Math.round(v+(c.d[4*i]-v)*a));
    }
    return out;
}
// Only uniform values change while driving. u_hand.z is 0 for no sample, 1 in range, 2 at
// overrun. Values above the printed scale stay at the end and light the hub.
const FS = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_face;
uniform vec4 u_hand;
uniform vec4 u_aux;
void main(){
    float t=u_hand.w;
    vec2 p=v_uv*vec2(736.,624.)-vec2(324.+88.*t,312.);
    float r=length(p);
    float v=texture2D(u_face,v_uv).r;
    vec3 col=vec3(v,v*.986+.009,v*.975+.017);
    if(r>305.5){
        float a=dot(p,u_aux.xy);
        float b=abs(dot(p,vec2(-u_aux.y,u_aux.x)));
        // Fill from 50 C / reserve towards the live mark. Use the same
        // direction as the marker so the arc cannot drift from the scale.
        float side=step(0.,p.x*u_aux.x);
        float base=.58778525*r-p.y;
        float track=clamp(min(5.-abs(r-397.),min(p.y,base))+.5,0.,1.)*side;
        float level=clamp(p.y-u_aux.y*r+.5,0.,1.)*u_aux.z;
        float f=clamp(min(min(a-362.,403.-a),3.7-b)+.5,0.,1.)*u_aux.z;
        if((t>.5 && abs(p.y)<18.) || (t<.5 && p.y>r*.546)) col*=vec3(1.,.12,.17);
        col=mix(col,mix(vec3(.20,.215,.23),vec3(1.),level),track);
        float alpha=max(track,max(step(.006,v),clamp(306.5-r,0.,1.)));
        gl_FragColor=vec4(mix(col,vec3(1.,.014,.135),f),max(f,alpha));
        return;
    }
    if(t>.5 && p.x>0. && p.y>=r*u_aux.w-3. && p.y<r*.513 && r>237. && r<283.){
        col=mix(col,vec3(v,.018,.128*v+.016),smoothstep(.15,.55,v));
    }
    float d=dot(p,u_hand.xy);
    float k=dot(p,vec2(-u_hand.y,u_hand.x));
    float w=7.8-d*.021;
    float f=min(min(d+25.,263.-d),w-abs(k));
    float valid=min(u_hand.z,1.);
    float a=clamp(f+.5,0.,1.)*valid;
    vec3 red=vec3(.968,.002,.175)+vec3(.032,.122,.066)*clamp(k/w+.3,0.,1.);
    float glow=clamp(1.+f/8.,0.,1.)*valid;
    col*=1.-.52*clamp(1.-abs(k+5.)/(w+5.),0.,1.)*step(-22.,d)*step(d,255.)*valid;
    col+=vec3(.15,0.,.04)*glow*glow;
    if(u_hand.z>1.5 && abs(r-31.)<4.)col=vec3(1.,.012,.09);
    gl_FragColor=vec4(mix(col,red,a),1.);
}`;

// Software counterpart for the desktop preview.
function sample(u, pixels) {
    const h=u.u_hand, a=u.u_aux;
    return function(x,y) {
        const v=pixels[Math.floor(y)*W+Math.floor(x)]/255;
        const p=x-(h[3]?CX:W-CX), q=y-CY, r=Math.sqrt(p*p+q*q);
        let R=v, G=v*.986+.009, B=v*.975+.017;
        if(r>305.5) {
            const d=p*a[0]+q*a[1], k=Math.abs(q*a[0]-p*a[1]);
            const track=p*a[0]>=0 ? clamp(Math.min(5-Math.abs(r-397),q,.58778525*r-q)+.5) : 0;
            const level=clamp(q-a[1]*r+.5)*a[2];
            const f=clamp(Math.min(d-362,403-d,3.7-k)+.5)*a[2];
            if(h[3]?Math.abs(q)<18:q>r*.546) { G*=.12; B*=.17; }
            R+=(.20+.80*level-R)*track;
            G+=(.215+.785*level-G)*track;
            B+=(.23+.77*level-B)*track;
            return [R+(1-R)*f,G+(.014-G)*f,B+(.135-B)*f,Math.max(f,track,v>=.006?1:clamp(306.5-r))];
        }
        if(h[3] && p>0 && q>=r*a[3]-3 && q<r*.513 && r>237 && r<283) {
            const z=clamp((v-.15)/.4), f=z*z*(3-2*z);
            G+=(.018-G)*f; B+=(.128*v+.016-B)*f;
        }
        const d=p*h[0]+q*h[1], k=q*h[0]-p*h[1], w=7.8-d*.021;
        const f=Math.min(d+25,263-d,w-Math.abs(k)), ok=Math.min(1,h[2]), cover=clamp(f+.5)*ok;
        const g=clamp(1+f/8)*ok, s=clamp(k/w+.3);
        const shadow=d>=-22 && d<=255 ? 1-.52*clamp(1-Math.abs(k+5)/(w+5))*ok : 1;
        R=R*shadow+.15*g*g; G*=shadow; B=B*shadow+.04*g*g;
        if(h[2]>1.5 && Math.abs(r-31)<4) { R=1; G=.012; B=.09; }
        return [clamp(R+(.968+.032*s-R)*cover),clamp(G+(.002+.122*s-G)*cover),clamp(B+(.175+.066*s-B)*cover),1];
    };
}
// Feather the guidance against a light map without darkening the dials.
function shade(cr,box) {
    const iw=191, ih=47, data=Buffer.alloc(iw*ih*4);
    for(let y=0;y<ih;y++) for(let x=0;x<iw;x++){
        const i=(y*iw+x)*4;
        const t=clamp(Math.min(x,iw-1-x)/27)*clamp((ih-1-y)/29);
        data[i]=5; data[i+1]=12; data[i+2]=20; data[i+3]=Math.round(255*box.a*t*t*(3-2*t));
    }
    const ref=cr.image({target:'panel',klass:'content',z:1,x:box.x,y:box.y,w:box.w,h:box.h,iw,ih,
        fps:1,sampling:'bilinear',visible:false});
    cr.pixels(ref,null,data);
    return ref;
}
// The stationary graphite backing follows the two lower bezels. The central
// cutout remains clear for the host. This half-resolution texture is uploaded
// once, below the native-resolution dial plates.
function housing(cr) {
    const iw=960, ih=330, px=Buffer.alloc(iw*ih*4);
    for(let i=0;i<iw;i++) {
        const x=i*2+1, d=Math.min(x,1920-x), dx=d-CX;
        const arc=Math.sqrt(Math.max(0,311*311-dx*dx));
        const top= d<CX ? 34 + Math.pow((CX-d)/412,2.4)*254 : 34 + 19*clamp(dx/290);
        const bottom= d<CX ? 655-115*Math.pow((CX-d)/412,1.63) : 655-44*clamp(dx/292);
        for(let j=0;j<ih;j++) {
            const y=j*2+1, dy=y-Y-CY, r=Math.sqrt(dx*dx+dy*dy);
            const i4=4*(j*iw+i);
            if(y>=176 && d>558 && y<656) {
                // Bevel only the side corners, without covering the centre
                // of the map where CarPlay puts its vehicle marker.
                const mask=clamp((d-557)/136)*clamp((y-555)/88);
                const dim=clamp((330-r)/27)*.73;
                // The speed row overlaps the upper edge of the CarPlay video.
                const header=clamp((238-y)/44);
                if (header>0) {
                    const tone=Math.round((14+12*(1-Math.abs(dy)/360))*(1-clamp((342-r)/44)*.84));
                    px[i4]=tone; px[i4+1]=tone+1; px[i4+2]=tone+3;
                }
                const f=Math.max(header,dim,clamp((695-d)/130)*clamp((y-562)/76)*(1-mask));
                px[i4+3]=Math.round(255*f);
                continue;
            }
            const inner=Math.min(y-top, Math.max(bottom-y,Y+CY+arc-y));
            const lip=clamp(1-Math.abs(inner)/3.3);
            const haze=1-Math.abs(dy)/360;
            const edge=clamp((d-4)/45);
            const tone=(inner>0?14+12*haze:5+5*haze)+lip*(57+25*edge);
            const bevel=clamp((inner-1)/5)*clamp((10-inner)/6)*13;
            const shadow=clamp((342-r)/44)*.84;
            const v=Math.round((tone+bevel)*(1-shadow)*edge);
            px[i4]=v; px[i4+1]=v+1; px[i4+2]=v+3; px[i4+3]=255;
        }
    }
    const under=cr.image({target:'panel',klass:'content',z:1,x:0,y:0,w:1920,h:660,iw,ih,
        fps:1,sampling:'bilinear'});
    cr.pixels(under,null,px);
}
function build(th) {
    const cr=th.cr;
    housing(cr);
    th.analogue={};
    cr.on('refused', (op, ref) => {
        if (op === 'animate' && th.analogue.rpm && ref === th.analogue.rpm.ref) refusedRpm(th);
    });
    ['rpm','speed'].forEach(function(key) {
        const tach=key==='rpm';
        const id=cr.asset({target:'panel',format:'r8',w:W,h:H,sampling:'bilinear'});
        cr.pixels(id,null,plate(tach,th.u,th.lang==='ru',th.v.gauges.rpm.red));
        const ref=cr.effect({target:'panel',klass:'content',z:1,x:tach?0:1920-W,y:Y,w:W,h:H,fs:FS});
        cr.bind(ref,'u_face',id);
        th.analogue[key]={ref,tach};
        update(th,key,null);
        auxiliary(th,key,null);
    });
    // The thin red trim steps down beside the camera cutout.
    const c=new graphics.Canvas(864,44);
    const line=[[90,3],[168,3],[174,5],[193,36],[197,39],[201,40],[663,40],[667,39],[671,36],[690,5],[696,3],[774,3]];
    c.polyline(line,5,[240,12,39,34]);
    c.polyline(line,2,'#de2136');
    const rail=cr.image({target:'panel',klass:'content',z:1,x:528,y:102,w:864,h:44,iw:864,ih:44,fps:1});
    cr.pixels(rail,null,Buffer.from(c.d.buffer));
}
function update(th,key,n) {
    const dial=th.analogue[key], mph=th.u.speed==='mph';
    const max=dial.tach ? RPM_MAX : mph ? 180 : 300;
    const valid=Number.isFinite(n) && n>=0 && (dial.tach || n<=max);
    const value=valid ? Math.min(n,max+1) : null;
    if(dial.value===value) return;
    dial.value=value;
    const xy=axis(sweep(value||0,dial.tach,mph));
    const state=valid ? (value>max ? 2 : 1) : 0;
    th.cr.uniform(dial.ref,'u_hand',[xy[0],xy[1],state,dial.tach?1:0]);
}
// The CDS is change-driven. A short gap often follows a long one. Pace
// the sweep for the recent longer gap and carry its current velocity into
// the next segment. No extrapolation beyond the last measured RPM.
function rpmAt(m, now) {
    if (!m.ms || now >= m.start + m.ms) return m.to;
    const t = Math.max(0, now - m.start);
    if (t < m.rise) return m.from + t * (m.entry + (m.cruise - m.entry) * t / (2 * m.rise));
    const remaining = m.ms - t;
    if (remaining < m.brake) return m.to - m.cruise * remaining * remaining / (2 * m.brake);
    return m.to - m.cruise * (remaining - m.brake / 2);
}
function rpmVelocity(m, now) {
    const t = now - m.start;
    if (!m.ms || t < 0 || t >= m.ms) return 0;
    if (t < m.rise) return m.entry + (m.cruise - m.entry) * t / m.rise;
    return m.cruise * Math.min(1, (m.ms - t) / m.brake);
}
function rpmPlan(last, n, now) {
    const to = Number.isFinite(n) && n >= 0 ? Math.min(n, RPM_MAX + 1) : null;
    const age = last ? now - last.received : Infinity;
    const fresh = age >= 0 && age < 2000;
    if (fresh && last.to === to) {
        last.received = now;
        return last;
    }
    const blend = fresh && last.to != null && last.to <= RPM_MAX && to > 0 && to <= RPM_MAX;
    const from = blend ? rpmAt(last, now) : to;
    const m = { from, to, start:now, received:now, ms:0 };
    if (from === to) return m;
    const dt = now - last.start;
    const gap = dt > 320 ? 90 : Math.max(40, Math.min(210, dt));
    m.gap = gap;
    m.prevGap = dt > 320 ? 0 : last.gap || 0;
    m.period = dt > 320 ? gap : Math.max(gap, m.prevGap, last.prevGap || 0,
        (last.period || gap) * .8 + gap * .2);
    const delta = to - from;
    // Tiny fluctuations at idle are visible at the tip of a 263 px hand.
    // Still settle exactly, including quarter-RPM readings.
    const quiet = 170 - 4 * Math.abs(delta);
    // Cruise through the expected arrival. Only brake if it is late.
    m.ms = Math.round(Math.max(60, quiet, m.period + 12));
    m.rise = Math.min(40, m.ms * .3);
    m.brake = 12;
    // Area under the velocity trapezoid equals the requested displacement.
    // Limit the inherited velocity so a reversal never swings past a sample.
    m.entry = delta * Math.min(1.6 / m.ms, Math.max(0, rpmVelocity(last, now) / delta));
    m.cruise = (delta - m.entry * m.rise / 2) / (m.ms - (m.rise + m.brake) / 2);
    return m;
}

// The renderer interpolates vec4 values linearly. Sample the arc in RPM
// space so even a full 300-degree sweep travels through the graduations.
// Integer ms, one animation per dial, no commands per display frame.
function rpmKeys(m) {
    const count = Math.min(m.ms, Math.max(Math.ceil(m.ms / 8), Math.ceil(Math.abs(m.to - m.from) / 48)));
    const keys = [];
    for (let i = 0; i <= count; i++) {
        const t = Math.round(i * m.ms / count);
        const xy = axis(sweep(rpmAt(m, m.start + t), true, false));
        keys.push([t, +xy[0].toFixed(7), +xy[1].toFixed(7), 1, 1]);
    }
    return keys;
}
function stopRpm(th) {
    const d = th.analogue.rpm;
    if (d.timer) clearInterval(d.timer);
    if (d.settle) clearTimeout(d.settle);
    if (d.anim) th.cr.stop(d.ref, d.anim);
    d.timer = d.settle = d.anim = null;
    d.moving = false;
}
function rpmStep(th) {
    const d = th.analogue.rpm, m = d.motion;
    if (!m || !d.moving) return;
    const now = th.rpmNow();
    const done = now >= m.start + m.ms || now < m.start;
    if (!done && (th.cr.blocked || d.anim)) return;
    // stop restores the underlying uniform. Set it before releasing the animation.
    update(th,'rpm',done ? m.to : rpmAt(m,now));
    if (done) stopRpm(th);
}
function localSteps(th) {
    const d = th.analogue.rpm;
    if (th.timers && !d.timer) d.timer = setInterval(() => rpmStep(th), 16);
}
function refusedRpm(th) {
    const d = th.analogue.rpm;
    d.localOnly = true;
    if (!d.anim) return;
    const m = d.motion, now = th.rpmNow();
    update(th,'rpm',rpmAt(m,now));
    stopRpm(th);
    d.moving = now < m.start + m.ms;
    if (d.moving) localSteps(th);
}
function setRpm(th, n) {
    const d = th.analogue.rpm, cr = th.cr;
    const m = rpmPlan(d.motion, th.quarantine ? null : n, th.rpmNow());
    if (m === d.motion) return;
    d.motion = m;
    if (!m.ms) {
        update(th,'rpm',m.to);
        stopRpm(th);
        return;
    }
    d.moving = true;
    if (th.timers && cr.ready && !cr.blocked && !d.localOnly &&
            typeof cr.animate === 'function' && typeof cr.stop === 'function') {
        // A replaced animation starts at the old curve's current angle.
        update(th,'rpm',m.from);
        const id = cr.animate(d.ref, {property:'uniform',name:'u_hand',anim:d.anim,keys:rpmKeys(m)});
        if (id) {
            if (d.timer) clearInterval(d.timer);
            if (d.settle) clearTimeout(d.settle);
            d.timer = null;
            d.anim = id;
            d.settle = setTimeout(() => rpmStep(th), m.ms + 24);
            return;
        }
        d.localOnly = true;
    }
    if (d.anim) {
        update(th,'rpm',m.from);
        stopRpm(th);
        d.moving = true;
    }
    localSteps(th);
}
function auxiliary(th,key,n) {
    const dial=th.analogue[key];
    const valid=Number.isFinite(n) && (dial.tach ? n>=-40 && n<=200 : n>=0 && n<=100);
    const t=valid ? clamp(dial.tach?(n-50)/80:n/100) : null;
    if(t===dial.aux) return;
    dial.aux=t;
    const a=36*(1-(t||0))*RAD;
    const red = dial.tach ? axis(sweep(th.v.gauges.rpm.red,true,false))[1] : 0;
    th.cr.uniform(dial.ref,'u_aux',[(dial.tach?-1:1)*Math.cos(a),Math.sin(a),valid?1:0,red]);
}
function trackLayer(th) {
    const fonts=th._fonts();
    if(!fonts || !fonts.small) return 0;
    const h=th.fonts.small.px(29);
    return th.cr.text({target:'panel',klass:'overlay',z:2,x:76,y:664,w:478,h,
        font:fonts.small,size:h,color:[.86,.89,.95,1],align:'left',max:48,visible:false,text:''});
}
function media(th) {
    const m=th.classicTrack;
    const mode=th.bcState && th.bcState.mode;
    // In M Sport the BC cards have their own area. Keep the explicit empty
    // page and the priority of BMW warnings in the lower strip.
    const show=m && m.show && m.title && !th.warnIn && (!mode || (th.msport && mode!==3)) && !(th.msport && th.quarantine);
    if(!th.refs.track && (!show || !th._fonts())) return;
    const f=th.fonts.small;
    let txt=show?T.fit(T.clean([m.song || m.title,m.artist].filter(Boolean).join('  ·  ')),472,x=>f.width(x,29)):'';
    if(th.msport && !th._panelRequest('track',txt)) txt='';
    if(txt===th.trackShown) return;
    if(!th.refs.track) th.refs.track=trackLayer(th);
    if(txt) {
        const sent=th.cr.setText(th.refs.track,txt);
        if(th.msport && !sent) {
            th._panelEvent(th.refs.track,'error');
            return;
        }
    }
    th.cr.set(th.refs.track,{visible:!!txt});
    th.trackShown=txt;
}
module.exports={layout,turnCard,sign,boxes,shade,build,update,auxiliary,trackLayer,media,sweep,FS,sample,rpmPlan,rpmAt,setRpm,rpmStep,stopRpm};
