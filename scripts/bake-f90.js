// SPDX-License-Identifier: MIT
'use strict';
// F90 / 6WB. The road is softly sampled, but the glass, machined edges and
// calibrated scale tracks are drawn in panel pixels. No photos at runtime.
const fs=require('fs'),path=require('path');
const {art,raster,paint,line,glyph,gradient,pump}=require('./bake-id8');
const x0=532, y0=397, R=283;
function xy(x,y,r,deg){
    const t=deg*Math.PI/180;
    return (x+Math.cos(t)*r).toFixed(2)+' '+(y+Math.sin(t)*r).toFixed(2);
}
function arc(x,y,r,start,end) {
    return 'M'+xy(x,y,r,start)+'A'+r+' '+r+' 0 '+(Math.abs(end-start)>180?1:0)+' '+(end>start?1:0)+' '+xy(x,y,r,end);
}
function radial(id,c,edge) {
    return '<radialGradient id="'+id+'"><stop stop-color="#'+c+'"/><stop offset="1" stop-color="#'+edge+'" stop-opacity="0"/></radialGradient>';
}
function ellipse(x,y,rx,ry,c,o) {
    return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="url(#'+c+')" opacity="'+o+'"/>';
}
function reflect(right,v){return right?'<g transform="translate(1920 0) scale(-1 1)">'+v+'</g>':v;}
const defs='<defs>'+
    gradient('rim','diag',[[0,'252830'],[8,'868582'],[16,'f9ede0'],[22,'939295'],[31,'49464a'],[40,'bfb4a6'],[48,'fffaf0'],[61,'867d74'],[78,'fbf9ed'],[100,'20232b']])+
    gradient('lip','x',[[0,'dfcab8'],[7,'8b8381'],[15,'363b43'],[29,'636067'],[53,'d5cdbe'],[66,'252531'],[87,'b7a99c'],[100,'413934']])+
    gradient('chrome','y',[[0,'f1f1f1'],[16,'82796f'],[34,'ecefee'],[55,'736e63'],[61,'292e34'],[82,'aaa297'],[94,'e0d1bf'],[100,'746251']])+
    gradient('inner','diag',[[0,'344252'],[21,'647d95'],[29,'d6ebfb'],[41,'526f8a'],[52,'18344a'],[65,'475d73'],[96,'172835']])+
    gradient('fade','y',[[0,'000000'],[9,'000000',.16],[35,'030508',0],[88,'030508',.14],[98,'0e1218'],[100,'0e1218']])+
    gradient('road','y',[[0,'0c1019'],[40,'090c14'],[98,'000105']])+
    gradient('floor','y',[[0,'555966',.75],[32,'262e3d',.87],[75,'151b29',.63],[100,'0d1323',0]])+
    gradient('side','y',[[0,'496080'],[19,'fffaf1'],[42,'fff9f5'],[73,'dbe1ec'],[100,'72839b']])+
    radial('sky','242b39','141e30')+radial('face','010207','000409')+radial('shine','739cd5','233355')+
    gradient('beam','x',[[0,'6f7880',0],[28,'a0b7d5'],[50,'fffffa'],[72,'a0b7d5'],[100,'6f7880',0]])+
    radial('shadow','000000','000000')+radial('white','fffef6','bcb3c4')+'</defs>';
