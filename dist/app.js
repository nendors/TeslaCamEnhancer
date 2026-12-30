'use strict';
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d',{alpha:false}),source=$('source'),gpu=document.createElement('canvas');
const sliders=[['brightness','亮度',0],['contrast','对比度',0],['shadow','阴影',0],['highlight','高光',0],['denoise','暗部降噪',0,0,100]];
const enhance=globalThis.TeslaEnhance,presets=enhance.presets,evidence=globalThis.TeslaEvidence;
let confirmedTime=false,isDemoFile=false,loadedCurrent=false,clips=[],recordUrl=null,batchRunning=false,batchCancelled=false,batchRows=[],batchResults=[],batchSelected=new Set(),batchIndex=0;
const MAX_BATCH=12,MAX_BATCH_BYTES=180*1048576;
const zoneSelect=$('zone');
for(let minutes=-720;minutes<=840;minutes+=15){const sign=minutes<0?'-':'+',a=Math.abs(minutes),v=sign+String(Math.floor(a/60)).padStart(2,'0')+':'+String(a%60).padStart(2,'0');if(v==='+08:00')continue;const opt=document.createElement('option');opt.value=v;opt.textContent='UTC'+v;zoneSelect.append(opt)}
zoneSelect.value='+08:00';
let file=null,sourceUrl=null,resultUrl=null,resultFile=null,settings={},busy=false,stopRequested=false,renderHandle=0,renderer=null,frameKind="",trimStart=0,trimEnd=0,activeTrim=null,finishRealtime=null,thumbJob=0,selectedPreset="original",directOutput=null,originalSizeBlocked=false;
for(const [key,label,val,min=-50,max=50] of sliders){const el=document.createElement('div');el.className='slider';el.innerHTML='<label for="'+key+'">'+label+'<output id="'+key+'Val">'+(val>0?'+':'')+val+'</output></label><input type="range" id="'+key+'" min="'+min+'" max="'+max+'" step="1" value="'+val+'">';$('sliders').append(el);settings[key]=val;$(key).addEventListener('input',()=>{settings[key]=Number($(key).value);$(key+'Val').textContent=(settings[key]>0?'+':'')+settings[key];selectedPreset='custom';document.querySelectorAll('[data-preset]').forEach(b=>b.classList.remove('active'));updateSummary();render()});}
function setPreset(name){selectedPreset=name;sliders.forEach(([key],i)=>{settings[key]=presets[name][i];$(key).value=settings[key];$(key+'Val').textContent=(settings[key]>0?'+':'')+settings[key]});document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',b.dataset.preset===name));updateSummary();render()}
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>setPreset(b.dataset.preset));$('reset').onclick=()=>setPreset('original');
const parseStart=evidence.parseStart,filenameTime=n=>evidence.fileInfo(n).time;
function wallclock(t){return evidence.timestamp(t,0)}
function timeText(t){const s=Math.max(0,Math.floor(t||0));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
function initializeGPU(){try{const gl=gpu.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:false});if(!gl)return null;function shader(type,str){const sh=gl.createShader(type);gl.shaderSource(sh,str);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh}
const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec2 pos; varying vec2 uv; void main(){gl_Position=vec4(pos,0.,1.);uv=vec2((pos.x+1.)*.5,(1.-pos.y)*.5);}'));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,enhance.fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;gl.useProgram(program);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);let pos=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);let texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);const u=gl.getUniformLocation(program,'adjust'),dn=gl.getUniformLocation(program,'denoise'),px=gl.getUniformLocation(program,'texel');return {draw(image=source){if(gpu.width!==canvas.width||gpu.height!==canvas.height){gpu.width=canvas.width;gpu.height=canvas.height}gl.viewport(0,0,gpu.width,gpu.height);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);const q=enhance.uniforms(settings);gl.uniform4f(u,...q.slice(0,4));gl.uniform1f(dn,q[4]);gl.uniform2f(px,1/canvas.width,1/canvas.height);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);ctx.drawImage(gpu,0,0,canvas.width,canvas.height)}}}catch(e){return null}}
renderer=initializeGPU();
function drawCPU(image=source){ctx.drawImage(image,0,0,canvas.width,canvas.height);if(!enhance.active(settings))return;const im=ctx.getImageData(0,0,canvas.width,canvas.height);enhance.apply(im,settings);ctx.putImageData(im,0,0)}
function stampFrame(t){const base=parseStart($('start').value);if(!$('stamp').checked||base===null)return;globalThis.TeslaWatermark.draw(ctx,canvas.width,canvas.height,globalThis.TeslaWatermark.timeAt(base,t),{corner:$('corner').value,size:$('font').value,style:$('stampStyle').value})}
function drawFrame(image,t){if(renderer){try{renderer.draw(image)}catch(e){renderer=null;drawCPU(image)}}else drawCPU(image);stampFrame(t)}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),precise=t=>{const n=Math.max(0,Math.round((t||0)*10)),s=Math.floor(n/10);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.'+n%10};
function validVideo(){return loadedCurrent&&source.readyState>=2&&Number.isFinite(source.duration)&&source.duration>0}
function trimDuration(){return Math.max(0,trimEnd-trimStart)}
function isFull(){return validVideo()&&trimStart<.001&&Math.abs(trimEnd-source.duration)<.001}
function updatePlayer(t=source.currentTime){if(!validVideo())return;$('seek').value=t;$('position').textContent=precise(t)+' / '+timeText(source.duration);$('trimPlayhead').style.left=clamp(t/source.duration*100,0,100)+'%'}
function updateSummary(){
 const q=$('quality').value,qText=q==='original'?(validVideo()?'原始 '+source.videoWidth+'×'+source.videoHeight:'原始分辨率'):q+'p',presetNames={night:'夜间增强',day:'日间增强',original:'原始画面',custom:'自定义增强'};
 const stamped=$('stamp').checked,value=$('start').value,base=parseStart(value),zone=evidence.offsetLabel(zoneSelect.value);
 $('outputSummary').textContent=(validVideo()?precise(trimDuration())+' · ':'')+qText+' · '+presetNames[selectedPreset]+' · '+(stamped?'时间水印':'无水印');
 const prefix=isDemoFile?'示例 · ':confirmedTime?'已核对 · ':filenameTime(file?.name||'')?'文件名待核对 · ':'待填写 · ';
 $('stampSummary').textContent=!stamped?'已关闭水印。':base!==null?prefix+evidence.timestamp(base,trimStart)+' '+(zone||'时区未定'):'请选择录像并核对拍摄时间。';
 $('stampSummary').title=$('stampSummary').textContent;
 $('calibrate').textContent=confirmedTime?'修改时间':'核对时间';$('calibrate').dataset.unconfirmed=String(!confirmedTime&&!!file);
 $('confirmTime').disabled=busy||batchRunning||!file||base===null||!zone;
 $('export').textContent=stamped&&!confirmedTime&&validVideo()?'请先核对时间':isFull()||!validVideo()?'导出录像副本':'导出选中片段';
}
function updateTrim(){const d=validVideo()?source.duration:0,a=d?trimStart/d*100:0,b=d?trimEnd/d*100:100;$('trimStartHandle').style.left=a+'%';$('trimEndHandle').style.left=b+'%';$('trimSelection').style.left=a+'%';$('trimSelection').style.width=(b-a)+'%';$('trimBefore').style.width=a+'%';$('trimAfter').style.width=(100-b)+'%';$('trimStartText').textContent=precise(trimStart);$('trimEndText').textContent=precise(trimEnd);$('trimDurationText').textContent=precise(trimDuration());for(const [id,t] of [['trimStartHandle',trimStart],['trimEndHandle',trimEnd]]){const node=$(id);node.setAttribute('aria-valuemax',String(d));node.setAttribute('aria-valuenow',String(t));node.setAttribute('aria-valuetext',precise(t))}$('trimHint').textContent=trimDuration()>180.001?'请选择不超过3分钟的片段，原始视频可以更长。':'拖动两端调整范围，点击时间轴预览，或用播放点精确设定。';updateSummary();enableExport()}
function setTrim(side,t,seek=false){if(!validVideo()||busy||batchRunning)return;const d=source.duration,min=Math.min(.5,d);if(side==='start')trimStart=clamp(t,0,Math.max(0,trimEnd-min));else trimEnd=clamp(t,Math.min(d,trimStart+min),d);updateTrim();if(seek){source.pause();source.currentTime=side==='start'?trimStart:Math.max(trimStart,Math.min(d-.001,trimEnd-.001))}}
function trackTime(e){const r=$('trimTrack').getBoundingClientRect();return clamp(Math.round((e.clientX-r.left)/r.width*source.duration*10)/10,0,source.duration)}
for(const [id,side] of [['trimStartHandle','start'],['trimEndHandle','end']]){const node=$(id);let pointer=null;node.addEventListener('pointerdown',e=>{if(busy||batchRunning||!validVideo())return;e.preventDefault();e.stopPropagation();source.pause();pointer=e.pointerId;node.setPointerCapture(e.pointerId);setTrim(side,trackTime(e))});node.addEventListener('pointermove',e=>{if(pointer===e.pointerId)setTrim(side,trackTime(e))});const done=e=>{if(pointer!==e.pointerId)return;pointer=null;setTrim(side,side==='start'?trimStart:trimEnd,true)};node.addEventListener('pointerup',done);node.addEventListener('pointercancel',done);node.addEventListener('keydown',e=>{if(!validVideo()||busy||batchRunning)return;let t=side==='start'?trimStart:trimEnd,step=e.shiftKey?1:.1;if(e.key==='ArrowLeft'||e.key==='ArrowDown')t-=step;else if(e.key==='ArrowRight'||e.key==='ArrowUp')t+=step;else if(e.key==='Home')t=0;else if(e.key==='End')t=source.duration;else return;e.preventDefault();setTrim(side,t,true)})}
$('trimTrack').addEventListener('pointerdown',e=>{if(busy||batchRunning||!validVideo()||e.target.closest('.trim-handle'))return;source.pause();source.currentTime=trackTime(e)});
$('fullTrim').onclick=()=>{if(validVideo()&&!busy){trimStart=0;trimEnd=source.duration;updateTrim()}};$('setStart').onclick=()=>setTrim('start',source.currentTime,true);$('setEnd').onclick=()=>setTrim('end',source.currentTime,true);
function progressAt(t,label='编码中'){if(!activeTrim)return;if(batchRunning)label='批量 '+batchIndex+'/'+batchRows.length+' · '+label;const d=activeTrim.end-activeTrim.start,elapsed=clamp(t-activeTrim.start,0,d);$('progress').value=d?elapsed/d:0;$('status').textContent=label+' '+Math.round($('progress').value*100)+'% · '+precise(elapsed)+' / '+precise(d)}
function render(){if(!validVideo())return;try{if(!(busy&&activeTrim&&source.currentTime>=activeTrim.end))drawFrame(source,source.currentTime);updatePlayer();if(busy&&activeTrim)progressAt(source.currentTime)}catch(e){if(busy){stopRequested=true;$('status').textContent='帧处理失败：'+e.message;source.pause()}}}
function cancelFrame(){if(!renderHandle)return;if(frameKind==='video'&&source.cancelVideoFrameCallback)source.cancelVideoFrameCallback(renderHandle);else cancelAnimationFrame(renderHandle);renderHandle=0}
function finishAtBoundary(){if(!busy||!activeTrim||!finishRealtime||source.currentTime<activeTrim.end-.001)return false;source.pause();progressAt(activeTrim.end);finishRealtime();return true}
function loop(){renderHandle=0;if(source.paused||source.ended)return;if(finishAtBoundary())return;render();if(source.requestVideoFrameCallback){frameKind='video';renderHandle=source.requestVideoFrameCallback(loop)}else{frameKind='animation';renderHandle=requestAnimationFrame(loop)}}
source.addEventListener('play',()=>{cancelFrame();$('play').textContent='暂停';loop()});source.addEventListener('pause',()=>{cancelFrame();$('play').textContent='播放';if(!busy||finishRealtime)render()});source.addEventListener('seeked',()=>{if(!busy||finishRealtime)render()});source.addEventListener('loadeddata',()=>{if(!busy){render();const current=sourceUrl;requestAnimationFrame(()=>{if(!busy&&sourceUrl===current)render()});if(source.requestVideoFrameCallback)source.requestVideoFrameCallback(()=>{if(!busy&&sourceUrl===current&&source.paused)render()});}});source.addEventListener('timeupdate',()=>{if(finishAtBoundary())return;if(!busy)updatePlayer()});source.addEventListener('ended',()=>{if(finishRealtime)finishRealtime();else render()});
$('play').onclick=()=>source.paused?source.play().catch(e=>$('status').textContent=e.message):source.pause();$('seek').oninput=()=>{if(!busy)source.currentTime=Number($('seek').value)};
function openDialog(id){const d=$(id);if(!d.open)d.showModal()}
$('calibrate').onclick=()=>{if(file)openDialog('timeEditor')};$('clipOpen').onclick=()=>openDialog('clipDialog');
$('confirmTime').onclick=()=>{if(!file||parseStart($('start').value)===null||!evidence.offsetLabel(zoneSelect.value)||busy)return;confirmedTime=true;$('timeEditor').close();render();updateSummary();enableExport()};$('advancedOpen').onclick=()=>openDialog('advanced');$('helpOpen').onclick=()=>openDialog('helpDialog');$('resultOpen').onclick=()=>openDialog('resultDialog');$('again').onclick=()=>{clearResult();enableExport();$('export').focus()};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());$('resultDialog').addEventListener('close',()=>$('resultVideo').pause());
['start','zone','font','corner','stamp','stampStyle','encoding'].forEach(k=>$(k).addEventListener('input',()=>{if(k==='start'||k==='zone')confirmedTime=false;render();updateSummary();enableExport()}));
function getMime(){if(!window.MediaRecorder||!canvas.captureStream)return null;for(const m of ['video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp8','video/webm'])if(MediaRecorder.isTypeSupported(m))return m;return null}
const mime=getMime(),fastCapable=typeof VideoEncoder==='function'&&typeof VideoDecoder==='function'&&typeof VideoFrame==='function';$('codec').textContent=fastCapable?'支持直接编解码接口，将优先尝试 MP4 直接编码，设备限制时尝试 WebM 或实时兼容模式。':mime?'此设备使用实时兼容模式（'+(mime.startsWith('video/mp4')?'MP4':'WebM')+'）。':'当前浏览器缺少编码能力；仍可预览。';
function enableExport(){const ok=validVideo()&&trimDuration()>.001&&trimDuration()<=180.001,canEncode=$('encoding').value==='realtime'?!!mime:fastCapable||!!mime;$('export').disabled=busy||batchRunning||!ok||!canEncode||originalSizeBlocked||($('stamp').checked&&(!confirmedTime||parseStart($('start').value)===null||!evidence.offsetLabel(zoneSelect.value)))}
function resize(){
 if(!source.videoWidth)return;
 const w=source.videoWidth,h=source.videoHeight,original=$('quality').value==='original';
 originalSizeBlocked=original&&(w>4096||h>4096||w*h>8294400);
 const cap=originalSizeBlocked?720:Number($('quality').value),scale=original&&!originalSizeBlocked?1:Math.min(1,cap/h,1920/w);
 canvas.width=original&&!originalSizeBlocked?w:Math.max(2,Math.floor(w*scale/2)*2);
 canvas.height=original&&!originalSizeBlocked?h:Math.max(2,Math.floor(h*scale/2)*2);
 canvas.parentElement.style.aspectRatio=canvas.width+'/'+canvas.height;
 $('resolutionHint').textContent=originalSizeBlocked?'原始尺寸超过浏览器安全处理上限（最长边4096、总像素约830万）。仅缩小预览，请手动选择720p或480p再导出。':original?'保持原录像像素尺寸，重新编码并非无损复制；旧设备可以手动选择720p。':'输出 '+canvas.width+'×'+canvas.height+'，原录像不修改。';
 render();updateSummary();enableExport();if(originalSizeBlocked)$('status').textContent='原始尺寸超出安全处理上限，请在高级设置选择较小分辨率。';else if($('status').textContent.startsWith('原始尺寸超出'))$('status').textContent='可以导出当前分辨率。';
}
$('quality').onchange=resize;
function clearResult(){if($('resultDialog').open)$('resultDialog').close();$('resultVideo').pause();if(resultUrl)URL.revokeObjectURL(resultUrl);if(recordUrl)URL.revokeObjectURL(recordUrl);recordUrl=null;resultUrl=null;resultFile=null;$('recordDownload').removeAttribute('href');$('resultVideo').removeAttribute('src');$('result').hidden=true}
function resetThumbs(){for(const el of $('thumbs').children)el.replaceChildren();$('thumbStatus').textContent=''}
function waitEvent(media,name,ms=4000){return new Promise((resolve,reject)=>{let timer;const clean=()=>{clearTimeout(timer);media.removeEventListener(name,ok);media.removeEventListener('error',bad)},ok=()=>{clean();resolve()},bad=()=>{clean();reject(Error('视频读取失败'))};media.addEventListener(name,ok,{once:true});media.addEventListener('error',bad,{once:true});timer=setTimeout(()=>{clean();reject(Error('视频定位超时'))},ms)})}
async function thumbnails(url,d,job){const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='metadata';const c=document.createElement('canvas');c.width=120;c.height=68;const x=c.getContext('2d',{alpha:false});try{const ready=waitEvent(v,'loadeddata',4500);v.src=url;await ready;for(let i=0;i<6;i++){if(job!==thumbJob||busy||batchRunning)return;const t=Math.min(Math.max(0,d-.04),d*(i+.5)/6);if(Math.abs(v.currentTime-t)>.005){const seek=waitEvent(v,'seeked',3500);v.currentTime=t;await seek}if(job!==thumbJob||busy||batchRunning)return;x.drawImage(v,0,0,c.width,c.height);const img=new Image();img.src=c.toDataURL('image/jpeg',.62);img.alt='';$('thumbs').children[i].replaceChildren(img)}if(job===thumbJob)$('thumbStatus').textContent=''}catch{if(job===thumbJob)$('thumbStatus').textContent='缩略帧不可用，仍可通过时间轴及播放点裁剪。'}finally{v.pause();v.removeAttribute('src');v.load()}}
async function loadFile(f,isDemo=false){if(busy)return;const job=++thumbJob;loadedCurrent=false;confirmedTime=false;isDemoFile=isDemo;source.pause();clearResult();resetThumbs();if(sourceUrl)URL.revokeObjectURL(sourceUrl);file=f;sourceUrl=URL.createObjectURL(f);$('empty').hidden=false;$('export').disabled=true;$('seek').disabled=true;$('play').disabled=true;for(const id of ['trimStartHandle','trimEndHandle','fullTrim','setStart','setEnd'])$(id).disabled=true;trimStart=0;trimEnd=0;originalSizeBlocked=false;const info=evidence.fileInfo(f.name);$('fileInfo').textContent=(isDemo?'合成示例 · ':'')+info.cameraLabel+' · '+f.name;$('start').value=info.time;$('timeHint').textContent=info.time?'文件名时间 '+info.time.replace('T',' ')+'（'+info.cameraLabel+'）。请核对车辆本地时钟及录像时区；文件名不是独立鉴定。':'未识别可信格式的文件名，请以已知原始录像时间手动校准，不能确认时不要生成时间水印。';renderClipList();if(!info.time&&$('stamp').checked)openDialog('timeEditor');$('status').textContent='读取本地视频…';source.src=sourceUrl;source.load();const current=sourceUrl;source.onloadeddata=()=>{if(sourceUrl!==current)return;source.onloadeddata=null;loadedCurrent=true;resize();$('empty').hidden=true;$('seek').disabled=false;$('seek').max=source.duration;$('play').disabled=false;if(Number.isFinite(source.duration)&&source.duration>0){trimStart=0;trimEnd=source.duration;for(const id of ['trimStartHandle','trimEndHandle','fullTrim','setStart','setEnd'])$(id).disabled=false;if(!batchRunning)thumbnails(current,source.duration,job)}$('fileInfo').textContent=(isDemo?'合成示例 · ':'')+info.cameraLabel+' · '+f.name+' · '+source.videoWidth+' × '+source.videoHeight+' · '+timeText(source.duration)+' · '+(f.size/1048576).toFixed(1)+' MB';$('status').textContent=originalSizeBlocked?'原始尺寸超出安全处理上限，请在高级设置选择较小分辨率。':source.duration>180?'请选择不超过3分钟的片段，核对时间后导出。':'拖动时间轴截取片段，核对时间后导出。';updateTrim();render()};source.onerror=()=>{if(sourceUrl===current)$('status').textContent='无法解码该文件，可能已加密或格式不受支持。'};updateTrim()}
function pickRelated(kind){
 if(batchRunning||busy)return;
 const rows=evidence.relatedClips(clips,file,kind,Number.MAX_SAFE_INTEGER);
 batchSelected=new Set(rows.slice(0,MAX_BATCH).map(r=>r.file));renderClipList();if(rows.length>MAX_BATCH)$('batchSelection').textContent='相关录像多于12段，已优先选中当前时刻及相邻视角中的12段，可手动换选。';
}
function renderClipList(){
 const locked=busy||batchRunning;$('clipList').replaceChildren();
 for(const row of clips){
  const wrap=document.createElement('div'),b=document.createElement('button'),title=document.createElement('span'),detail=document.createElement('small'),box=document.createElement('input');
  wrap.className='clip-row';box.type='checkbox';box.checked=batchSelected.has(row.file);box.disabled=locked||!row.time||row.camera==='unknown';box.setAttribute('aria-label','批量选择 '+row.file.name);
  box.onchange=()=>{if(box.checked){if(batchSelected.size>=MAX_BATCH){box.checked=false;$('batchSelection').textContent='每批最多 '+MAX_BATCH+' 段。';return}batchSelected.add(row.file)}else batchSelected.delete(row.file);renderClipList()};
  b.type='button';b.className='secondary';b.disabled=locked;b.setAttribute('aria-current',String(row.file===file));title.textContent=(row.time?row.time.replace('T',' '):'时间未知')+' · '+row.cameraLabel;detail.textContent=row.file.name+' · '+(row.file.size/1048576).toFixed(1)+' MB'+(box.disabled&&!locked?' · 需单片校准':'');b.append(title,detail);
  b.onclick=()=>{if(locked)return;$('clipDialog').close();if(row.file!==file)loadFile(row.file)};
  wrap.append(box,b);$('clipList').append(wrap);
 }
 $('clipOpen').disabled=locked||(!clips.length&&!batchResults.length);$('clipOpen').textContent=clips.length?'片段 '+clips.length:'片段列表';
 $('batchView').hidden=!batchResults.length;$('batchSelection').textContent='已选 '+batchSelected.size+' 段 · 每批最多 '+MAX_BATCH+' 段；时间未知的文件需单片校准。';
 $('batchOpen').disabled=locked||!batchSelected.size||!!batchResults.length||(!fastCapable&&!mime);
 $('batchSelectNone').disabled=locked||!batchSelected.size;
 const candidate=evidence.fileInfo(file?.name||'');$('batchSameTime').disabled=locked||!candidate.time||candidate.camera==='unknown';$('batchNear').disabled=$('batchSameTime').disabled;
}
$('batchSameTime').onclick=()=>pickRelated('same-time');$('batchNear').onclick=()=>pickRelated('near-all');
$('batchSelectNone').onclick=()=>{batchSelected.clear();renderClipList()};
$('batchView').onclick=()=>{$('clipDialog').close();showBatchResults()};
$('batchOpen').onclick=()=>{
 if(busy||batchRunning||!batchSelected.size||batchResults.length)return;
 batchRows=clips.filter(r=>batchSelected.has(r.file));
 if(new Set(batchRows.map(r=>r.file.name.toLowerCase())).size!==batchRows.length){$('batchSelection').textContent='存在同名录像，请取消重复文件的选择，避免输出重名。';return}
 $('batchConfirmText').textContent='将独立处理 '+batchRows.length+' 段录像 · '+evidence.offsetLabel(zoneSelect.value)+'。如录像时区不正确，请先返回单片「核对时间」调整。';
 $('batchTimeCheck').checked=false;$('batchStart').disabled=true;$('clipDialog').close();openDialog('batchConfirm');
};
$('batchTimeCheck').onchange=()=>{$('batchStart').disabled=!$('batchTimeCheck').checked||!evidence.offsetLabel(zoneSelect.value)};
$('file').onchange=e=>{const files=[...e.target.files].filter(f=>!f.type||f.type.startsWith('video/')||/\.(mp4|mov)$/i.test(f.name));if(files.length&&!busy&&!batchRunning){batchSelected.clear();clips=evidence.orderedFiles(files);loadFile(evidence.initialClip(clips).file);if(clips.length>1&&!$('timeEditor').open)openDialog('clipDialog')}e.target.value=''};
$('demo').onclick=()=>{try{$('helpDialog').close();const b=new Blob([Uint8Array.from(atob(window.DEMO_VIDEO),x=>x.charCodeAt(0))],{type:'video/mp4'});batchSelected.clear();clips=[];loadFile(new File([b],'2026-12-26_17-45-00-front.mp4',{type:'video/mp4'}),true);$('timeHint').textContent='这是合成示例，不是实际行车录像。';}catch{$('status').textContent='示例不可用，请选择本地视频。'}};
function setBusy(v){busy=v;const locked=v||batchRunning;document.body.classList.toggle('encoding',locked);for(const id of ['file','demo','play','seek','start','zone','confirmTime','stamp','font','corner','stampStyle','quality','encoding','reset','calibrate','advancedOpen',...sliders.map(x=>x[0]),'trimStartHandle','trimEndHandle','fullTrim','setStart','setEnd'])$(id).disabled=locked||(['play','seek','trimStartHandle','trimEndHandle','fullTrim','setStart','setEnd'].includes(id)&&!validVideo());document.querySelectorAll('[data-preset]').forEach(b=>b.disabled=locked);$('trimTrack').setAttribute('aria-disabled',String(locked));$('cancel').hidden=!locked;$('progress').hidden=!locked;renderClipList();updateSummary();enableExport()}
async function waitSeek(t){if(Math.abs(source.currentTime-t)<.005&&!source.seeking)return;const p=waitEvent(source,'seeked',5000);source.currentTime=t;await p}
function checkCancel(){if(stopRequested||batchCancelled&&batchRunning||document.hidden)throw Error('已取消或页面进入后台，未保存不完整文件')}
function bitrate(){return $('quality').value==='original'?Math.round(clamp(canvas.width*canvas.height/2073600*12000000,2500000,32000000)):canvas.height>720?6500000:canvas.height>=720?4000000:2200000}
async function directEncode(range){
 if(!fastCapable)throw Error('设备无直接编解码接口');checkCancel();
 globalThis[Symbol.for('mediabunny:workerUrl')]=new URL('./vendor/mediabunny.worker.js',location.href);
 const mb=await import('./vendor/mediabunny.min.mjs');checkCancel();
 const input=new mb.Input({source:new mb.BlobSource(file),formats:mb.ALL_FORMATS}),target=new mb.BufferTarget();let out=null;
 try{const track=await input.getPrimaryVideoTrack();if(!track||!await track.canDecode())throw Error('此文件的直接解码格式不受支持');
  const first=await track.getFirstTimestamp(),duration=await input.computeDuration([track]);if(!Number.isFinite(first)||Math.abs(first)>.15||Math.abs(duration-source.duration)>.5)throw Error('文件时间轴特殊，使用兼容编码以保留录制时间');
  const fps=30,quality=new mb.Quality({bitrate:bitrate()});let codec=null,hardwareAcceleration='no-preference';
  for(const [c,hw] of [['avc','prefer-hardware'],['avc','no-preference'],['avc','prefer-software'],['vp9','prefer-hardware'],['vp9','no-preference'],['vp8','no-preference']]){checkCancel();if(await mb.canEncodeVideo(c,{width:canvas.width,height:canvas.height,quality,frameRate:fps,hardwareAcceleration:hw})){codec=c;hardwareAcceleration=hw;break}}
  if(!codec)throw Error('设备不能直接编码H.264或VP8/VP9');
  const kind=codec==='avc'?'mp4':'webm',config={codec,quality,hardwareAcceleration,keyFrameInterval:2};
  const sink=new mb.CanvasSink(track,{width:canvas.width,height:canvas.height,fit:'contain',poolSize:2,decoderOptions:{hardwareAcceleration:'no-preference'}});
  out=new mb.Output({format:kind==='mp4'?new mb.Mp4OutputFormat():new mb.WebMOutputFormat(),target});directOutput=out;const video=new mb.CanvasSource(canvas,config);out.addVideoTrack(video,{frameRate:fps});await out.start();
  const span=range.end-range.start,total=Math.max(1,Math.ceil(span*fps-1e-7));let n=0;function* times(){for(let i=0;i<total;i++)yield range.start+i/fps}
  for await(const frame of sink.canvasesAtTimestamps(times())){checkCancel();if(!frame)throw Error('片段有不可用的解码帧');const t=range.start+n/fps;drawFrame(frame.canvas,t);await video.add(n/fps,Math.min(1/fps,span-n/fps),{keyFrame:n%60===0});n++;if(n%6===0||n===total){progressAt(range.start+n/fps,'直接编码');await new Promise(r=>setTimeout(r,0))}}
  checkCancel();if(n!==total)throw Error('直接编码帧数不完整');await out.finalize();checkCancel();if(!target.buffer?.byteLength)throw Error('未生成完整视频');return {blob:new Blob([target.buffer],{type:kind==='mp4'?'video/mp4':'video/webm'}),kind,mode:'直接编码'};
 }catch(e){if(out)try{await out.cancel()}catch{}throw e}finally{directOutput=null;try{input.dispose()}catch{}}
}
async function realtimeEncode(range){if(!mime)throw Error('设备无兼容编码接口');await waitSeek(range.start);render();checkCancel();let rec=null,stream=null,watch=null;try{
 stream=canvas.captureStream(30);rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:bitrate()});let chunks=[];
 const stopped=new Promise((resolve,reject)=>{rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};rec.onerror=e=>reject(e.error||Error('浏览器编码失败'));rec.onstop=resolve});
 const finished=new Promise((resolve,reject)=>{finishRealtime=resolve;let last=source.currentTime,advanced=Date.now();watch=setInterval(()=>{if(stopRequested||document.hidden){stopRequested=true;resolve();return}if(source.error){reject(Error('播放解码失败'));return}if(finishAtBoundary())return;if(source.currentTime!==last){last=source.currentTime;advanced=Date.now()}else if(Date.now()-advanced>12000)reject(Error('视频播放停滞，未保存不完整文件'))},100)});
 rec.start(1000);await source.play();await Promise.race([finished,stopped.then(()=>{throw Error('编码器提前停止')})]);source.pause();if(rec.state!=='inactive')rec.stop();await stopped;checkCancel();if(source.currentTime+0.08<range.end||!chunks.length)throw Error('片段未完整编码');const kind=rec.mimeType?.startsWith('video/mp4')?'mp4':mime.startsWith('video/mp4')?'mp4':'webm';return {blob:new Blob(chunks,{type:kind==='mp4'?'video/mp4':'video/webm'}),kind,mode:'兼容实时编码'};
 }finally{clearInterval(watch);finishRealtime=null;source.pause();if(rec&&rec.state!=='inactive')try{rec.stop()}catch{}if(stream)stream.getTracks().forEach(t=>t.stop())}}
