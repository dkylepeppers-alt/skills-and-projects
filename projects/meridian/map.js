// Screen-space renderer. Coordinates are odd-r, pointy-top.
function theater(canvas,pick,scaleText,later){
 const ctx=canvas.getContext('2d'),tau=Math.PI*2,rt=Math.sqrt(3),hands=new Map();
 let cx=0,cy=0,z=32,w=1,h=1,s,focus,unit,layer='Land',showGrid=true,showLabels=true,pending=false,drag=false;
 const palette=['#b8b985','#547f65','#9e927e','#d4ac7d','#39697a','#71a598','#d6c596'];
 function pos(i){let [a,b]=s.b.xy[i];return [a+(b&1)*.5,b*rt/2]}
 function pixel(i){let [a,b]=pos(i);return [(a-cx)*z+w/2,(b-cy)*z+h/2]}
 function center(i){[cx,cy]=pos(i);schedule()}
 function fit(){
  let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;
  s.b.xy.forEach((p,i)=>{let [x,y]=pos(i);a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)});
  cx=(a+c)/2;cy=(b+d)/2;z=Math.max(.7,Math.min((w-24)/(c-a+1.5),(h-68)/(d-b+1.5),80));schedule()
 }
 function zoom(n,x=w/2,y=h/2){
  let q=Math.min(150,Math.max(.7,z*n));cx+=(x-w/2)*(1/z-1/q);cy+=(y-h/2)*(1/z-1/q);z=q;schedule()
 }
 function at(x,y){
  let a=(x-w/2)/z+cx,b=(y-h/2)/z+cy,nearest=null,d=.58;
  for(let j=Math.round(b/.8660254)-1;j<=Math.round(b/.8660254)+1;j++){
   let i=M.index(s.b).map.get(Math.round(a-(j&1)*.5)+','+j);
   if(i==null)continue;
   let [u,v]=pos(i),r=Math.hypot(u-a,v-b);if(r<=d){d=r;nearest=i}
  }
  return nearest
 }
 function hex(x,y,r){ctx.beginPath();for(let k=0;k<6;k++)ctx.lineTo(x+Math.sin(k*tau/6)*r,y+Math.cos(k*tau/6)*r);ctx.closePath()}
 function path(pts,color,size=1,fill=false){
  ctx.beginPath();for(let [x,y] of pts)ctx.lineTo(x,y);
  if(fill){ctx.fillStyle=color;ctx.fill()}else{ctx.lineWidth=size;ctx.strokeStyle=color;ctx.stroke()}
 }
 function dot(x,y,r,col){ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=col;ctx.fill()}
 function text(x,y,t,col,size=11,bg){
  ctx.font='bold '+size+'px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  if(bg){let half=ctx.measureText(t).width/2+5;ctx.fillStyle=bg;ctx.fillRect(x-half,y-size*.72,2*half,size*1.5)}
  ctx.fillStyle=col;ctx.fillText(t,x,y)
 }
 function texture(t,x,y,i){
  ctx.save();ctx.translate(x,y);ctx.scale(z/44,z/44);
  let noise=k=>{let v=Math.sin(37*i+k*73.1)*4523;return v-Math.floor(v)};
  if(t===1){
   for(let a=0;a<7;a++){
    let u=noise(a)*24-12,v=noise(a+12)*22-10;
    path([[u-5,v+5],[u,v-7],[u+5,v+5]],'#254f44',1,true);
    path([[u-5,v+5],[u,v-7],[u,v+2]],'#87a568',1,true)
   }
  }else if(t===2){
   for(let a=-1;a<=1;a++){let u=a*8,v=a*a*6;
    path([[u-10,v+6],[u,v-14],[u+9,v+6]],'#615c58',1,true);
    path([[u-10,v+6],[u,v-14],[u,v+1]],'#dbc9a1',1,true);
    path([[u-4,v-6],[u,v-14],[u+4,v-6],[u,v-8]],'#f6e8cf',1,true)}
  }else if(t===3){
   ctx.rotate((i%3-1)*.2);
   for(let u of [-11,-2,7])for(let v of [-10,1]){
    ctx.fillStyle='#915c47';ctx.fillRect(u,v,7,9);ctx.fillStyle='#f3dbac';ctx.fillRect(u,v,7,4)}
  }else if(t===4||t===5){
   for(let j=-1;j<=1;j++){
    let v=j*7;path([[-11,v],[-5,v+2],[1,v],[7,v+2],[12,v]],t===4?'#6298a2':'#477f76',1.2);
    if(t===5)path([[j*6-2,v-4],[j*6,v],[j*6+2,v-6]],'#52693d',1.2)
   }
  }else if(t===0){
   for(let j=0;j<6;j++){let u=noise(j)*24-12,v=noise(9+j)*20-10;path([[u-2,v-2],[u,v+2],[u+1,v-3]],'#919961',1.1)}
  }else path([[-18,8],[-4,-3],[6,0],[18,-8]],'#957959',3);
  ctx.restore()
 }
 function draw(){
  if(!s||!w||!h)return;
  const {b,cfg}=s,me=cfg.player,visible=M.vision(s,me),sites=new Set(s.sites),stacks=new Map(),labels=[];
  ctx.fillStyle='#0e202a';ctx.fillRect(0,0,w,h);
  for(let u of s.units)if(visible.has(u.at)){
   if(!stacks.has(u.at))stacks.set(u.at,[]);
   stacks.get(u.at).push(u)
  }
  const reach=new Set();
  if(layer==='Supply')for(let i of s.sites)if(M.relation(s,me,s.owner[i])==='ally')reach.add(i);
  for(let i=0;i<b.xy.length;i++){
   let [x,y]=pixel(i);if(x< -z||x>w+z||y< -z||y>h+z)continue;
   let t=b.t[i],own=s.owner[i],known=visible.has(i)||sites.has(i),col=own>=0&&known?s.f[own].color:null;
   hex(x,y,z/rt+.27);ctx.fillStyle=layer==='Control'&&col?col:palette[t];ctx.fill();
   if(showGrid&&z>=9){ctx.lineWidth=.78;ctx.strokeStyle='#122d365a';ctx.stroke()}
   if(z>=22&&layer==='Land')texture(t,x,y,i);
   if(layer==='Supply'){
    let ok=false;for(let j of reach)if(M.dist(b,i,j)<=M.scales[cfg.scope].range){ok=true;break}
    hex(x,y,z/rt);ctx.fillStyle=ok?'#1fe3ab65':'#532d4366';ctx.fill()
   }
   if(!visible.has(i)){hex(x,y,z/rt+.3);ctx.fillStyle='#12243586';ctx.fill()}
   if(sites.has(i)){
    let r=Math.max(4,Math.min(14,z*.34));dot(x,y,r+2,'#15212c');dot(x,y,r,col||'#e9c164');
    if(z>20)text(x,y,s.f.some(f=>f.home===i)?'★':'◆','#212524',Math.max(9,r));
   }
   if(showLabels&&b.names[i]&&((sites.has(i)&&z>16)||z>53))labels.push([x,y+Math.min(24,z*.42),b.names[i].slice(0,21)])
  }
  for(let u of s.units)if(u.f===me&&s.orders[u.id]&&s.orders[u.id].type==='march'){
   let p=M.route(s,u.at,s.orders[u.id].to);if(!p)continue;
   ctx.setLineDash([5,4]);path([u.at,...p].map(pixel),'#102a34',3);ctx.setLineDash([]);dot(...pixel(s.orders[u.id].to),5,'#fff8da')
  }
  for(let i in s.memory)if(!visible.has(+i)){let [x,y]=pixel(+i);text(x,y,'?',s.f[s.memory[i].f].color,13,'#11262e')}
  for(let [i,us] of stacks){
   let [x,y]=pixel(i),ids=Array.from(new Set(us.map(u=>u.f)));
   let r=Math.max(4,Math.min(19,z*.37));if(sites.has(i))y-=r*.55;
   ids.forEach((id,k)=>{
    let a=x+(k-(ids.length-1)/2)*r*1.3,count=us.filter(u=>u.f===id).length;
    ctx.fillStyle=us.some(u=>u.id===unit&&u.f===id)?'#fff5ca':'#0c222b';ctx.fillRect(a-r-2,y-r*.68-2,2*r+4,r*1.36+4);
    ctx.fillStyle=s.f[id].color;ctx.fillRect(a-r,y-r*.68,2*r,r*1.36);
    if(r>=8)text(a,y,s.f[id].name[0].toUpperCase()+(count>1?'×'+count:''),'#10262e',Math.min(12,r*.84))
   })
  }
  if(focus!=null){hex(...pixel(focus),z/rt);ctx.strokeStyle='#fff5c2';ctx.lineWidth=2.5;ctx.stroke()}
  const taken=[];
  for(let [x,y,t] of labels){
   let width=t.length*6.5+12;
   if(taken.some(([a,b,l])=>Math.abs(a-x)<(l+width)/2&&Math.abs(b-y)<17))continue;
   taken.push([x,y,width]);text(x,y,t,'#fff9de',11,'#10212bde')
  }
  scaleText.textContent=(b.unit||M.scales[cfg.scope].unit)+' / hex · '+layer
 }
 function schedule(){if(!pending){pending=true;const show=()=>{if(pending){pending=false;draw()}};requestAnimationFrame(show);later(show,80)}}
 function resize(){let r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;let dpi=Math.min(2,devicePixelRatio||1);if(w===r.width&&h===r.height&&canvas.width===Math.floor(w*dpi))return;w=r.width;h=r.height;canvas.width=w*dpi;canvas.height=h*dpi;ctx.setTransform(dpi,0,0,dpi,0,0);draw()}
 const observer=new ResizeObserver(resize);observer.observe(canvas);
 function local(e){let r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);let p=local(e);hands.set(e.pointerId,p);drag=hands.size>1};
 canvas.onpointermove=e=>{
  let old=hands.get(e.pointerId);if(!old)return;let p=local(e);
  if(hands.size===2){
   let other=Array.from(hands.entries()).find(([id])=>id!==e.pointerId)[1];
   let len=v=>Math.hypot(v[0]-other[0],v[1]-other[1]);
   zoom(len(p)/Math.max(1,len(old)),(p[0]+other[0])/2,(p[1]+other[1])/2);drag=true
  }else{
   if(!drag&&Math.hypot(p[0]-old[0],p[1]-old[1])<4)return;
   cx-=(p[0]-old[0])/z;cy-=(p[1]-old[1])/z;drag=true;schedule()
  }
  hands.set(e.pointerId,p)
 };
 canvas.onpointerup=e=>{if(hands.has(e.pointerId)&&!drag){let i=at(...local(e));if(i!=null)pick(i)}hands.delete(e.pointerId)};
 canvas.onpointercancel=canvas.onlostpointercapture=e=>hands.delete(e.pointerId);
 canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.82:1.22,...local(e))};
 return {fit,center,zoom,resize,destroy:()=>observer.disconnect(),layer:v=>{layer=v;schedule()},grid:()=>{showGrid=!showGrid;schedule()},labels:()=>{showLabels=!showLabels;schedule()},set:(state,i,u)=>{s=state;focus=i;unit=u;schedule()},locate:i=>{z=Math.max(z,42);center(i)}}
}
