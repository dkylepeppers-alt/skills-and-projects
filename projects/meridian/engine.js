// Meridian. Pure simulation core. JSON state only, no host access.
const M = (() => {
'use strict';
if(typeof module!=='undefined'&&module.exports)var Service=require('./service');
const colors=['#4bdbcf','#fc826c','#eac368','#ac99ff','#80cb74','#ef89bb','#71b5ff','#e4e3b4','#fcac58','#74e6ff','#d8a0fa','#cfb496'];
const names=['Aster','Brass League','Nacre','Vesper','Linden','Coral Union','Sky Court','Hearth','Ochre','Glacier','Orchid','Stone'];
const scales={
 Tactical:{label:'companies',time:'30 min',size:15,steps:3,radius:3,range:5,teams:4,unit:'250 m',income:2},
 Operational:{label:'brigades',time:'1 day',size:25,steps:4,radius:4,range:8,teams:5,unit:'10 km',income:3},
 Strategic:{label:'armies',time:'1 week',size:39,steps:6,radius:6,range:12,teams:6,unit:'75 km',income:5}
};
const settings={
 'The Salt Charter':{land:'Coast',goal:'Points',rounds:18,scope:'Operational',story:'The coastal assembly has dissolved. Its charter passes to the faction with the most influence at the end of the season.'},
 'Orchard Line':{land:'Woodlands',goal:'Majority',rounds:14,scope:'Tactical',story:'The harvest councils are choosing a governor. Keep a majority of the marked districts for three successive turns.'},
 'The Long Frost':{land:'Highlands',goal:'Endurance',rounds:24,scope:'Strategic',story:'Winter isolates the uplands. Keep your home and a formation in play until the thaw. Several factions can survive.'},
 'Open table':{land:'Plains',goal:'Sandbox',rounds:30,scope:'Operational',story:'Draw a new theater and set your own terms. Play continues until you end the campaign.'}
};
const terrain=['plain','woods','ridge','town','water','marsh','road'];
const cost=[1,2,3,1,Infinity,2,1],bonus=[0,1,2,1,0,0,0];
const copy=x=>JSON.parse(JSON.stringify(x));
function check(condition,msg){if(!condition)throw Error(msg)}
function rng(s){
 let v=2166136261;
 for (let c of String(s))v=Math.imul(v^c.charCodeAt(0),16777619);
 return ()=>{v=(Math.imul(v,1664525)+1013904223)>>>0;return v/4294967296};
}
const key=(x,y)=>x+','+y;
const cache=new WeakMap();
function index(b){
 if(cache.has(b))return cache.get(b);
 const map=new Map(b.xy.map(([x,y],i)=>[key(x,y),i]));
 const around=b.xy.map(([x,y])=>{
  const p=y&1;
  return [[x-1,y],[x+1,y],[x+p-1,y-1],[x+p,y-1],[x+p-1,y+1],[x+p,y+1]].map(v=>map.get(key(...v))).filter(i=>i!=null)
 });
 const out={map,around};cache.set(b,out);return out;
}
function dist(b,a,c){
 const [x,y]=b.xy[a],[u,v]=b.xy[c];
 const dx=x-Math.floor(y/2)-u+Math.floor(v/2),dy=y-v;
 return Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dx+dy));
}
function gen(size,land,seed){
 check(Number.isInteger(size)&&size>=9&&size<=200,'Board side must be 9–200.');
 const rand=rng(seed+land),b={xy:[],t:[],names:{},notes:{},codes:[],source:land};
 const phase=Array.from({length:6},()=>rand()*6.28);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const h=Math.sin(x*.48+phase[0])+Math.cos(y*.57+phase[1])+Math.sin((x-y)*.31+phase[2])+rand()*.85;
  let t=h>(land==='Highlands'?1.3:2.55)?2:h>(land==='Woodlands'?.04:1.15)?1:h< -1.26?5:0;
  if(land==='Coast'&&x<size*(.11+.074*Math.sin(y*.45+phase[3])))t=4;
  if(land==='Plains'&&rand()<.55)t=0;
  if(t!==4&&(x===Math.floor(size*.51)||y===Math.floor(size*.52)))t=6;
  b.xy.push([x,y]);b.t.push(t);b.codes.push((x+1)+'·'+(y+1))
 }
 return b;
}
function importBoard(o){
 if(o.format==='meridian-board'){validateBoard(o.board);return copy(o.board)}
 const rows=o.definition&&o.definition.locations;
 check(Array.isArray(rows),'Expected a Meridian board or a numbered World Maps hex export.');
 const b={xy:[],t:[],names:{},notes:{},codes:[],source:String(o.name||'Imported').slice(0,90)};
 for(const l of rows){
  let m=/^[qv](\d\d)(\d\d)$/i.exec(l.id);
  if(!m||l.status==='archived')continue;
  if(!b.unit)b.unit=/^q/i.test(l.id)?'¼ mi':'1 mi';let i=b.xy.length,n=String(l.name||'').split(' · ')[0],d=String(l.description||'');
  let word=(d.match(/Terrain: ([^.,]+)/i)||d.match(/• ([^.]+)/)||[])[1]||n;
  b.xy.push([+m[1],+m[2]]);b.codes.push(m[1]+m[2]);
  b.t.push(/open water/i.test(word)?4:/pine woods|forest/i.test(word)?1:/bottomland|marsh/i.test(word)?5:/built-up/i.test(word)||l.kind==='settlement'||l.icon==='🏭'?3:/ridge/i.test(word)?2:/road corridor/i.test(d)?6:0);
  if(!String(l.name).includes(' · ')&&n)b.names[i]=n.slice(0,120);
  b.notes[i]=d.slice(0,1000)
 }
 validateBoard(b);return b;
}
function validateBoard(b){
 check(b&&Array.isArray(b.xy)&&b.xy.length>=20&&b.xy.length<=40000,'Use 20–40,000 cells with unique coordinates. Only qCCRR and vCCRR World Maps grids are supported.');
 check(Array.isArray(b.t)&&b.t.length===b.xy.length&&b.t.every(t=>Number.isInteger(t)&&t>=0&&t<7),'Invalid terrain.');
 check(b.xy.every(a=>Array.isArray(a)&&a.length===2&&a.every(n=>Number.isInteger(n)&&Math.abs(n)<=10000))&&index(b).map.size===b.xy.length,'Bad or overlapping cells.');
 check(Array.isArray(b.codes)&&b.codes.length===b.xy.length&&b.codes.every(v=>typeof v==='string')&&new Set(b.codes).size===b.xy.length,'Invalid cell IDs.');
 for(const k of ['notes','names'])check(b[k]&&Object.keys(b[k]).every(i=>b.xy[i]&&typeof b[k][i]==='string'),'Invalid place data.');
}
function defaults(title='The Salt Charter'){
 const a=settings[title];
 return {...a,title,seed:'LANTERN',size:scales[a.scope].size,count:4,player:0,fog:true,events:true,teams:scales[a.scope].teams,
 factions:names.map((name,i)=>({name,color:colors[i],style:['Balanced','Bold','Builder','Guardian'][i%4]})),
 rel:names.map((_,i)=>names.map((_,j)=>i===j||i+j===2&&i*j===0?'ally':i+j===4?'neutral':'enemy'))}
}
function component(b){
 const seen=new Set();let best=[];
 for(let i=0;i<b.xy.length;i++){
  if(seen.has(i)||b.t[i]===4)continue;
  let q=[i];seen.add(i);
  for(let a of q)for(let n of index(b).around[a])if(!seen.has(n)&&b.t[n]!==4){seen.add(n);q.push(n)}
  if(q.length>best.length)best=q;
 }
 return best;
}
function start(cfg,b=gen(cfg.size,cfg.land,cfg.seed)){
 validateBoard(b);
 const {count,teams,player}=cfg;
 check(scales[cfg.scope]&&Number.isInteger(count)&&count>=2&&count<=12&&Number.isInteger(teams)&&teams>0&&teams<=12&&player>=0&&player<count,'Invalid faction setup.');
 let land=component(b),rand=rng(cfg.seed),chosen=[];
 check(land.length>=count*4,'Not enough connected land. Use fewer factions or a larger board.');
 function far(){
  let max=-1,cell;
  for(let a of land){
   let d=chosen.reduce((v,p)=>Math.min(v,dist(b,a,p)),Infinity);
   if(d&&d+rand()*.8>max){max=d+rand()*.8;cell=a}
  }
  chosen.push(cell);return cell
 }
 chosen.push(land[Math.floor(rand()*land.length)]);
 while(chosen.length<count)far();
 const mapCenter=b.xy.reduce((a,[x,y])=>[a[0]+x/b.xy.length,a[1]+y/b.xy.length],[0,0]);
 const center=land.filter(i=>!chosen.includes(i)).sort((a,c)=>Math.hypot(b.xy[a][0]-mapCenter[0],b.xy[a][1]-mapCenter[1])-Math.hypot(b.xy[c][0]-mapCenter[0],b.xy[c][1]-mapCenter[1]))[0];
 chosen.push(center);
 while(chosen.length<count*2+1)far();
 let s={cfg:copy(cfg),b:copy(b),turn:1,weather:'Clear',done:'',orders:{},log:[],units:[],sites:chosen,owner:b.xy.map(()=>-1),serial:0,memory:{},lore:[],journal:[],target:0};
 s.f=cfg.factions.slice(0,count).map((f,id)=>({...f,id,home:chosen[id],score:0,funds:8,streak:0}));
 Service.initialize(s);
 chosen.forEach((a,i)=>{
  if(!s.b.names[a])s.b.names[a]=(i<count?s.f[i].name+' seat':['Cinder','Pearl','Rowan','Amber','Slate','Delta','Oriel','Dusk','Mica','Iris','Larch','Vale','Bell'][i-count]+' Hall');
 });
 for(const f of s.f){
  s.owner[f.home]=f.id;
  const near=index(b).around[f.home].filter(i=>b.t[i]!==4&&!chosen.includes(i));
  for(let j=0;j<teams;j++)spawn(s,f.id,j&&near[j-1]!=null?near[j-1]:f.home);
 }
 s.log=['Campaign opened. '+cfg.story];observe(s);return s;
}
function spawn(s,f,at){
 let u={id:++s.serial,f,at,hp:10,spirit:6,stock:5,guard:0};
 Service.create(s,u);s.units.push(u);return u
}
const relation=(s,i,j)=>i===j?'ally':j<0?'unclaimed':s.cfg.rel[i][j];
const friendly=(s,i,j)=>relation(s,i,j)==='ally';
const label=(s,i)=>s.b.names[i]||terrain[s.b.t[i]]+' '+s.b.codes[i];
function vision(s,f){
 if(!s.cfg.fog)return new Set(s.b.t.map((_,i)=>i));
 let q=[],seen=new Set();
 for(let u of s.units)if(friendly(s,f,u.f)&&!seen.has(u.at)){q.push(u.at);seen.add(u.at)}
 for(let i of s.sites)if(friendly(s,f,s.owner[i])&&!seen.has(i)){q.push(i);seen.add(i)}
 for(let j=0;j<Math.max(1,scales[s.cfg.scope].radius-(s.weather==='Mist'?2:0));j++){
  let next=[];for(let i of q)for(let a of index(s.b).around[i])if(!seen.has(a)){seen.add(a);next.push(a)}
  q=next;
 }
 return seen
}
function observe(s){
 let v=vision(s,s.cfg.player);
 for(let i of v)delete s.memory[i];
 for(let u of s.units)if(v.has(u.at)&&!friendly(s,s.cfg.player,u.f))s.memory[u.at]={f:u.f,turn:s.turn};
 for(let i in s.memory)if(s.turn-s.memory[i].turn>4)delete s.memory[i];
}
function steps(s){return Math.max(3,scales[s.cfg.scope].steps-(s.weather==='Rain'?1:0))}
function route(s,from,to,limit=Infinity){
 if(from===to)return [];
 let {b}=s,edges=index(b).around;
 if(b.t[to]==null||b.t[to]===4)return null;
 // Bucketed shortest paths with integer terrain costs.
 let bags=[[from]],ds=new Map([[from,0]]),prev=new Map();
 for(let d=0;d<bags.length&&d<=limit;d++){
  for(const i of bags[d]||[]){
   if(ds.get(i)!==d)continue;
   if(i===to){let out=[];while(to!==from){out.push(to);to=prev.get(to)}return out.reverse()}
   for(let n of edges[i]){
    let next=d+cost[b.t[n]];
    if(next<=limit&&next<(ds.has(n)?ds.get(n):Infinity)){
     ds.set(n,next);prev.set(n,i);(bags[next]||(bags[next]=[])).push(n)
    }
   }
  }
 }
 return null
}
function supply(s,u){
 return s.sites.some(i=>friendly(s,u.f,s.owner[i])&&dist(s.b,i,u.at)<=scales[s.cfg.scope].range)
}
function plan(s,id,type,to){
 let u=s.units.find(t=>t.id===id);check(!s.done&&u&&u.f===s.cfg.player,'Select a friendly formation.');
 check(['march','guard','recover'].includes(type),'Unknown order.');
 if(type==='march')check(route(s,u.at,to)!==null,'No land route.');
 s.orders[id]={type,to:type==='march'?to:u.at};
}
function recruit(s,f){
 check(!s.done&&s.owner[f.home]===f.id&&f.funds>=8&&s.units.filter(u=>u.f===f.id).length<30,'Requires your home, 8 credits and a free roster slot.');
 f.funds-=8;return spawn(s,f.id,f.home);
}
function treaty(s,i,j,r){
 check(i!==j&&['enemy','neutral','ally'].includes(r),'Invalid relation');
 s.cfg.rel[i][j]=s.cfg.rel[j][i]=r;observe(s)
}
function auto(s,u,rand,visible){
 const f=s.f[u.f],g=f.style;
 if(u.readiness<30||u.hp<=(g==='Bold'?2:5)||u.stock<=1)return {type:'recover'};
 if(s.sites.includes(u.at)&&s.owner[u.at]===u.f&&g==='Guardian'&&rand()<.72)return {type:'guard'};
 let best=-Infinity,to=u.at;
 const hasGoals=s.sites.some(j=>['unclaimed','enemy'].includes(relation(s,u.f,s.owner[j])));
 for(const i of s.sites){
  const r=relation(s,u.f,s.owner[i]);
  if(s.owner[i]===u.f&&hasGoals)continue;
  if(r==='neutral'||(r==='ally'&&s.owner[i]!==u.f))continue;
  let weight=(s.owner[i]===u.f?0:r==='unclaimed'?(g==='Builder'?18:11):(g==='Bold'?19:12));
  if(i===f.home&&s.owner[i]!==u.f)weight+=25;
  if(visible.has(i)&&s.units.some(t=>t.at===i&&relation(s,u.f,t.f)==='enemy'))weight+=g==='Bold'?3:-2;
  const value=weight+rand()*5-dist(s.b,u.at,i)*Math.min(.8,15/Math.sqrt(s.b.xy.length));
  if(value>best){best=value;to=i}
 }
 return to===u.at?{type:'guard'}:{type:'march',to}
}
function resolve(s){
 check(!s.done,'Campaign finished.');
 const currentWeather=s.weather,rand=rng(s.cfg.seed+'#'+s.turn),player=s.cfg.player,L=[],before=vision(s,player);
 let add=x=>L.push(x),actors=s.f.map(f=>vision(s,f.id));
 for(const f of s.f)if(f.id!==player&&f.funds>=8&&s.owner[f.home]===f.id&&s.units.filter(u=>u.f===f.id).length<Math.min(30,s.cfg.teams+3))recruit(s,f);
 let plans={},keep={};
 for(let u of s.units){
  let o=u.f===player?s.orders[u.id]||{type:'guard'}:auto(s,u,rand,actors[u.f]);
  let path=o.type==='march'?route(s,u.at,o.to):[];
  let budget=steps(s),trail=[];
  for(let i of path||[]){budget-=cost[s.b.t[i]];if(budget<0)break;trail.push(i)}
  plans[u.id]={o,trail,moved:0};
  u.guard=o.type==='guard'?2:0;
  if(o.type==='recover'){
   u.hp=Math.min(10,u.hp+(supply(s,u)?3:1));u.spirit=Math.min(8,u.spirit+2);u.stock=Math.min(5,u.stock+2)
  }
 }
 let contested=new Set(),halt=new Set();
 for(let k=0;k<steps(s);k++){
  const prev=s.units.map(u=>u.at);
  const dest=s.units.map(u=>!halt.has(u.id)&&plans[u.id].trail[k]!=null?plans[u.id].trail[k]:u.at);
  // Hostile exchanges meet at the same cell. Resolve all changes together.
  for(let i=0;i<dest.length;i++)for(let j=0;j<i;j++)if(prev[i]!==prev[j]&&dest[i]===prev[j]&&dest[j]===prev[i]&&relation(s,s.units[i].f,s.units[j].f)==='enemy')dest[i]=dest[j]=Math.min(prev[i],prev[j]);
  const stacks=new Map();
  s.units.forEach((u,i)=>{if(u.at!==dest[i])plans[u.id].moved++;u.at=dest[i];if(!stacks.has(u.at))stacks.set(u.at,[]);stacks.get(u.at).push(u)});
  for(let [cell,stack] of stacks)if(stack.some(u=>stack.some(v=>relation(s,u.f,v.f)==='enemy'))){
   contested.add(cell);stack.forEach(u=>halt.add(u.id))
  }
 }
 const after=vision(s,player),damage={};
 for(let cell of contested){
  let stack=s.units.filter(u=>u.at===cell);
  for(let u of stack){
   const rivals=stack.filter(v=>relation(s,u.f,v.f)==='enemy');
   if(!rivals.length)continue;
   const pressure=rivals.reduce((v,r)=>v+(r.hp*.35+r.spirit*.34+(r.stock?1:0)+Service.tier(r)*.45)*(.65+r.readiness*.0035)*(.75+rand()*.5),0);
   const group=stack.filter(v=>friendly(s,u.f,v.f)).length;
   damage[u.id]=Math.max(1,Math.round(pressure/(group*1.75)-u.guard-bonus[s.b.t[cell]]*.5));
  }
  if(before.has(cell)||after.has(cell))add('Contest at '+label(s,cell)+' · '+stack.map(u=>s.f[u.f].name+' #'+u.id+' −'+(damage[u.id]||0)).join(', '));
 }
 for(let u of s.units){
  if(damage[u.id]){u.hp-=damage[u.id];u.spirit=Math.max(1,u.spirit-1)}
  const old=Service.rank(u),p=plans[u.id];
  Service.finish(s,u,p.o.type,p.moved,!!damage[u.id]);
  if(u.f===player){
   if(u.hp<=0)add(u.name+' #'+u.id+' dissolved.');
   else if(old!==Service.rank(u))add(u.name+' #'+u.id+' became '+Service.rank(u)+'.')
  }
 }
 s.units=s.units.filter(u=>u.hp>0);
 for(let i of s.sites){
  let occupants=s.units.filter(u=>u.at===i).sort((a,b)=>b.hp-a.hp||a.id-b.id);
  if(!occupants.length)continue;
  let prev=s.owner[i],f=occupants[0].f;
  if(occupants.some(u=>!friendly(s,f,u.f))||relation(s,f,prev)==='neutral'||friendly(s,f,prev))continue;
  s.owner[i]=f;add(s.f[f].name+' claimed '+label(s,i)+'.')
 }
 for(let u of s.units){
  if(!s.sites.includes(u.at)&&[ 'unclaimed','enemy'].includes(relation(s,u.f,s.owner[u.at]))&&!s.units.some(v=>v.at===u.at&&!friendly(s,u.f,v.f)))s.owner[u.at]=u.f;
  u.stock=Math.max(0,Math.min(5,u.stock+(supply(s,u)?2:-1)));
  if(!u.stock){u.spirit=Math.max(1,u.spirit-1);u.hp=Math.max(1,u.hp-1)}
  let o=plans[u.id].o;
  if(u.f===player&&o.type==='march'&&o.to!==u.at)keep[u.id]=o;
 }
 s.orders=keep;
 for(const f of s.f){
  const held=s.sites.filter(i=>s.owner[i]===f.id).length;
  f.score+=held;f.funds+=held*scales[s.cfg.scope].income;
  f.streak=held>s.sites.length/2?f.streak+1:0;
 }
 if(s.cfg.events){
  s.weather=['Clear','Clear','Rain','Mist','Clear'][Math.floor(rand()*5)];
  if(rand()<.22){let f=s.f[Math.floor(rand()*s.f.length)];f.funds+=4;add(f.name+' received 4 relief credits.')}
 }else s.weather='Clear';
 for(const e of s.timeline||[])if(e.turn===s.turn){
  const f=s.f[e.a],g=s.f[e.b];
  add(e.text);
  if(e.type==='Grant 8 credits'){f.funds+=8;add(f.name+' received 8 credits.')}
  if(e.type==='Reinforcement'){
   if(s.owner[f.home]===f.id&&s.units.filter(u=>u.f===f.id).length<30){spawn(s,f.id,f.home);add(f.name+' raised a formation.')}
   else add(f.name+' could not raise a formation.')
  }
  if(['ally','neutral','enemy'].includes(e.type)){
   s.cfg.rel[f.id][g.id]=s.cfg.rel[g.id][f.id]=e.type;add(f.name+' / '+g.name+' · '+e.type);
  }
  if(['Rain','Clear','Mist'].includes(e.type)){s.weather=e.type;add('Next weather · '+e.type)}
 }
 const alive=f=>s.units.some(u=>u.f===f.id)||s.owner[f.home]===f.id;
 const winners=s.f.filter(f=>f.streak>=3),left=s.f.filter(alive);
 if(s.cfg.goal!=='Sandbox'){
  if(s.cfg.goal==='Majority'&&winners.length)s.done=winners[0].name+' held the majority for three turns.';
  else if(left.length<=1)s.done=left.length?left[0].name+' is the last faction standing.':'All factions eliminated.';
  else if(s.turn>=s.cfg.rounds){
   let high=Math.max(...s.f.map(f=>f.score)),end=s.f.filter(f=>s.cfg.goal==='Endurance'?s.owner[f.home]===f.id&&s.units.some(u=>u.f===f.id):f.score===high);
   s.done=end.length?'Result · '+end.map(f=>f.name).join(' + ')+(s.cfg.goal==='Endurance'?' survived.':' led on points. '):'No faction survived with its home.'
  }
 }
 const me=s.f[player];add(me.name+' · '+me.score+' points · '+me.funds+' credits.');
 s.log=L;s.journal.push({turn:s.turn,weather:currentWeather,events:L});s.turn++;observe(s);return s;
}
return {Service,settings,scales,terrain,cost,colors,copy,check,gen,importBoard,validateBoard,defaults,start,index,dist,vision,observe,route,steps,supply,plan,recruit,treaty,resolve,relation,label,component};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=M;
