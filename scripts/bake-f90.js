// SPDX-License-Identifier: MIT
'use strict';
// Static engraved scales. Runtime needles use exactly these angles and centres.
const fs=require('fs'),path=require('path');
const {art,raster,paint,line,digits,gradient,pump,oil}=require('./bake-id8');
delete art.speed; delete art.gear;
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
const defs='<defs>'+
    gradient('ring','diag',[[0,'516170'],[14,'f6fcff'],[38,'a6b0bd'],[46,'ffffff'],[63,'68778a'],[74,'c7d1de'],[93,'647285'],[100,'131928']])+
    gradient('inner','x',[[0,'405266'],[22,'7094ab'],[36,'c9e6f4'],[58,'91b8cb'],[82,'486780'],[100,'293a4c']])+
    gradient('fade','y',[[0,'000000'],[13,'000000',0],[90,'000000',0],[100,'000000']])+
    gradient('road','y',[[0,'0b101e'],[23,'192130'],[75,'202738'],[100,'0c101c',0]])+
    gradient('floor','x',[[0,'2a3749',0],[33,'566d8d'],[73,'202e47'],[100,'1d344c',0]])+
    gradient('side','y',[[0,'93b2d8'],[31,'f6f9ff'],[70,'d5e0f6'],[100,'738ba5',0]])+
    radial('sky','2c3343','161d2e')+radial('face','090b15','111624')+radial('shine','86abdb','29518a')+
    gradient('beam','x',[[0,'394357',0],[26,'92a9c5'],[50,'fffff6'],[74,'92a9c5'],[100,'394357',0]])+
    radial('shadow','000000','000000')+radial('white','fffef6','bcb3c4')+'</defs>';
