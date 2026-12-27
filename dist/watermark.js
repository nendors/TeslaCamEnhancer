// An independent dashcam-style timestamp. No added vehicle speed, GPS,
// camera telemetry or branding. The same painter serves preview and export.
(function(root){
'use strict';
const FONT='ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';
const SIZES=Object.freeze({small:.022,standard:.028,large:.037});
function timeAt(start,seconds){
 if(!Number.isFinite(start)||!Number.isFinite(seconds))return '';
 const t=new Date(start+Math.floor(Math.max(0,seconds)+1e-7)*1000);
 return Number.isNaN(t.getTime())?'':t.toISOString().slice(0,19).replace('T',' ');
}
function draw(ctx,width,height,text,{corner='bl',size='standard',style='dashcam'}={}){
 if(!text||!Number.isFinite(width)||!Number.isFinite(height)||width<24||height<24)return;
 const margin=Math.max(4,Math.round(Math.min(width,height)*.017)),maxWidth=width-margin*2;
 const isBox=style==='contrast',ratio=SIZES[size]||SIZES.standard;
 ctx.save();try{
  let px=Math.max(11,Math.round(height*ratio));
  const setFont=()=>{ctx.font='500 '+px+'px '+FONT};setFont();
  let tw=ctx.measureText(text).width;
  // Preserve the timestamp as a single line on unusually narrow source footage.
  if(tw>maxWidth){px=Math.max(5,Math.floor(px*maxWidth/tw));setFont();tw=ctx.measureText(text).width;}
  const pad=isBox?Math.max(2,Math.round(px*.22)):0;
  const drawWidth=Math.min(tw,maxWidth-pad*2),x=corner.endsWith('r')?width-margin-pad-drawWidth:margin+pad;
  // Use a fixed alphabetic baseline and an ample bottom margin rather than a
  // large filled label; font size is based on the original output image.
  const baseline=corner.startsWith('t')?margin+pad+px:height-margin-pad-Math.max(1,Math.round(px*.13));
  ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.lineJoin='round';ctx.lineCap='round';
  if(isBox){ctx.fillStyle='rgba(0,0,0,.68)';ctx.fillRect(x-pad,baseline-px-pad,drawWidth+pad*2,px+pad*2+Math.ceil(px*.2));}
  else{
   ctx.strokeStyle='rgba(0,0,0,.82)';ctx.lineWidth=Math.max(1,px*.075);
   ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=Math.max(.5,px*.085);ctx.shadowOffsetX=0;ctx.shadowOffsetY=Math.max(.4,px*.045);
   ctx.strokeText(text,x,baseline,drawWidth);
   ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  }
  ctx.fillStyle='#fff';ctx.fillText(text,x,baseline,drawWidth);
 }finally{ctx.restore();}
}
const api=Object.freeze({draw,timeAt,SIZES});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TeslaWatermark=api;
})(globalThis);
