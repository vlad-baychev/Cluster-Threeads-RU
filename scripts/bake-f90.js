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
    radial('sky','344158','151b28')+radial('face','090b15','111624')+radial('shine','86abdb','29518a')+
    radial('shadow','000000','000000')+'</defs>';
function ellipse(x,y,rx,ry,c,o) {
    return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="url(#'+c+')" opacity="'+o+'"/>';
}
function background() {
    let v=ellipse(960,345,1260,485,'sky',.59)+ellipse(960,450,485,199,'sky',.8);
    for(const x of [530,1390]) {
        v+=ellipse(x,390,365,364,'shadow',.85)+ellipse(x,390,288,287,'face',.91);
    }
    return v+paint('M0 80H1920V640H0Z','url(#fade)');
}
function road() {
    let v=paint('M900 454H1020L1326 640H594Z','url(#road)')+
        ellipse(960,461,162,20,'shine',.52)+ellipse(960,471,86,11,'shine',.42);
    for(const right of [false,true]) {
        const d='M907 454Q887 457 856 476L585 644';
        v+='<g'+(right?' transform="translate(1920 0) scale(-1 1)"':'')+'>'+
            paint('M904 454L741 462L496 640H522Z','url(#floor)',.54)+
            paint('M904 456L815 463L510 640H571Z','url(#floor)',.32)+
            line('M908 454L714 462','url(#ring)',3.2,.74)+
            line(d,'url(#side)',19,.13)+line(d,'url(#side)',8,.28)+line(d,'url(#side)',4.2)+
            line('M843 488L575 638','#ceddee',1.8,.28)+'</g>';
    }
    return v;
}
function small(right,alt) {
    const x=right?1722:198, y=541, a=right?52:128, b=right?-52:232;
    let s=line(arc(x,y,99,a,b),'#566474',12,.67)+line(arc(x,y,100,a,b),'#f4f9ff',6);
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
    let s=line(ring(289),'#00030a',13,.6)+line(ring(298),'url(#ring)',1.4,.42)+
        line(ring(287),'url(#ring)',9)+line(ring(283),'#fbfdff',4.4)+line(ring(279),'#c4d4e5',1.8,.4)+
        line(ring(171),'url(#inner)',6)+line(ring(166),'#8fbdce',1.3,.5)+
        line(arc(x,y,176,a+15,b-38),'#668093',1.4,.48);
    if(right) {
        s+=line(arc(x,y,282,a+234*.78,a+234*.88),'#ffb416',8)+
           line(arc(x,y,282,a+234*.88,b),'#ff1241',9)+
           line(arc(x,y,277,a+234*.88,b),'#fa002c',4,.48);
    }
    const divisions=right?25:alt?40:33, group=right?5:alt?4:3;
    for(let i=0;i<=divisions;i++) {
        const t=a+i*234/divisions, major=i%group===0;
        s+=line('M'+xy(x,y,283,t)+'L'+xy(x,y,major?256:274,t),'#f9fcff',major?8:2.6,major?1:.84);
        if(!major)continue;
        const val=right?i/5:alt?i*5:i*10;
        const radius=right?218:val<100?221:215;
        const [cx,cy]=xy(x,y,radius,!right&&i===0?t-7:t).split(' ').map(Number);
        const w=right?37:val<100?24:20;
        s+=digits(val,cx,cy,w,right?33:25,'#f3f6f9');
    }
    if(right) {
        s+='<g transform="translate(1342 279) scale(.8)">'+
            paint('M0 37L21 0H35L14 37Z','#3bceff')+paint('M16 37L37 0H51L30 37Z','#1d4ae1')+
            paint('M32 37L53 0H67L46 37Z','#ff123a')+
            paint('M48 37L69 0H90V19L101 0H121V37H106V12L92 37H75V12L62 37Z','#fcfcff')+'</g>';
    }
    return s;
}
// A soft quarter-size background; hash marks, digits and printed rings stay native.
raster('base',480,140,defs+'<g transform="scale(.25) translate(0 -80)">'+background()+'</g>');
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