async function encodeCurrent(range){
 source.pause();activeTrim=range;setBusy(true);$('progress').value=0;$('status').textContent='初始化编码器…';let wake=null;
 try{
  try{if(navigator.wakeLock)wake=await navigator.wakeLock.request('screen')}catch{}checkCancel();
  let result;if($('encoding').value==='auto'&&fastCapable){try{result=await directEncode(range)}catch(e){checkCancel();const reason=String(e?.message||e).slice(0,180);console.warn('直接编码兼容回退：'+reason);$('codec').textContent='本文件直接编码不可用：'+reason+'。使用兼容模式。';if(!mime)throw e;$('status').textContent='直接编码不可用，切换兼容模式。';$('progress').value=0;result=await realtimeEncode(range)}}else result=await realtimeEncode(range);
  checkCancel();if(!result.blob.size)throw Error('输出为空');return result;
 }finally{if(wake)try{await wake.release()}catch{}activeTrim=null;setBusy(false);render()}
}
function makeResult(result,range,full){
 const {blob,kind,mode}=result,processed=enhance.active(settings),suffix=(full?'':'-clip-'+range.start.toFixed(1)+'-'+range.end.toFixed(1))+(processed?'-enhanced':$('stamp').checked?'-watermarked':'-reencoded');
 const outputFile=new File([blob],(isDemoFile?'DEMO-':'')+file.name.replace(/\.[^.]+$/,'')+suffix+'.'+kind,{type:blob.type});
 const record=evidence.manifest({file,range,start:$('start').value,offset:zoneSelect.value,confirmed:confirmedTime,demo:isDemoFile,stamped:$('stamp').checked,settings,preset:selectedPreset,output:{name:outputFile.name,sizeBytes:outputFile.size,mime:blob.type},mode,width:canvas.width,height:canvas.height,style:$('stampStyle').value,corner:$('corner').value,font:$('font').value,sourceDuration:source.duration});
 return {outputFile,recordBlob:new Blob([JSON.stringify(record,null,2)+'\n'],{type:'application/json'}),kind,mode,processed,demo:isDemoFile};
}
$('export').onclick=async()=>{
 if(busy||batchRunning||$('export').disabled)return;clearResult();stopRequested=false;const range={start:trimStart,end:trimEnd},full=isFull(),started=performance.now();
 try{const output=makeResult(await encodeCurrent(range),range,full);resultFile=output.outputFile;recordUrl=URL.createObjectURL(output.recordBlob);$('recordDownload').href=recordUrl;$('recordDownload').download=resultFile.name+'.json';$('resultNotice').textContent=(output.demo?'合成示例，不能作为真实录像。':'处理副本，请保留原始录像。')+(output.processed?' 已调整画面。':' 未启用画面增强，仍经过重新编码。')+(output.mode==='兼容实时编码'?' 实时兼容模式截取边界为近似值。':'');resultUrl=URL.createObjectURL(resultFile);$('resultVideo').src=resultUrl;$('download').href=resultUrl;$('download').download=resultFile.name;$('share').hidden=!(navigator.canShare&&navigator.canShare({files:[resultFile]}));$('result').hidden=false;$('status').textContent='导出成功 · '+output.mode+' · '+output.kind.toUpperCase()+' · '+(resultFile.size/1048576).toFixed(1)+' MB · 耗时 '+((performance.now()-started)/1000).toFixed(1)+' 秒。请先预览确认。';}
 catch(e){$('status').textContent='未完成导出：'+e.message}
};
function showBatchResults(){
 $('batchResults').replaceChildren();let done=0,failed=0;
 for(const row of batchResults){const article=document.createElement('article'),label=document.createElement('p');label.textContent=row.name;article.append(label);
  if(row.error){failed++;article.dataset.error='true';const err=document.createElement('p');err.textContent=row.error;article.append(err)}
  else{done++;const links=document.createElement('div'),video=document.createElement('a'),note=document.createElement('a'),detail=document.createElement('p');detail.textContent=row.mode+' · '+row.kind.toUpperCase()+' · '+(row.bytes/1048576).toFixed(1)+' MB';links.className='row';video.className='primary';video.href=row.url;video.download=row.outputName;video.textContent='保存成片';note.className='secondary record-link';note.href=row.recordUrl;note.download=row.outputName+'.json';note.textContent='处理说明';links.append(video,note);article.append(detail,links)}
  $('batchResults').append(article);
 }
 $('batchReport').textContent='已完成 '+done+' 段；未完成 '+failed+' 段。各片段独立输出，无自动合并。';
 openDialog('batchDialog');
}
$('batchClear').onclick=()=>{
 for(const row of batchResults){if(row.url)URL.revokeObjectURL(row.url);if(row.recordUrl)URL.revokeObjectURL(row.recordUrl)}
 batchResults=[];$('batchResults').replaceChildren();$('batchDialog').close();renderClipList();$('status').textContent='已清除批量输出副本，原录像保留。';
};
$('batchStart').onclick=async()=>{
 if(batchRunning||busy||!$('batchTimeCheck').checked||!evidence.offsetLabel(zoneSelect.value)||!batchRows.length||batchRows.length>MAX_BATCH||batchResults.length)return;
 $('batchConfirm').close();clearResult();batchRunning=true;batchCancelled=false;stopRequested=false;let storedBytes=0;const zone=zoneSelect.value,previous={preset:selectedPreset,settings:{...settings},quality:$('quality').value,stamp:$('stamp').checked,encoding:$('encoding').value};
 try{
  // Batch is intentionally conservative: original dimensions, no enhancement, stamp only.
  setPreset('original');$('quality').value='original';$('stamp').checked=true;$('encoding').value='auto';setBusy(false);
  for(let i=0;i<batchRows.length;i++){
   const row=batchRows[i];batchIndex=i+1;
   if(batchCancelled||document.hidden){batchResults.push({name:row.file.name,error:'已停止，未处理。'});continue}
   if(storedBytes>=MAX_BATCH_BYTES){batchResults.push({name:row.file.name,error:'本批已达到内存保护上限，请保存结果后另选本段。'});continue}
   try{
    stopRequested=false;$('status').textContent='读取 '+batchIndex+'/'+batchRows.length+' · '+row.file.name;
    const ready=waitEvent(source,'loadeddata',12000);await loadFile(row.file);await ready;
    if(file!==row.file||!validVideo()||!row.time||parseStart($('start').value)!==parseStart(row.time))throw Error('无法确认本段时间或视频元数据');
    zoneSelect.value=zone;confirmedTime=true;resize();setBusy(false);checkCancel();
    if(originalSizeBlocked||source.duration>180.001)throw Error('原始画面超过单段安全上限，请单独裁剪或调整分辨率');
    if(storedBytes+Math.ceil(bitrate()*source.duration/8*1.15)>MAX_BATCH_BYTES)throw Error('预计产生的成片超过本批内存保护上限，请分批处理');
    const range={start:0,end:source.duration},result=await encodeCurrent(range);checkCancel();
    if(storedBytes+result.blob.size>MAX_BATCH_BYTES)throw Error('成片超过本批内存保护上限，请单独处理');
    const output=makeResult(result,range,true),url=URL.createObjectURL(output.outputFile),recordUrl=URL.createObjectURL(output.recordBlob);
    storedBytes+=output.outputFile.size;batchSelected.delete(row.file);batchResults.push({name:row.file.name,outputName:output.outputFile.name,url,recordUrl,bytes:output.outputFile.size,kind:output.kind,mode:output.mode});
   }catch(e){batchResults.push({name:row.file.name,error:String(e?.message||e)});if(stopRequested||document.hidden)batchCancelled=true}
  }
 }finally{
  batchRunning=false;stopRequested=false;batchCancelled=false;Object.assign(settings,previous.settings);selectedPreset=previous.preset;
  for(const [key] of sliders){$(key).value=settings[key];$(key+'Val').textContent=(settings[key]>0?'+':'')+settings[key]}
  document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',b.dataset.preset===selectedPreset));
  $('quality').value=previous.quality;$('stamp').checked=previous.stamp;$('encoding').value=previous.encoding;resize();setBusy(false);$('status').textContent='批量处理结束，查看各段结果。';showBatchResults();
 }
};
$('cancel').onclick=()=>{if(batchRunning)batchCancelled=true;stopRequested=true;if(directOutput)directOutput.cancel().catch(()=>{});source.pause()};
$('share').onclick=async()=>{if(resultFile){try{await navigator.share({files:[resultFile],title:'录像处理副本'})}catch(e){if(e.name!=='AbortError')$('status').textContent='分享不可用，请点保存文件。'}}};
updateSummary();