// Narrow, nearly square stencil cuts. A separate set for scale inscriptions
// avoids using the wider, much heavier digital speed font for printed values.
const marks={
    0:'M6 0H63Q69 0 69 6V74Q69 80 63 80H6Q0 80 0 74V6Q0 0 6 0 M13 12V68H56V12Z',
    1:'M9 10L32 0H45V80H31V14L9 22Z',
    2:'M1 0H61Q68 0 68 7V39Q68 45 61 45H14V68H69V80H1V40Q1 33 8 33H55V12H1Z',
    3:'M0 0H61Q68 0 68 7V30Q68 36 62 39Q68 41 68 47V73Q68 80 61 80H0V68H55V46H17V34H55V12H0Z',
    4:'M0 46L42 0H59V45H70V57H59V80H46V57H0Z M15 45H46V12Z',
    5:'M1 0H68V12H14V33H62Q68 33 68 40V73Q68 80 61 80H0V68H55V45H1Z',
    6:'M6 0H68V12H13V33H62Q69 33 69 39V73Q69 80 62 80H6Q0 80 0 74V6Q0 0 6 0 M13 45V68H56V45Z',
    7:'M0 0H68V12L28 80H12L53 12H0Z',
    8:'M6 0H63Q69 0 69 6V32Q69 37 63 39Q69 41 69 46V74Q69 80 63 80H6Q0 80 0 74V46Q0 41 6 39Q0 37 0 32V6Q0 0 6 0 M13 12V33H56V12Z M13 45V68H56V45Z'
};
function digits(val,x,y,w,h,tone) {
    const str=String(val), step=w+Math.round(.16*w);
    return Array.from(str).map((ch,i)=>{
        const dx=(x+(i-(str.length-1)/2)*step-w/2).toFixed(2);
        return '<path fill-rule="evenodd" transform="translate('+dx+' '+(y-h/2)+') scale('+w/69+' '+h/80+')'+
            (ch==='9'?' rotate(180 34.5 40)':'')+'" fill="'+(tone||'#f1f2f4')+'" d="'+marks[ch==='9'?6:ch]+'"/>';
    }).join('');
}
function background(wide) {
    let v=paint('M0 60H1920V660H0Z','#07090f')+ellipse(960,313,1260,440,'sky',.46);
    const cx=wide?480:x0;
    for(const x of [cx,1920-cx]) {
        v+=ellipse(x,y0,380,386,'shadow',.97)+ellipse(x,y0,321,320,'face',1);
        v+=ellipse(x,246,218,156,'sky',.15);
    }
    v+=ellipse(960,337,184,158,'shadow',.78)+ellipse(960,376,126,82,'white',.085);
    v+=ellipse(960,187,190,115,'sky',.3);
    for(const right of [false,true]) {
        v+=reflect(right,ellipse(711,536,205,100,'sky',.48)+ellipse(746,541,137,80,'white',.08));
    }
    return v+(wide?'':paint('M890 459H1030L1326 660H594Z','url(#road)'))+
        paint('M0 60H1920V660H0Z','url(#fade)');
}
function road() {
    let v=ellipse(960,469,255,31,'shine',.34)+ellipse(960,474,112,24,'shine',.4)+
        ellipse(960,478,58,8,'white',.13);
    for(const right of [false,true]) {
        const d='M901 460L580 660';
        v+=reflect(right,paint('M532 505Q709 459 901 460L582 660H479V577Z','url(#floor)',.54)+
            line('M526 506Q709 459 901 460','#7c8eaa',1.8,.56)+
            line('M904 460L576 649','#c1ccdf',2.4,.35)+
            line(d,'#03060a',16,.64)+line(d,'url(#side)',11,.19)+line(d,'url(#side)',7,.26)+
            line(d,'url(#side)',4.4)+line('M908 460L623 658','#9cb0cd',1.6,.38)+
            line('M912 460L867 460','#cbddf1',2,.4));
    }
    return v;
}
// The stepped lip ends below the 0 and 5 ticks, clear of the BMW aperture.
function bezel(right) {
    const rim=(r,a,b)=>arc(x0,y0,r,a,b);
    const lo=126,hi=326;
    let s=line(rim(309,lo,hi),'#000104',22,.93)+line(rim(301,lo,hi),'#40434c',1.8)+
        line(rim(315,lo,hi),'#020407',14)+line(rim(318,lo,hi),'url(#chrome)',2,.7)+
        line(rim(314,lo,hi),'url(#lip)',9)+line(rim(316,lo,hi),'url(#rim)',5.7)+
        line(rim(318,lo,hi-.3),'#fff8ea',1.55,.86)+line(rim(310,lo,hi),'#0c1018',3)+
        line(rim(307,lo,hi-.4),'url(#chrome)',1.3,.57);
    s+=line('M344 655L357 637','url(#rim)',3,.88);
    return reflect(right,s);
}
function dial(right,alt) {
    const x=right?1920-x0:x0,y=y0,a=right?180:126,b=a+234;
    const ring=r=>arc(x,y,r,a,b);
    let s=bezel(right)+line(ring(292),'#10141c',10)+line(ring(293),'url(#inner)',1.6,.67)+
        line(ring(281),'#c3d6e5',8,.085)+line(ring(R),'#f5f5ee',3.3)+
        line(ring(257),'#a6bbce',1.4,.15);
    s+=line(right?arc(x,y,293,151,180):arc(x,y,293,360,389),'url(#side)',1.6,.32);
    // Each segment catches a different reflection around the inner lens.
    const n=right?8:11;
    for(let i=0;i<n;i++) {
        const c=a+234*i/n+.48,d=a+234*(i+1)/n-.48;
        const cut=r=>arc(x,y,r,c,d);
        s+=line(cut(168),'#010408',18)+line(cut(167),'#193144',11,.82)+
            line(cut(168),'url(#inner)',5,.44)+line(cut(168),'#97bfd2',1.3,.82)+
            line(cut(161),'#527185',2,.52)+line(cut(176),'#9ebcd1',1.2,.19);
    }
    s+=line(ring(167),'url(#inner)',2.9,.85)+line(ring(167),'url(#inner)',9,.27);
    for(let i=1;i<n;i++) {
        const t=a+234*i/n;
        s+=line('M'+xy(x,y,160,t)+'L'+xy(x,y,176,t),'#00030b',2.4,.83);
    }
    if(right) {
        // The moving amber arc is drawn by the needle layer.
        s+=line(arc(x,y,280,a+234*.88,b),'#ff0e2e',6.3)+
            line(arc(x,y,276,a+234*.88,b),'#fa002c',5,.19);
    }
    const divisions=right?25:alt?40:33, group=right?5:alt?4:3;
    for(let i=0;i<=divisions;i++) {
        const t=a+i*234/divisions, major=i%group===0;
        if(!major) {
            s+=line('M'+xy(x,y,277,t)+'L'+xy(x,y,270,t),'#c9d4db',1.7,.83);
            continue;
        }
        // Tapered, hollow index marks on the steel track.
        s+=paint('M'+xy(x,y,R+1,t-.96)+'L'+xy(x,y,257,t-.48)+'L'+xy(x,y,257,t+.48)+'L'+xy(x,y,R+1,t+.96)+'Z','#f4f6f7')+
            paint('M'+xy(x,y,R+1.7,t-.42)+'L'+xy(x,y,262,t)+'L'+xy(x,y,R+1.7,t+.42)+'Z','#050913');
        const val=right?i/5:alt?i*5:i*10;
        const radius=right?227:val<100?223:215+13*Math.pow(Math.sin(t*Math.PI/180),4);
        const [cx,cy]=xy(x,y,radius,t).split(' ').map(Number);
        const w=right?35:val<100?24:20.8,h=right?29:25;
        s+=digits(val,cx+1,cy+2,w,h,'#000105');
        s+=digits(val,cx,cy,w,h,'#e1e3df');
    }
    if(right) {
        s+='<g transform="translate(1346 294) scale(.7)">'+
            paint('M0 37L21 0H35L14 37Z','#4abfff')+paint('M16 37L37 0H51L30 37Z','#213eca')+
            paint('M32 37L53 0H67L46 37Z','#ee1235')+
            paint('M48 37L69 0H90V19L101 0H121V37H106V12L92 37H75V12L62 37Z','#f2f7fa')+'</g>';
    }
    return s;
}
function small(right,alt) {
    const x=right?1722:198, y=552, a=right?52:128, b=right?-52:232;
    const frame='M106 445C52 503 59 594 128 640Q177 672 280 681L291 676';
    let s=reflect(right,
        line(frame,'#010205',18)+line(frame,'url(#chrome)',6)+line(frame,'url(#rim)',3.2)+
        line('M108 456C64 516 77 592 132 630Q184 665 273 678','#8e8d92',2,.65)+
        paint('M253 676L272 663L286 680Z','url(#rim)'));
    s+=line(arc(x,y,105,a,b),'#07101b',16)+line(arc(x,y,105,a,b),'#eef2ed',3.5);
    for(let i=0;i<=8;i++) {
        const t=a+(b-a)*i/8;
        s+=line('M'+xy(x,y,105,t)+'L'+xy(x,y,i%4?93:84,t),'#e8ebee',i%4?2:4.7);
    }
    s+=line(arc(x,y,99,right?b:a,right?b+13:a+13),'#ff0e31',6);
    if(right) {
        // Keep the entire can and both labels clear of the main bezel.
        s+='<g transform="translate(1721 427)">'+
            line('M1 12H12L18 17H35L49 8L53 11L38 32H15L9 21H1ZM25 17V7M17 7H33','#e8eff8',3.3)+
            paint('M51 21Q43 30 51 32Q59 30 51 21Z','#e8eff8')+'</g>';
        s+=digits(alt?320:160,x+16,y-65,13.4,17)+digits(alt?122:50,x+18,y+65,13.4,17);
    } else {
        s+=pump(x-47,y-126,40)+paint('M192 435L207 444L192 454Z','#e7eff8')+
            digits(1,x-22,y-67,17,18)+digits(0,x-27,y+65,17,18)+
            digits(1,x-30,y,14,16)+digits(2,x-3,y,14,16)+line('M176 561l12 -18','#ffffff',2.5);
    }
    return s;
}
// Compact dedicated atlases leave enough texture memory for the physical rims.
for(const [id,chars,w,h] of [['speed','0123456789.-%',72,59],['gear','D12345678PRN-',88,67]]) {
    raster(id,w*13,h,Array.from(chars).map((ch,i)=>glyph(ch,i*w+4,2,w-8,h-4)).join(''),true);
}
// Live trip values occupy the three positions above the horizon. Keep their
// pictograms separate so a missing reading leaves its slot completely dark.
const ink='#ecf2fa';
raster('band',332,80,defs+ellipse(166,62,165,18,'shine',.26)+ellipse(166,71,165,10,'white',.28)+
    paint('M0 70H332V72H0Z','url(#beam)')+paint('M16 73H316V74H16Z','url(#beam)',.55));
