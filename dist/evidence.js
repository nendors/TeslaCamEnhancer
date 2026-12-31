// Local metadata helpers. Filename time is a candidate, never trusted proof.
(function(root){
'use strict';
const cameras=Object.freeze({front:'前方',back:'后方',rear:'后方',left_repeater:'左侧',right_repeater:'右侧',left_pillar:'左前柱',right_pillar:'右前柱',left:'左侧',right:'右侧'});
function parseStart(v){
 const m=String(v).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);if(!m)return null;
 const [y,mo,d,h,mi,s]=m.slice(1).map(x=>x===undefined?0:Number(x));if(y<1900||y>9999)return null;
 const t=Date.UTC(y,mo-1,d,h,mi,s),dt=new Date(t);
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d&&dt.getUTCHours()===h&&dt.getUTCMinutes()===mi&&dt.getUTCSeconds()===s?t:null;
}
function fileInfo(name){
 const m=String(name).match(/^(\d{4}-\d{2}-\d{2})[_T ](\d{2})[-:](\d{2})[-:](\d{2})(?:-([a-z_]+))?\.(mp4|mov)$/i);
 if(!m)return {time:'',camera:'unknown',cameraLabel:'未知视角'};
 const time=m[1]+'T'+m[2]+':'+m[3]+':'+m[4],raw=(m[5]||'').toLowerCase(),camera=Object.hasOwn(cameras,raw)?raw==='back'?'rear':raw==='left'?'left_repeater':raw==='right'?'right_repeater':raw:'unknown';
 return {time:parseStart(time)!==null?time:'',camera,cameraLabel:cameras[camera]||'未知视角'};
}
function offsetLabel(v){const m=String(v).match(/^([+-])(\d{2}):(\d{2})$/);if(!m)return null;const h=Number(m[2]),mi=Number(m[3]);if(mi>59||h>14||(h===14&&mi!==0)||m[1]==='-'&&(h>12||(h===12&&mi!==0)))return null;return 'UTC'+m[1]+m[2]+':'+m[3];}
function timestamp(t,seconds){if(!Number.isFinite(t)||!Number.isFinite(seconds))return '';const d=new Date(t+Math.floor(Math.max(0,seconds)+1e-7)*1000);return Number.isNaN(d.valueOf())||d.getUTCFullYear()>9999?'':d.toISOString().slice(0,19).replace('T',' ');}
function preciseTimestamp(t,seconds){if(!Number.isFinite(t)||!Number.isFinite(seconds))return null;const d=new Date(t+Math.round(Math.max(0,seconds)*1000));return Number.isNaN(d.valueOf())||d.getUTCFullYear()>9999?null:d.toISOString().slice(0,23).replace('T',' ')}
function orderedFiles(files){return [...files].map((file,index)=>({file,index,...fileInfo(file.name)})).sort((a,b)=>Number(!a.time)-Number(!b.time)||a.time.localeCompare(b.time)||a.camera.localeCompare(b.camera)||a.index-b.index)}
// Preview only the first explicitly imported file; sorting is presentation only.
function initialClip(rows){return rows.reduce((first,row)=>!first||row.index<first.index?row:first,null)}
function provenance({filenameTime,chosenTime,confirmed,demo=false}){
 const chosen=parseStart(chosenTime),nameTime=parseStart(filenameTime);if(chosen===null)return 'unconfirmed';
 const fromName=nameTime!==null&&nameTime===chosen;
 if(demo&&(confirmed||fromName))return 'synthetic-demo';
 if(confirmed)return fromName?'filename-confirmed-by-user':'user-calibrated';
 return fromName?'filename-auto-unverified':'unconfirmed';
}
function manifest({file,range,start,offset,confirmed,demo,stamped,settings,preset,output,mode,width,height,style,corner,font,sourceDuration}){
 const info=fileInfo(file.name),base=parseStart(start),timeSource=provenance({filenameTime:info.time,chosenTime:start,confirmed,demo});
 return {schema:'teslacam-derivative-v1',toolVersion:'0.6.1',notice:'处理副本，非原始录像；文件名和手工输入均非独立时间鉴定。请保留原文件。',syntheticDemo:!!demo,source:{name:file.name,sizeBytes:file.size,durationSeconds:sourceDuration,camera:info.camera,filenameLocalTime:info.time||null},time:{provenance:timeSource,confirmedByUser:!!confirmed,recordingStartLocal:base===null?null:start,timezone:offsetLabel(offset),watermarkEnabled:!!stamped,clipStartLocal:stamped&&timeSource!=='unconfirmed'&&offsetLabel(offset)?preciseTimestamp(base,range.start):null,clipEndExclusiveLocal:stamped&&timeSource!=='unconfirmed'&&offsetLabel(offset)?preciseTimestamp(base,range.end):null},selection:{startSeconds:range.start,endExclusiveSeconds:range.end},processing:{preset,enhancement:{...settings},watermark:{enabled:!!stamped,style,corner,font},outputWidth:width,outputHeight:height,reencoded:true,audioRemoved:true,encodingMode:mode,boundaries:mode==='兼容实时编码'?'approximate':'source-timeline-sampled-30fps'},output};
}
const api={parseStart,fileInfo,offsetLabel,timestamp,orderedFiles,initialClip,provenance,manifest};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TeslaEvidence=Object.freeze(api);
})(globalThis);
