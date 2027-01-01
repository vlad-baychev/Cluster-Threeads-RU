'use strict';
// Offline vector originals for the ID8 and F90 panel. Run on a PC with @resvg/resvg-js 2.6.2.
// No SVG parser, extra fonts or native dependencies on MGU.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Resvg } = require('@resvg/resvg-js');
const art = {};
function raster(id,w,h,body,alpha) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`;
    const px = new Resvg(svg, {font:{loadSystemFonts:false}}).render().pixels;
    const data = alpha ? Buffer.alloc(w*h) : Buffer.from(px);
    if (alpha) for(let i=0;i<w*h;i++) data[i]=px[i*4+3];
    // resvg gives premultiplied colours. cluster-render takes straight RGBA.
    else for(let i=0;i<data.length;i+=4) if (data[i+3] && data[i+3]<255) {
        for(let k=0;k<3;k++) data[i+k]=Math.min(255,Math.round(data[i+k]*255/data[i+3]));
    }
    art[id]=[w,h,zlib.deflateSync(data,{level:9}).toString('base64')];
}
const paths = {
  '0':'M7 0H93Q100 0 100 7V73Q100 80 93 80H7Q0 80 0 73V7Q0 0 7 0 M23 17V63H77V17Z',
  '1':'M24 13L50 0H70V80H47V22L24 31Z',
  '2':'M2 23Q2 0 26 0H76Q99 0 99 19V28Q99 45 78 47L31 52Q23 53 23 60V63H98V80H1V59Q1 40 23 37L70 32Q77 31 77 25V23Q77 17 70 17H31Q24 17 24 24V26H2Z',
  '3':'M1 22Q1 0 23 0H76Q98 0 98 18V25Q98 36 87 39Q100 42 100 54V61Q100 80 78 80H23Q0 80 0 60V55H22Q22 63 31 63H70Q78 63 78 56V54Q78 47 69 47H34V32H69Q76 32 76 25V23Q76 17 69 17H31Q23 17 23 25H1Z',
  '4':'M2 49L55 0H86V48H100V65H86V80H64V65H2Z M27 48H64V15Z',
  '5':'M4 0H96V17H24L23 31Q27 28 38 28H76Q100 28 100 48V59Q100 80 77 80H24Q1 80 1 61V56H23Q23 64 32 64H69Q78 64 78 56V52Q78 44 69 44H32L24 47H2Z',
  '6':'M97 22H76Q75 16 69 16H32Q22 16 22 27V34Q27 29 38 29H75Q100 29 100 49V59Q100 80 76 80H24Q0 80 0 57V24Q0 0 25 0H74Q97 0 97 19Z M31 45Q22 45 22 53V56Q22 64 31 64H69Q78 64 78 56V53Q78 45 69 45Z',
  '7':'M0 0H99V18L49 80H22L74 18H0Z',
  '8':'M24 0H76Q98 0 98 18V26Q98 35 88 39Q100 42 100 54V60Q100 80 77 80H23Q0 80 0 60V54Q0 42 12 39Q2 35 2 26V18Q2 0 24 0 M31 16Q23 16 23 24Q23 32 31 32H69Q77 32 77 24Q77 16 69 16Z M31 47Q22 47 22 55Q22 64 31 64H69Q78 64 78 55Q78 47 69 47Z',
  P:'M0 0H90Q100 0 100 10V44Q100 54 90 54H23V80H0Z M23 17V37H77V17Z',
  D:'M0 0H80Q100 0 100 20V60Q100 80 80 80H0Z M23 17V63H68Q77 63 77 54V26Q77 17 68 17Z',
  N:'M0 0H30L78 54V0H100V80H71L22 26V80H0Z',
  R:'M0 0H75Q99 0 99 21V32Q99 48 84 51L102 80H75L59 54H23V80H0Z M23 18V37H68Q76 37 76 30V25Q76 18 68 18Z',
  '-':'M15 31H85V49H15Z'
};
function glyph(ch,x,y,w,h,tone) {
    const turn = ch==='9' ? ' rotate(180 50 40)' : '';
    return `<path fill="${tone||'white'}" fill-rule="evenodd" transform="translate(${x} ${y}) scale(${w/100} ${h/80})${turn}" d="${paths[ch==='9'?'6':ch]||''}"/>`;
}
for(const [id,alphabet] of [['speed','0123456789.-%'],['gear','D12345678PRN-']]) {
    const w=144,h=116;
    raster(id,w*13,h,Array.from(alphabet).map((ch,i)=>glyph(ch,i*w+6,3,w-12,h-6)).join(''),true);
}
function gradient(id,dir,stops) {
    const points=stops.map(s=>`<stop offset="${s[0]}%" stop-color="#${s[1]}" stop-opacity="${s.length===3?s[2]:1}"/>`).join('');
    return `<linearGradient id="${id}" x1="0%" y1="0%" x2="${dir==='y'?0:100}%" y2="${dir==='x'?0:100}%">${points}</linearGradient>`;
}
function line(d,c,w,a) { return `<path d="${d}" stroke="${c}" stroke-width="${w}" stroke-opacity="${a||1}" fill="none"/>`; }
function paint(d,c,a) { return `<path d="${d}" fill="${c}" opacity="${a||1}"/>`; }

function digits(val,x,y,w,h,tone) {
    const str=String(val), step=w+Math.round(.1*w);
    return Array.from(str).map((ch,i)=>glyph(ch,x+(i-(str.length-1)/2)*step-w/2,y-h/2,w,h,tone)).join('');
}
function mirror(s) { return '<g transform="translate(1920 0) scale(-1 1)">'+s+'</g>'; }
function defs() {
    return '<defs>'+
        gradient('facet','y',[[0,'1b4162'],[32,'0c2239'],[62,'0e2136'],[100,'193b5b']])+
        gradient('edge','y',[[0,'30648c'],[32,'152d49'],[79,'102742'],[100,'28577c']])+
        gradient('blue','x',[[0,'43a9fb'],[35,'b1e3ff'],[90,'448ad1'],[100,'75cbff']])+
        gradient('red','x',[[0,'ff3955'],[46,'c31940'],[88,'f33b58'],[100,'fb2147']])+
        gradient('bluerail','x',[[0,'163553'],[40,'0a1a2e'],[100,'0e233c']])+
        gradient('redrail','x',[[0,'4b0d1d'],[42,'230813'],[100,'2e0c17']])+
        gradient('blueglow','diag',[[0,'389def'],[35,'11375c'],[93,'000107',0]])+
        gradient('redglow','diag',[[0,'d3133c'],[47,'320517'],[99,'000109',0]])+
        gradient('ice','y',[[0,'3376ae'],[88,'134579',.1],[100,'20518c',0]])+
        gradient('flag','y',[[0,'bc0640'],[68,'a70036'],[100,'720420',0]])+
        gradient('foot','y',[[0,'254973'],[69,'102945'],[100,'173a5d']])+
        '</defs>';
}
function pump(x,y,size) {
    return '<g transform="translate('+x+' '+y+') scale('+size/40+')">'+
        '<path fill="#f3f6fa" fill-rule="evenodd" d="M2 32H5V6Q5 3 8 3H23Q26 3 26 6V32H29V36H2Z M9 7V17H22V7Z"/>'+
        line('M24 19H28Q30 19 30 22V28Q30 32 34 32T38 28V14L32 7','#eef4ff',3)+
        paint('M32 10V16L38 19V14Z','#eef4ff')+'</g>';
}
function oil(x,y) {
    return '<g transform="translate('+x+' '+y+')">'+line('M4 13L0 7H8L15 12H24L38 4L43 7L37 8L26 21H11Z M12 7H23 M17 6V12','#dee6ed',2.4)+
        paint('M44 11Q51 22 44 22Q37 22 44 11Z','#dee6ed')+'</g>';
}
function rail(red,road) {
    const col=red?'red':'blue', hi='url(#'+col+')';
    const outer='M267 108L168 288Q160 302 168 316L319 590Q325 602 339 602H'+(road?'934':'909');
    const inside='M686 108H347Q335 108 328 121L229 301Q222 314 229 327L374 591Q381 602 395 602';
    let d=paint('M285 110H345L228 307L383 600H337L177 311Q172 303 178 297Z','url(#'+col+'rail)')+
        line(outer,hi,13,.1)+line(outer,hi,4.4)+line('M267 108L168 288Q160 302 168 316L319 590',hi,10)+
        line(inside,hi,3)+line('M265 108H686',hi,4)+
        paint('M322 614L825 614L810 634H311Z','url(#'+col+'glow)')+
        line('M327 615H677',hi,1.3,.48);
    if(road)d+=line('M933 603L957 561L719 181',hi,4);
    // White auxiliary gauge, its fill follows the same slope as the outside scale.
    d+=paint('M298 393H322L417 565H393Z','#393a40')+
        line('M288 393L383 565','#a7b0be',3)+line('M288 393L297 409',red?'#fb223f':'#bdc9d4',4)+
        line('M373 548L383 565',red?'#49adff':'#fe223c',4);
    for(let i=0;i<=(red?10:16);i++){
        const y=592-i*464/(red?10:16),x=164+Math.abs(y-302)*.55;
        d+=line('M'+(x+6)+' '+y+'h'+(i%2===0?13:7),red?'#e57c8a':'#77b0dd',i%2===0?2.8:1.55);
    }
    if(red)d+=line('M282 169L262 206','#ffc026',5)+line('M307 125L282 169','#ff2f47',5);
    return red?mirror(d):d;
}
function scale(alt) {
    let d='';
    for(const tach of [false,true]) {
        const labels=tach?[0,1,2,3,4,5]:alt?[0,20,40,60,80,100,130,165,200]:[0,30,60,90,120,150,210,270,330];
        labels.forEach((v,i)=>{
            const y=592-464*i/(labels.length-1), x=164+Math.abs(y-302)*.55;
            const size=tach?34:29;
            d+=digits(v,tach?1920-x+43:x-22-String(v).length*(size+2)/2,y,size,tach?28:23,
                i===0?'#f8faff':tach?'#d18a94':'#91abc6');
        });
    }
    d+=digits(1,345,401,17,20)+digits(0,438,557,18,20)+digits(1,389,480,17,20)+digits(2,418,480,17,20);
    d+=line('M397 492l13 -24','#f7fbff',2.6)+pump(408,504,33);
    for(let i=0;i<3;i++) {
        const v=alt?[122,221,320][i]:[50,105,160][i];
        d+=digits(v,1458+i*44,556-i*78,17,20,'#e1ebf5');
    }
    d+=oil(1440,506);
    return d;
}
function pattern(kind) {
    if(kind==='map')return line('M464 602H1456','#e2f1ff',4);
    const sport=kind==='sport';
    const wing=paint('M286 335L389 150Q396 139 413 139H497L422 276H336L303 335Z','url(#facet)')+
        paint('M506 139H543Q562 139 569 151L645 276H431Z','url(#facet)')+
        paint('M422 376H704L820 572H558Q539 572 531 558Z','url(#facet)');
    let s='<g opacity=".95">'+wing+mirror(wing);
    if(!sport) {
        const pennant=paint('M653 276H756Q773 276 779 289L943 572H830Z','url(#facet)');
        s+=pennant+mirror(pennant)+line('M984 573L1137 302Q1150 277 1167 277H1360 M1004 214L1188 572 M467 97L674 524 M769 279L589 614','#82b0d9',1.8,.22);
    } else {
        const pane='M531 551L777 150Q783 139 796 139H1347L1107 572H561Q543 572 531 551Z';
        s+='<clipPath id="stripe"><path d="'+pane+'"/></clipPath>'+paint(pane,'url(#facet)')+
            '<g clip-path="url(#stripe)">'+paint('M1015 139H1110L991 347H897Z','url(#ice)')+
            paint('M1110 139H1198L1081 347H991Z','#114074',.68)+
            paint('M1198 139H1289L1170 347H1081Z','url(#flag)')+'</g>'+
            line('M564 276H853L692 572 M1020 573L1189 276H1391 M1082 106L1245 396 M710 572H1260','#81abd2',1.8,.26);
    }
    return s+'</g>';
}
function footer(){
    let s=pump(325,665,42);
    for(let i=0;i<6;i++)s+=paint('M'+(789+i*64)+' 649h61l-30 58h-61Z','url(#foot)',i===0||i===5?.78:1);
    return s;
}
function generate(){
    for(const kind of ['road','sport','map']){
        const all='<defs></defs>'+pattern(kind)+rail(false,kind==='road')+rail(true,kind==='road');
        const panel=defs()+'<g transform="translate(0 -80)">'+all+
            '<g transform="translate(86 570) scale(.72)">'+
            '<path d="M0 37L21 0H31L10 37Z M16 37L37 0H47L26 37Z M32 37L53 0H63L42 37Z M48 37L69 0H90V19L101 0H121V37H106V12L92 37H75V12L62 37Z" stroke="#eeeeee" stroke-width="2.7" fill="none"/></g></g>';
        raster(kind,424,280,'<g transform="scale(.5) translate(-536 0)">'+panel+'</g>');
        if(kind==='sport')continue;
        // Outside sections can use the same speed, fuel and temperature artwork.
        for(const alt of [false,true]){
            const body=panel+'<g transform="translate(0 -80)">'+scale(alt)+'</g>';
            for(const right of [false,true]){
                const id=(kind==='map'?'plain':'side')+(right?'R':'L')+(alt?'US':'');
                raster(id,right?448:496,560,'<g transform="translate('+(right?-1384:-40)+' 0)">'+body+'</g>');
            }
        }
    }
    raster('foot',852,64,defs()+'<g transform="translate(-320 -646)">'+footer()+'</g>');
    const out=path.resolve(__dirname,'../apps/threeads_cluster/id8_art.js');
    fs.writeFileSync(out,"'use strict';\n// Generated by scripts/bake-id8.js\nmodule.exports = "+JSON.stringify(art,null,2)+';\n');
    console.log(out,fs.statSync(out).size);
}
if(require.main===module)generate();
module.exports={art,raster,paint,line,digits,glyph,gradient,pump,oil};
