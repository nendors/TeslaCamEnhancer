'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),e=require('../dist/enhance.js');
const settings=name=>Object.fromEntries(['brightness','contrast','shadow','highlight','denoise'].map((k,i)=>[k,e.presets[name][i]]));
const img=(w,h,fn)=>({width:w,height:h,data:Uint8ClampedArray.from(Array.from({length:w*h},(_,i)=>fn(i%w,Math.floor(i/w))).flatMap(p=>[...p,255]))});
const grey=(im,x,y)=>im.data[(y*im.width+x)*4];
const sd=xs=>{const m=xs.reduce((a,b)=>a+b)/xs.length;return Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/xs.length)};
test('original mode is byte-for-byte no-op before watermark and optional resizing',()=>{
 const a=img(8,8,(x,y)=>[x*33,y*30,(x+y)*17]);const old=a.data.slice();e.apply(a,settings('original'));assert.deepEqual(a.data,old);assert.equal(e.active(settings('original')),false);
});
test('night tone retains black, reveals dark details, and preserves bright-light range',()=>{
 const adj=e.uniforms(settings('night'));
 const values=[0,.012,.035,.06,.1,.2,.35,.5,.75,.88,.98,1],out=values.map(y=>e.tone(y,...adj));
 assert.equal(out[0],0);assert.ok(out[4]>.15&&out[5]>.28);assert.ok(out[9]<.92&&out[11]>.90);
 assert.ok(out.every((x,i)=>i===0||x>out[i-1]),JSON.stringify(out));
 assert.ok(out[3]-out[2]>.025);
 for(let i=0;i<=100;i++){const a=e.pixel(i/100,.03,.01,adj);assert.ok(a.every(v=>v>=0&&v<=1&&Number.isFinite(v)));}
});
test('dark-only edge-aware spatial denoise lowers noise while preserving strong edges',()=>{
 const frame=img(64,24,(x,y)=>{const n=(x*29+y*17)%11-5,base=x<32?24:201;return [base+n,base-n,base+n]});
 const noNoise={...frame,data:frame.data.slice()},withNoise={...frame,data:frame.data.slice()};
 e.apply(noNoise,{...settings('night'),denoise:0});e.apply(withNoise,settings('night'));
 const sample=a=>Array.from({length:20},(_,y)=>Array.from({length:25},(_,x)=>grey(a,x+3,y+2))).flat();
 assert.ok(sd(sample(withNoise))<sd(sample(noNoise))*.85,JSON.stringify([sd(sample(noNoise)),sd(sample(withNoise))]));
 assert.ok(grey(withNoise,32,12)-grey(withNoise,31,12)>100);
 for(let y=0;y<frame.height;y++)for(let x=33;x<64;x++)assert.ok(Math.abs(grey(noNoise,x,y)-grey(withNoise,x,y))<=1);
});
test('default UI has original visual mode and source dimensions; denoise is opt-in, not in main panel',()=>{
 const fs=require('node:fs'),html=fs.readFileSync('dist/index.html','utf8'),app=fs.readFileSync('dist/app.js','utf8');
 assert.match(html,/data-preset="original" class="active"/);assert.match(html,/value="original" selected>原始分辨率/);assert.match(app,/selectedPreset="original"/);assert.match(app,/original&&!originalSizeBlocked\?w/);assert.match(app,/original&&!originalSizeBlocked\?h/);assert.match(html,/id="sliders"/);
});
