'use strict';
// Executes the actual page controller with an intentionally synthetic media/DOM
// fixture. This verifies UI state and orchestration, NOT browser codec support.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function harness(){
 const nodes=new Map(),blobs=new Map(),trace=[];let serial=0;const noop=()=>{};
 class El{
  constructor(tag='div'){this.tag=tag;this.children=[];this.listeners={};this.style={};this.dataset={};this.classList={toggle:noop,remove:noop};this.attributes={};this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.readyState=0;this.duration=0;this.videoWidth=640;this.videoHeight=360;this.currentTime=0;this.parentElement={style:{}};this.paused=true;}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)}
  removeEventListener(k,fn){this.listeners[k]=(this.listeners[k]||[]).filter(x=>x!==fn)}
  fire(k){for(const fn of [...(this.listeners[k]||[])])fn({target:this});if(this['on'+k])this['on'+k]({target:this})}
  append(...n){this.children.push(...n)}
  replaceChildren(...n){this.children=n}
  setAttribute(k,v){this.attributes[k]=v}
  removeAttribute(k){delete this[k]}
  getContext(k){if(k!=='2d')return null;return{drawImage:noop,save:noop,restore:noop,measureText:t=>({width:t.length*8}),strokeText:noop,fillText:noop,fillRect:noop,getImageData:()=>({data:new Uint8ClampedArray(4),width:1,height:1}),putImageData:noop}}
  pause(){this.paused=true;this.fire('pause')}
  load(){this.readyState=0;if(!this.src)return;const f=blobs.get(this.src);if(!f)return;setTimeout(()=>{this.duration=f.testDuration||2;this.readyState=2;this.currentTime=0;this.fire('loadeddata')},1)}
  showModal(){this.open=true}
  close(){this.open=false;this.fire('close')}
  focus(){}
 }
 function get(id){if(!nodes.has(id))nodes.set(id,new El());return nodes.get(id)}
 get('quality').value='original';get('stamp').checked=true;get('encoding').value='auto';get('stampStyle').value='dashcam';get('font').value='standard';get('corner').value='bl';get('thumbs').children=Array.from({length:6},()=>new El());
 const fakeURL={createObjectURL(f){const key='blob:mock-'+(++serial);blobs.set(key,f);return key},revokeObjectURL(k){blobs.delete(k)}};
 const document={getElementById:get,createElement:t=>new El(t),querySelectorAll:()=>[],body:new El(),hidden:false};
 const env=vm.createContext({document,window:{},navigator:{},VideoEncoder:function(){},VideoDecoder:function(){},VideoFrame:function(){},URL:fakeURL,File,Blob,Image:function(){},setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame:()=>0,cancelAnimationFrame:noop,console,performance,TeslaEvidence:require('../dist/evidence.js'),TeslaEnhance:require('../dist/enhance.js'),TeslaWatermark:require('../dist/watermark.js'),trace});
 vm.runInContext(fs.readFileSync('dist/app.js','utf8')+`
 thumbnails=async()=>{};
 directEncode=async range=>{
   trace.push({name:file.name,time:$('start').value,zone:zoneSelect.value,confirmed:confirmedTime,start:range.start,end:range.end,quality:$('quality').value,preset:selectedPreset,stamp:$('stamp').checked});
   if(file.name.includes('right_repeater')&&globalThis.failRight)throw Error('模拟设备解码失败');
   if(globalThis.cancelAfter===trace.length){$('cancel').onclick();checkCancel();}
   return {blob:new Blob(['synthetic output'],{type:'video/mp4'}),kind:'mp4',mode:'直接编码'};
 };
 globalThis.api={
  importFiles:files=>$('file').onchange({target:{files,value:''}}),
  wait:()=>new Promise(r=>setTimeout(r,15)),renderClipList,selectNames:(names)=>{batchSelected=new Set(clips.filter(r=>names.includes(r.file.name)).map(r=>r.file));renderClipList()},
  choose:async f=>{await loadFile(f);await new Promise(r=>setTimeout(r,15))},
  getSelected:()=>[...batchSelected].map(f=>f.name),
  openBatch:()=>$('batchOpen').onclick(),confirmBatch:()=>$('batchStart').onclick(),
  results:()=>batchResults,clearBatch:()=>$('batchClear').onclick(),
  confirm:()=>$('confirmTime').onclick(),exportSingle:()=>$('export').onclick(),
  selectTrim:(a,b)=>{setTrim('start',a);setTrim('end',b)},state:()=>({confirmedTime,batchRunning,loadedCurrent,busy})
 };`,env);
 return {get,env,api:env.api,trace,blobs};
}
const f=(name)=>new File(['original bytes'],name,{type:'video/mp4'});
const names=['2026-12-30_23-59-59-front.mp4','2026-12-30_23-59-59-back.mp4','2026-12-30_23-59-59-left_repeater.mp4','2026-12-30_23-59-59-right_repeater.mp4'];
test('known filename needs no time confirmation, trim preserves source offsets, unknown file is blocked',async()=>{
 const h=harness(),one=f(names[0]),two=f('unknown.mp4');
 await h.api.choose(one);assert.equal(h.api.state().loadedCurrent,true);assert.equal(h.get('export').disabled,false);
 assert.equal(h.api.state().confirmedTime,false);h.api.selectTrim(1,1.5);await h.api.exportSingle();
 assert.equal(h.trace.length,1);assert.equal(h.trace[0].start,1);assert.equal(h.trace[0].end,1.5);assert.equal(h.trace[0].confirmed,false);
 const record=JSON.parse(await h.blobs.get(h.get('recordDownload').href).text());assert.equal(record.time.clipStartLocal,'2026-12-31 00:00:00.000');assert.equal(record.time.provenance,'filename-auto-unverified');assert.equal(record.time.confirmedByUser,false);assert.equal(record.source.name,one.name);
 await h.api.choose(two);assert.equal(h.api.state().confirmedTime,false);assert.equal(h.get('export').disabled,true);
 assert.equal(await one.text(),'original bytes');
});
test('four simultaneous views are separate full-range jobs with each original filename and watermark',async()=>{
 const h=harness(),files=names.map(f);h.api.importFiles(files);await h.api.wait();
 h.api.selectNames(names);assert.equal(h.api.getSelected().length,4);h.api.openBatch();assert.equal(h.get('batchStart').disabled,false);
 await h.api.confirmBatch();assert.equal(h.trace.length,4);assert.equal(h.api.results().length,4);
 assert.equal(h.api.state().batchRunning,false);assert.equal(h.api.state().busy,false);
 for(const r of h.api.results()){assert.ok(r.url);const j=JSON.parse(await h.blobs.get(r.recordUrl).text());assert.equal(j.source.name,r.name);assert.equal(j.time.provenance,'filename-auto-unverified');assert.equal(j.time.confirmedByUser,false);assert.equal(j.time.timezone,'UTC+08:00');assert.equal(j.selection.startSeconds,0);assert.equal(j.selection.endExclusiveSeconds,2);assert.equal(j.processing.preset,'original');}
 assert.equal(h.api.getSelected().length,0);h.api.clearBatch();assert.equal(h.api.results().length,0);
});
test('partial failure retains successful outputs and leaves failed selection for retry',async()=>{
 const h=harness();h.env.failRight=true;h.api.importFiles(names.map(f));await h.api.wait();h.api.selectNames(names);h.api.openBatch();await h.api.confirmBatch();
 assert.equal(h.api.results().filter(x=>x.url).length,3);assert.equal(h.api.results().filter(x=>x.error).length,1);assert.deepEqual(Array.from(h.api.getSelected()),[names[3]]);
});
test('cancel stops later clips without claiming completed or losing earlier output',async()=>{
 const h=harness();h.env.cancelAfter=2;h.api.importFiles(names.map(f));await h.api.wait();h.api.selectNames(names);h.api.openBatch();await h.api.confirmBatch();
 assert.equal(h.trace.length,2);assert.equal(h.api.results().filter(x=>x.url).length,1);assert.equal(h.api.results().filter(x=>x.error).length,3);assert.equal(h.api.state().batchRunning,false);
});
test('duplicate output basenames are blocked before starting the batch',async()=>{
 const h=harness();h.api.importFiles([f(names[0]),f(names[0])]);await h.api.wait();h.api.selectNames(names);
 assert.equal(h.api.getSelected().length,2);h.api.openBatch();assert.match(h.get('batchSelection').textContent,/同名录像/);assert.equal(h.get('batchConfirm').open,undefined);assert.equal(h.trace.length,0);
});
test('too-large source is not encoded in batch and leaves it selected for a narrower crop',async()=>{
 const h=harness(),large=f(names[0]);large.testDuration=181;h.api.importFiles([large]);await h.api.wait();h.api.selectNames(names);h.api.openBatch();await h.api.confirmBatch();
 assert.equal(h.trace.length,0);assert.match(h.api.results()[0].error,/安全上限/);assert.equal(h.api.getSelected().length,1);
});

test('only manually ticked clips enter batch; no adjacent or time group selection',async()=>{
 const h=harness(),files=names.map(f);h.api.importFiles(files);await h.api.wait();assert.equal(h.api.getSelected().length,0);
 h.api.selectNames([names[2]]);h.api.openBatch();await h.api.confirmBatch();assert.equal(h.trace.length,1);assert.equal(h.trace[0].name,names[2]);
});
test('unknown timestamp may be manually set; valid filename never needs save',async()=>{
 const h=harness();await h.api.choose(f('unknown.mov'));assert.equal(h.get('export').disabled,true);
 h.get('start').value='2001-01-01T00:00:00';h.get('start').fire('input');assert.equal(h.get('export').disabled,true);
 h.api.confirm();assert.equal(h.get('export').disabled,false);await h.api.exportSingle();
 const j=JSON.parse(await h.blobs.get(h.get('recordDownload').href).text());assert.equal(j.time.provenance,'user-calibrated');
});
