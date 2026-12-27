'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),w=require('../dist/watermark.js');
function fixture(){const calls=[],ctx={font:'existing',save(){calls.push(['save'])},restore(){calls.push(['restore'])},measureText(s){return {width:s.length*Number(this.font.match(/(\d+)px/)[1])*.6}},strokeText(...a){calls.push(['stroke',...a,this.lineWidth,this.strokeStyle])},fillText(...a){calls.push(['text',...a,this.fillStyle])},fillRect(...a){calls.push(['rect',...a])}};return{ctx,calls};}
test('timestamp uses original source offset, day rollover and invalid time guard',()=>{
 const start=Date.UTC(2026,11,27,23,59,58);
 assert.equal(w.timeAt(start,1.9),'2026-12-27 23:59:59');assert.equal(w.timeAt(start,2),'2026-12-28 00:00:00');assert.equal(w.timeAt(start,-1),'2026-12-27 23:59:58');assert.equal(w.timeAt(NaN,0),'');
});
test('native dashcam default is small white text with thin outline, no rectangle, restored rendering context',()=>{
 const {ctx,calls}=fixture(),s='2026-12-27 18:44:05';w.draw(ctx,1920,1080,s);
 assert.deepEqual(calls.map(x=>x[0]),['save','stroke','text','restore']);
 const stroke=calls[1],text=calls[2];assert.equal(text[1],s);assert.equal(text[5],'#fff');assert.ok(stroke[5]>0&&stroke[5]<3);assert.ok(text[2]<30&&text[3]>1040);assert.ok(text[4]<400);assert.match(ctx.font,/30px/);
});
test('four corners keep the complete text within frame; narrow image scales text instead of clipping',()=>{
 for(const corner of ['bl','br','tl','tr']){const {ctx,calls}=fixture();w.draw(ctx,170,900,'2026-12-27 18:44:05',{corner});const t=calls.find(x=>x[0]==='text');assert.ok(t[2]>=4&&t[2]+t[4]<=166);assert.ok(corner.startsWith('t')?t[3]<70:t[3]>830);}
});
test('explicit contrast style has a compact background; size changes are monotonic',()=>{
 const widths=[];for(const size of ['small','standard','large']){const {ctx,calls}=fixture();w.draw(ctx,1280,720,'2026-12-27 18:44:05',{size,corner:'br',style:'contrast'});assert.equal(calls.filter(a=>a[0]==='rect').length,1);assert.equal(calls.filter(a=>a[0]==='stroke').length,0);widths.push(calls.find(a=>a[0]==='text')[4]);}assert.ok(widths[0]<widths[1]&&widths[1]<widths[2]);
});
test('UI defaults to native stamp, original image and source resolution; same painter used across render paths',()=>{
 const fs=require('node:fs'),html=fs.readFileSync('dist/index.html','utf8'),app=fs.readFileSync('dist/app.js','utf8');
 assert.match(html,/value="dashcam" selected/);assert.match(html,/value="standard" selected/);assert.match(html,/value="original" selected>原始分辨率/);assert.match(html,/data-preset="original" class="active"/);
 assert.match(app,/TeslaWatermark\.draw/);assert.match(app,/function drawFrame\(image,t\).*stampFrame\(t\)/);assert.match(app,/drawFrame\(frame\.canvas,t\)/);assert.match(app,/'stamp','font','corner','stampStyle'/);
});