raster('pace',44,36,line(arc(22,20,14,140,400),ink,3.8)+
    line('M11 19H14M14 12L16 14M22 9V12M30 12L28 14M30 19H33',ink,2)+
    paint('M30 10L24 25Q21 29 18 24Z',ink));
raster('mean',44,36,line('M23 3C21 9 12 16 12 22A10 10 0 0 0 32 22C32 16 26 10 23 3Z',ink,3)+
    line('M8 32L35 6','#172130',6)+line('M8 32L35 6',ink,3));
raster('fuel',44,36,pump(7,4,30));
raster('base',240,75,defs+'<g transform="scale(.125) translate(0 -60)">'+background()+'</g>');
// The soft edge of the CarPlay crop follows the dials and dims under the cue.
raster('mapBase',240,75,defs+'<g transform="scale(.125) translate(0 -60)">'+background(true)+'</g>');
const zlib=require('zlib');
const sky=zlib.inflateSync(Buffer.from(art.mapBase[2],'base64'));
function smooth(lo,hi,n) {
    const t=Math.max(0,Math.min(1,(n-lo)/(hi-lo)));
    return t*t*(3-2*t);
}
for(let y=0;y<75;y++)for(let x=0;x<240;x++){
    const dx=Math.abs(x*8+4-960),py=y*8+64;
    const r=Math.hypot(480-dx,py-397);
    const alpha=smooth(281,317,r)*smooth(160,206,py)*(1-smooth(600,640,py))*
        (1-smooth(292,371,dx))*(.28+.72*smooth(182,308,py));
    sky[4*(y*240+x)+3]=Math.round(255*(1-alpha));
}
art.mapBase[2]=zlib.deflateSync(sky,{level:9}).toString('base64');
// Keep the full road on one removable layer, clear of the BMW lower row.
raster('ribbon',480,112,defs+'<g transform="scale(.5) translate(-480 -436)">'+road()+'</g>');
for(const right of [false,true]) for(const alt of [false,true]) {
    const id=(right?'rev':'drive')+(alt?'US':'');
    if(!right||!alt)raster(id,630,584,defs+'<g transform="translate('+(right?-1084:-206)+' -76)">'+dial(right,alt)+'</g>');
    if(!alt||right)raster(!right?'tank':alt?'oilUS':'oil',236,264,defs+
        '<g transform="translate('+(right?-1624:-60)+' -422)">'+small(right,alt)+'</g>');
}
const out=path.resolve(__dirname,'../apps/threeads_cluster/f90_art.js');
fs.writeFileSync(out,"'use strict';\n// Generated by scripts/bake-f90.js\nmodule.exports = "+JSON.stringify(art,null,2)+';\n');
console.log(out,fs.statSync(out).size);
