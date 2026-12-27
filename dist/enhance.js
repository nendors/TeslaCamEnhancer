'use strict';
// All enhancement is a deterministic, local per-frame transform. Original
// mode is a true pass-through of pixels before watermarking/resizing.
(function(root){
 const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)), luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
 const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
 const presets=Object.freeze({day:Object.freeze([5,8,6,-12,0]),night:Object.freeze([8,0,48,-25,55]),original:Object.freeze([0,0,0,0,0])});
 const active=s=>['brightness','contrast','shadow','highlight','denoise'].some(k=>Number(s[k])!==0);
 const uniforms=s=>[s.brightness/100,s.contrast/100,s.shadow/100,s.highlight/100,s.denoise/100];
 function tone(y,b,c,s,h){
  const band=4*y*(1-y),toe=smooth(.008,.075,y),lift=y*(1-y)/(y+.14);
  return clamp(y + b*.72*band + s*.83*lift*toe + h*.28*y*smooth(.42,.98,y) + c*.7*band*(2*y-1));
 }
 // A dark-only cross-bilateral filter. Luma difference and chroma distance
 // suppress averaging across real edges; no temporal mixing/ghost trails.
 function denoiseWeight(cr,cg,cb,r,g,b){
  return (1-smooth(.018,.105,Math.abs(luma(cr,cg,cb)-luma(r,g,b)))) *
    (1-smooth(.07,.28,Math.max(Math.abs(cr-r),Math.abs(cg-g),Math.abs(cb-b))));
 }
 function pixel(r,g,b,adj){
  const y=luma(r,g,b),v=tone(y,...adj.slice(0,4)),sat=1-adj[4]*.24*(1-smooth(.10,.48,y));
  let dr=(r-y)*sat,dg=(g-y)*sat,db=(b-y)*sat;
  const mx=Math.max(0,dr,dg,db),mn=Math.min(0,dr,dg,db);
  const scale=Math.min(1,mx>0?(1-v)/mx:1,mn<0?v/-mn:1);
  return [clamp(v+dr*scale),clamp(v+dg*scale),clamp(v+db*scale)];
 }
 // Avoid allocating a per-pixel array on the CPU fallback. Use immutable
 // source bytes for spatial filtering so scan direction never affects output.
 function apply(image,settings){
  if(!active(settings))return image;
  const d=image.data,w=image.width,h=image.height,adj=uniforms(settings),[br,co,sh,hi,den]=adj,noise=den>0?new Uint8ClampedArray(d):null;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
   const input=noise||d;let r=input[i]/255,g=input[i+1]/255,b=input[i+2]/255;
   if(noise){
    const strength=den*.78*(1-smooth(.12,.50,luma(r,g,b)));
    if(strength>0){
     let ar=r*2,ag=g*2,ab=b*2,total=2;
     for(let k=0;k<4;k++){
      const p=k===0?(x>0?i-4:i):k===1?(x+1<w?i+4:i):k===2?(y>0?i-w*4:i):(y+1<h?i+w*4:i);
      const nr=input[p]/255,ng=input[p+1]/255,nb=input[p+2]/255,q=denoiseWeight(r,g,b,nr,ng,nb);
      ar+=nr*q;ag+=ng*q;ab+=nb*q;total+=q;
     }
     r+=(ar/total-r)*strength;g+=(ag/total-g)*strength;b+=(ab/total-b)*strength;
    }
   }
   const lum=luma(r,g,b),v=tone(lum,br,co,sh,hi),sat=1-den*.24*(1-smooth(.10,.48,lum));
   const dr=(r-lum)*sat,dg=(g-lum)*sat,db=(b-lum)*sat,mx=Math.max(0,dr,dg,db),mn=Math.min(0,dr,dg,db);
   const scale=Math.min(1,mx>0?(1-v)/mx:1,mn<0?v/-mn:1);
   d[i]=clamp(v+dr*scale)*255;d[i+1]=clamp(v+dg*scale)*255;d[i+2]=clamp(v+db*scale)*255;
  }
  return image;
 }
 const fragment=`precision mediump float;
 varying vec2 uv; uniform sampler2D img; uniform vec4 adjust; uniform float denoise; uniform vec2 texel;
 float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
 float weight(vec3 c,vec3 n){vec3 q=abs(c-n);return (1.-smoothstep(.018,.105,abs(lum(c)-lum(n))))*(1.-smoothstep(.07,.28,max(q.r,max(q.g,q.b))));}
 void main(){
  vec3 c=texture2D(img,uv).rgb;
  if(all(equal(adjust,vec4(0.)))&&denoise==0.){gl_FragColor=vec4(c,1.);return;}
  float strength=denoise*.78*(1.-smoothstep(.12,.50,lum(c)));
  if(strength>0.){
   vec3 a=texture2D(img,uv-vec2(texel.x,0.)).rgb,b=texture2D(img,uv+vec2(texel.x,0.)).rgb,d=texture2D(img,uv-vec2(0.,texel.y)).rgb,e=texture2D(img,uv+vec2(0.,texel.y)).rgb;
   float wa=weight(c,a),wb=weight(c,b),wd=weight(c,d),we=weight(c,e);
   c=mix(c,(2.*c+wa*a+wb*b+wd*d+we*e)/(2.+wa+wb+wd+we),strength);
  }
  float y=lum(c),band=4.*y*(1.-y),toe=smoothstep(.008,.075,y),lift=y*(1.-y)/(y+.14);
  float v=clamp(y+adjust.x*.72*band+adjust.z*.83*lift*toe+adjust.w*.28*y*smoothstep(.42,.98,y)+adjust.y*.7*band*(2.*y-1.),0.,1.);
  vec3 chroma=(c-vec3(y))*(1.-denoise*.24*(1.-smoothstep(.10,.48,y)));
  float mx=max(0.,max(chroma.r,max(chroma.g,chroma.b))),mn=min(0.,min(chroma.r,min(chroma.g,chroma.b)));
  float sc=min(1.,min(mx>0.?(1.-v)/mx:1.,mn<0.?v/-mn:1.));
  gl_FragColor=vec4(clamp(vec3(v)+chroma*sc,0.,1.),1.);
 }`;
 const api={presets,active,uniforms,tone,pixel,apply,fragment};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.TeslaEnhance=api;
})(typeof globalThis==='object'?globalThis:this);