function ellipse(x,y,rx,ry,c,o) {
    return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="url(#'+c+')" opacity="'+o+'"/>';
}
// Smoked glass with an illuminated horizon and brushed shoulders.
// The space below the instrument hood stays free for live guidance.
function background() {
    let v=paint('M0 80H1920V640H0Z','#0a0d16')+ellipse(960,330,1270,485,'sky',.46);
    for(const x of [530,1390]) {
        v+=ellipse(x,390,345,338,'shadow',.85)+ellipse(x,390,295,295,'face',1);
        v+=ellipse(x,245,268,146,'sky',.15);
    }
    v+=ellipse(960,345,174,124,'white',.13)+ellipse(960,456,492,110,'shine',.19);
    v+=paint('M757 78L794 115Q804 125 832 125H1088Q1116 125 1126 115L1163 78Z','#080b11',.63);
    v+=ellipse(960,138,217,39,'shine',.36)+ellipse(960,137,138,12,'white',.36);
    v+=line('M759 137H1161','url(#beam)',4,.83);
    return v+paint('M0 80H1920V640H0Z','url(#fade)');
}
function road() {
    let v=paint('M898 454H1022L1326 640H594Z','url(#road)')+
        ellipse(960,461,162,20,'shine',.31)+ellipse(960,473,91,16,'shine',.51)+
        ellipse(960,467,64,5,'shine',.35);
    for(const right of [false,true]) {
        const d='M920 453Q900 453 866 474L590 639';
        v+='<g'+(right?' transform="translate(1920 0) scale(-1 1)"':'')+'>'+
            ellipse(726,549,210,108,'sky',.64)+
            paint('M904 454L741 462L496 640H570Z','url(#floor)',.33)+
            line('M920 453Q820 451 708 467','url(#inner)',4,.53)+
            line(d,'#050813',23,.47)+line(d,'url(#side)',15,.12)+
            line(d,'url(#side)',9,.38)+line(d,'url(#side)',5.5)+
            line('M843 488L575 638','#ceddee',1.8,.22)+'</g>';
    }
    return v;
}
function small(right,alt) {
    const x=right?1722:198, y=541, a=right?52:128, b=right?-52:232;
    let s=line(arc(x,y,102,a,b),'url(#ring)',10,.59)+line(arc(x,y,100,a,b),'#faf9f0',5.3);
    for(let i=0;i<=8;i++) {
        const t=a+(b-a)*i/8;
        s+=line('M'+xy(x,y,100,t)+'L'+xy(x,y,i%4?90:78,t),'#f2f6ff',i%4?2:6);
    }
    s+=line(arc(x,y,100,right?b:a,right?b+13:a+13),'#ff0f36',7);
    if(right) {
        s+=oil(x-22,y-125)+digits(alt?320:160,x+3,y-78,15,17)+digits(alt?122:50,x+2,y+78,15,17);
    } else {
        s+=pump(x-19,y-129,39)+digits(1,x,y-78,18,19)+digits(0,x,y+78,18,19)+
            digits(1,x-7,y,14,16)+digits(2,x+17,y,14,16)+line('M197 550l12 -18','#ffffff',2.4);
    }
    return s;
}
function dial(right,alt) {
    const x=right?1390:530,y=390,a=right?180:126,b=a+234;
    const ring=r=>arc(x,y,r,a,b);
    let s=line(ring(290),'#02040a',17,.86)+line(ring(298),'url(#ring)',2.3,.55)+
        line(ring(293),'url(#ring)',3.7,.34)+line(ring(286),'url(#ring)',9)+
        line(ring(284),'#fffef2',4.5,.96)+line(ring(281),'#e9edf4',1.6,.57)+
        line(ring(277),'#b6cad6',7,.052)+line(ring(171),'url(#inner)',5.5)+
        line(ring(166),'#a1cbd9',1.25,.36)+line(arc(x,y,180,a+14,b-34),'#7a92a2',1.55,.55)+
        line(arc(x,y,176,a+17,b-41),'#486274',2.4,.51);
    if(right) {
        s+=line(arc(x,y,282,a+234*.78,a+234*.88),'#ffb416',8)+
           line(arc(x,y,282,a+234*.88,b),'#ff1241',9)+
           line(arc(x,y,277,a+234*.88,b),'#fa002c',4,.48);
    }
    const divisions=right?25:alt?40:33, group=right?5:alt?4:3;
    for(let i=0;i<=divisions;i++) {
        const t=a+i*234/divisions, major=i%group===0;
        s+=line('M'+xy(x,y,283,t)+'L'+xy(x,y,major?260:275,t),'#f8f7ed',major?6.6:2.5,major?1:.76);
        if(!major)continue;
        const val=right?i/5:alt?i*5:i*10;
        const radius=right?221:val<100?222:217;
        const [cx,cy]=xy(x,y,radius,!right&&i===0?t-7:t).split(' ').map(Number);
        const w=right?38:val<100?26:21;
        s+=digits(val,cx+.8,cy+2,w,right?31:24,'#02040b');
        s+=digits(val,cx,cy,w,right?31:24,'#efeee4');
    }
    if(right) {
        s+='<g transform="translate(1342 279) scale(.8)">'+
            paint('M0 37L21 0H35L14 37Z','#3bceff')+paint('M16 37L37 0H51L30 37Z','#1d4ae1')+
            paint('M32 37L53 0H67L46 37Z','#ff123a')+
            paint('M48 37L69 0H90V19L101 0H121V37H106V12L92 37H75V12L62 37Z','#fcfcff')+'</g>';
    }
    return s;
}
// A soft one-fifth size background; hash marks, digits and printed rings stay native.
raster('base',384,112,defs+'<g transform="scale(.2) translate(0 -80)">'+background()+'</g>');
raster('ribbon',480,100,defs+'<g transform="scale(.5) translate(-480 -440)">'+road()+'</g>');
for(const right of [false,true]) for(const alt of [false,true]) {
    const id=(right?'rev':'drive')+(alt?'US':'');
    if(!right||!alt)raster(id,600,542,defs+'<g transform="translate('+(right?-1090:-230)+' -90)">'+dial(right,alt)+'</g>');
    if(right)raster(alt?'oilUS':'oil',190,246,
        defs+'<g transform="translate(-1678 -394)">'+small(true,alt)+'</g>');
    if(!right&&!alt)raster('tank',190,246,defs+'<g transform="translate(-52 -394)">'+small(false,false)+'</g>');
}
const out=path.resolve(__dirname,'../apps/threeads_cluster/f90_art.js');
fs.writeFileSync(out,"'use strict';\n// Generated by scripts/bake-f90.js\nmodule.exports = "+JSON.stringify(art,null,2)+';\n');
console.log(out,fs.statSync(out).size);
