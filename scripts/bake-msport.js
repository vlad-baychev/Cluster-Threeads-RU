'use strict';
// Offline vector originals for the M Sport panel. Run on a PC with @resvg/resvg-js 2.6.2.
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
  '0':'M22 0H78Q100 0 100 22V58Q100 80 78 80H22Q0 80 0 58V22Q0 0 22 0 M30 17Q22 17 22 25V55Q22 63 30 63H70Q78 63 78 55V25Q78 17 70 17Z',
  '1':'M24 13L50 0H70V80H47V22L24 31Z',
  '2':'M2 23Q2 0 26 0H76Q99 0 99 19V28Q99 45 78 47L31 52Q23 53 23 60V63H98V80H1V59Q1 40 23 37L70 32Q77 31 77 25V23Q77 17 70 17H31Q24 17 24 24V26H2Z',
  '3':'M1 22Q1 0 23 0H76Q98 0 98 18V25Q98 36 87 39Q100 42 100 54V61Q100 80 78 80H23Q0 80 0 60V55H22Q22 63 31 63H70Q78 63 78 56V54Q78 47 69 47H34V32H69Q76 32 76 25V23Q76 17 69 17H31Q23 17 23 25H1Z',
  '4':'M2 49L55 0H86V48H100V65H86V80H64V65H2Z M27 48H64V15Z',
  '5':'M4 0H96V17H24L23 31Q27 28 38 28H76Q100 28 100 48V59Q100 80 77 80H24Q1 80 1 61V56H23Q23 64 32 64H69Q78 64 78 56V52Q78 44 69 44H32L24 47H2Z',
  '6':'M97 22H76Q75 16 69 16H32Q22 16 22 27V34Q27 29 38 29H75Q100 29 100 49V59Q100 80 76 80H24Q0 80 0 57V24Q0 0 25 0H74Q97 0 97 19Z M31 45Q22 45 22 53V56Q22 64 31 64H69Q78 64 78 56V53Q78 45 69 45Z',
  '7':'M0 0H99V18L49 80H22L74 18H0Z',
  '8':'M24 0H76Q98 0 98 18V26Q98 35 88 39Q100 42 100 54V60Q100 80 77 80H23Q0 80 0 60V54Q0 42 12 39Q2 35 2 26V18Q2 0 24 0 M31 16Q23 16 23 24Q23 32 31 32H69Q77 32 77 24Q77 16 69 16Z M31 47Q22 47 22 55Q22 64 31 64H69Q78 64 78 55Q78 47 69 47Z',
  P:'M0 0H76Q100 0 100 22V36Q100 58 76 58H24V80H0Z M24 18V40H67Q76 40 76 32V26Q76 18 67 18Z',
  D:'M0 0H70Q100 0 100 28V52Q100 80 70 80H0Z M23 18V62H64Q77 62 77 50V30Q77 18 64 18Z',
  N:'M0 0H30L78 54V0H100V80H71L22 26V80H0Z',
  R:'M0 0H75Q99 0 99 21V32Q99 48 84 51L102 80H75L59 54H23V80H0Z M23 18V37H68Q76 37 76 30V25Q76 18 68 18Z',
  '-':'M15 31H85V49H15Z'
};
function glyph(ch,x,y,w,h,tone) {
    const turn = ch==='9' ? ' rotate(180 50 40)' : '';
    return `<path fill="${tone||'white'}" fill-rule="evenodd" transform="translate(${x} ${y}) scale(${w/100} ${h/80})${turn}" d="${paths[ch==='9'?'6':ch]||''}"/>`;
}
for(const [id,alphabet] of [['speed','0123456789.-%'],['gear','D12345678PRN-']]) {
    const w=148,h=128;
    raster(id,w*13,h,Array.from(alphabet).map((ch,i)=>glyph(ch,i*w+6,3,w-12,h-6)).join(''),true);
}
function gradient(id,dir,stops) {
    const points=stops.map(s=>`<stop offset="${s[0]}%" stop-color="#${s[1]}" stop-opacity="${s.length===3?s[2]:1}"/>`).join('');
    return `<linearGradient id="${id}" x1="0%" y1="0%" x2="${dir==='y'?0:100}%" y2="${dir==='x'?0:100}%">${points}</linearGradient>`;
}
function line(d,c,w,a) { return `<path d="${d}" stroke="${c}" stroke-width="${w}" stroke-opacity="${a||1}" fill="none"/>`; }
function paint(d,c,a) { return `<path d="${d}" fill="${c}" opacity="${a||1}"/>`; }
// The centre of the blue header clears both the top sensor and speed display.
// Draw the three bars and M as a single 164 x 48 mark in the existing shell.
function sportMark() {
    const bars = ['#52d4ff','#102b92','#ff193d'].map((c,i) =>
        paint(`M${24+22*i} 0h20L${20+22*i} 48h-20Z`,c)).join('');
    const letter = paint('M90 0H120V24L132 0H164V48H142V16L126 48H100V16L84 48H66Z','#ffffff');
    return '<g transform="translate(878 166)">'+bars+letter+'</g>';
}
const defs=gradient('blue','y',[[0,'0584ff'],[7,'0054ef'],[27,'002eaa'],[52,'00123c'],[76,'00277f'],[96,'004ce0'],[100,'0539ad']])+
 gradient('glass','y',[[0,'0e71ff'],[18,'013ddf'],[37,'00134f'],[58,'000b26'],[75,'00174f'],[100,'0057e5']])+
 gradient('shade','x',[[0,'00000a',.6],[24,'000825',0],[64,'000825',0],[100,'02061a',.57]])+
 gradient('rim','x',[[0,'061946'],[10,'378bff'],[35,'b7f4ff'],[63,'1873ef'],[100,'014eff']])+
 gradient('band','x',[[0,'071842'],[35,'020712'],[100,'000003']])+
 gradient('rail','x',[[0,'2a0007'],[32,'820017'],[68,'52000d'],[100,'180006']])+
 gradient('floor','x',[[0,'061324',0],[52,'34629e',.38],[100,'07132e',0]]);
raster('glass',408,240,`<defs>${defs}</defs><rect width="408" height="240" fill="url(#glass)"/><rect width="408" height="240" fill="url(#shade)"/>`);
// The aperture stays inside the 864 x 480 live host. Leave a solid blue
// margin by the D4 atlas and by all three speed digits.
const pane='M98 145H1132L1243 338L1093 606H78L16 494V291Z';
const hole='M99 146H845L756 310L726 496L666 605H79L17 494V291Z';
const dash='M846 145H1270V607H665L726 496L756 310Z';
let panel=`<defs>${defs}<clipPath id="instrument"><path d="${dash}"/></clipPath><clipPath id="window"><path d="${pane}"/></clipPath></defs>`;
panel+=`<path fill="black" fill-rule="evenodd" d="M0 134H880V622H0Z ${hole}"/>`;
panel+=`<g clip-path="url(#window)">`;
panel+='<g clip-path="url(#instrument)">';
panel+=paint(dash,'url(#blue)');
panel+=paint(dash,'url(#shade)');
panel+=paint('M1143 144L892 607H1100L1255 327Z','#001458',.32);
panel+=paint('M838 143H1138L1165 190L810 194Z','#008bff',.12);
panel+=paint('M786 234L1191 234L1101 399H695Z','url(#band)');
panel+=line('M786 234H1191L1101 399H695','#041536',4);
panel+=line('M695 400H1101L1191 235','#318afa',2,.55);
panel+=line('M677 401H1099L1147 315','#66b0ff',1,.55);
panel+=line('M1001 590L1187 243','#000927',2,.54);
panel+=line('M1004 590L1190 243','#609bff',1,.36);
panel+='</g>';
panel+=line('M844 145L754 310L724 496L663 607','#020923',9,.44);
panel+=line('M846 145L756 310L726 496L665 607','#0280ff',2,.92);
panel+=line('M96 151H1133','#a6f2ff',2,.32);
panel+=sportMark();
panel+='</g>'+line(pane,'#031339',6)+line(pane,'url(#rim)',2);
panel+=line('M80 612H1095L1249 338','#003098',3,.8);
panel+=line('M536 624H1109L1368 152','#09367a',3,.6);
panel+=paint('M864 647H1090L1291 647L1550 649H350Z','url(#floor)');
// Tach coordinates are in physical pixels: x=1150 + .56*(588-y).
panel+='<g transform="translate(1150 588) skewX(-29.248826)">';
panel+=paint('M-7 12V-492H112V12Z','#1b010a');
panel+=paint('M0 0V-480H106V0Z','url(#rail)');
panel+=line('M-2 0V-480H106V0Z','#df092d',2,.9);
panel+=line('M3 0V-480','#ff4e69',1,.8);
panel+=line('M85 -1V-478','#27000b',8,.76);
panel+=paint('M94 -422.4H106V-480H94Z','#fa0929');
panel+=paint('M-287 15H106V5H-276Z','#670318');
panel+=line('M-253 10H104','#f8193d',2,.9);
panel+=line('M-289 18H107','#2e162b',1.8);
for(let i=0;i<=50;i++){
    const major=i%10===0,mid=i%5===0,red=i>=44;
    panel+=line(`M110 ${-i*9.6}h${major?26:mid?18:9}`,red?'#ff3e48':major?'#fefeff':'#a3afca',major?4:mid?3:2,major?1:.86);
}
panel+='</g>';
for(let i=0;i<=5;i++) panel+=glyph(String(i),1295+53.76*i,572-96*i,38,32,i===5?'#ff3949':'#f1f5ff');
panel+=line('M1363 95H1538L1548 77','#b31634',2);
panel+=line('M1430 91H1537','#f35564',1);
panel+=line('M1124 615H1257','#411320',2);
// The two instruments share a slash angle with the rev counter.
for(const x of [1488,1680]){
    panel+='<g transform="translate('+x+' 588) skewX(-29.248826)">';
    panel+=paint('M-2 1V-193H26V1Z','#162338');
    panel+=line('M0 0V-192H24V0Z','#76859a',1.5);
    for(let i=0;i<=8;i++) panel+=line(`M-6 ${-i*24}h${i%4?-8:-16}`,i===0&&x===1680?'#fb3246':'#b4c3d6',i%4?2:3);
    if(x===1680) panel+=line('M29 -27v24','#ff273d',4);
    panel+='</g>';
}
// Oil can, hollow grip, filler cap, raised spout and separate drop.
panel+='<g transform="translate(1488 334)" fill="#e7efff">';
panel+='<path fill-rule="evenodd" d="M21 2H43V6H34V12H43L50 19L72 10L78 15L75 18L71 15L51 39Q50 41 47 41H21Q18 41 17 39L4 26Q2 24 2 21V13Q2 10 5 10H15L20 14L23 12H30V6H21ZM7 15V22L15 30V18L13 15Z"/>';
panel+='<path d="M75 23C74 27 69 32 69 36A6 6 0 0 0 81 36C81 32 76 27 75 23Z"/></g>';
panel+=line('M1712 377V343Q1712 339 1716 339H1736Q1740 339 1740 343V377M1706 377H1746M1714 356H1738M1740 359Q1749 359 1749 365V369Q1749 375 1754 375Q1759 375 1759 370V350L1748 339M1758 350V356H1754L1750 351V344','#e7efff',3.5);
panel+=line('M140 647H1810','url(#floor)',2);
// Bake at native resolution. Static labels are localized by the vehicle font at load time.
raster('shell',560,248,'<g transform="scale(.5) translate(0 -134)">'+panel+'</g>');
raster('plate',712,552,'<g transform="translate(-1120 -72)">'+panel+'</g>');
const output=path.resolve(__dirname,'../apps/threeads_cluster/msport_art.js');
fs.writeFileSync(output, "'use strict';\n// Generated by scripts/bake-msport.js. Width, height, deflated pixels.\nmodule.exports = "+JSON.stringify(art,null,2)+';\n');
console.log(output,fs.statSync(output).size);
