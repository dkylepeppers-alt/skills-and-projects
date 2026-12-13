// Persistent command structure and service records shared by both clients.
const Service=(()=>{
 const levels={Tactical:['Company','Battalion'],Operational:['Brigade','Corps'],Strategic:['Army','Theater']};
 const title=(s,id)=>levels[s.cfg.scope][0]+' '+id;
 const rank=u=>u.xp>=12?'Veteran':u.xp>=4?'Seasoned':'Green';
 const tier=u=>u.xp>=12?2:u.xp>=4?1:0;
 const ready=u=>u.readiness<30?'Exhausted':u.readiness<60?'Tired':'Ready';
 function initialize(s){
  s.serviceVersion=1;
  s.retired=[];
  s.commands=s.f.map(f=>[1,2,3].map(n=>levels[s.cfg.scope][1]+' '+n))
 }
 function create(s,u,legacy=false){
  const count=s.units.filter(v=>v.f===u.f&&v.id<u.id).length;
  Object.assign(u,{name:title(s,u.id),command:Math.floor(count/3)%3,xp:0,readiness:100,
   raised:legacy?null:s.turn,served:0,contests:0,hexesMoved:0})
 }
 function verify(s){
  const valid=t=>typeof t==='string'&&t.trim().length>0&&t.length<=40;
  const positive=n=>Number.isSafeInteger(n)&&n>=0;
  if(s.serviceVersion===undefined){
   if(s.commands||s.retired||s.units.some(u=>u.readiness!==undefined))throw Error('Incomplete service data.');
   initialize(s);for(const u of s.units)create(s,u,true)
  }
  if(s.serviceVersion!==1||!Array.isArray(s.commands)||s.commands.length!==s.f.length||
   !s.commands.every(g=>Array.isArray(g)&&g.length===3&&g.every(valid)&&new Set(g.map(a=>a.toLowerCase())).size===3)||
   !Array.isArray(s.retired))throw Error('Invalid command roster.');
  const ids=new Set();
  for(const u of [...s.units,...s.retired]){
   if(!positive(u.id)||!u.id||u.id>s.serial||ids.has(u.id)||!positive(u.f)||!s.f[u.f]||
    !positive(u.command)||u.command>2||!valid(u.name)||![u.readiness,u.served,u.contests,u.hexesMoved,u.xp].every(positive)||
    u.readiness>100||u.xp>20||u.contests>u.served||!(u.raised===null||positive(u.raised)&&u.raised>=1&&u.raised<=s.turn))
    throw Error('Invalid service record.');
   ids.add(u.id)
  }
  if(!s.retired.every(u=>positive(u.lost)&&u.lost<s.turn&&valid(u.commandName)))throw Error('Invalid archive.')
 }
 function edit(s,id,name,group){
  const u=s.units.find(v=>v.id===id&&v.f===s.cfg.player);
  name=name.trim();
  if(s.done||!u||!name||name.length>40||![0,1,2].includes(group))throw Error('Choose an active formation, name and command.');
  u.name=name;u.command=group
 }
 function rename(s,n,name){
  const g=s.commands[s.cfg.player];name=name.trim();
  if(s.done||![0,1,2].includes(n)||!name||name.length>40||g.some((t,i)=>i!==n&&t.toLowerCase()===name.toLowerCase()))throw Error('Choose a distinct command name.');
  g[n]=name
 }
 function order(s,n,type){
  const group=s.units.filter(u=>u.f===s.cfg.player&&u.command===n);
  if(s.done||!group.length||!['guard','recover','clear'].includes(type))throw Error('Invalid command order.');
  for(const u of group){
   if(type==='clear')delete s.orders[u.id];else s.orders[u.id]={type,to:u.at}
  }
 }
 function finish(s,u,action,distance,contested){
  u.served++;u.hexesMoved+=distance;
  if(contested)u.contests++;
  u.xp=Math.min(20,u.xp+(contested?2:distance?1:0));
  const delta=action==='recover'?35:action==='guard'?10:distance?-12:0;
  u.readiness=Math.max(0,Math.min(100,u.readiness+delta-(contested?18:0)-(u.stock?0:8)));
  if(u.hp<=0)s.retired.push({...u,lost:s.turn,commandName:s.commands[u.f][u.command]})
 }
 return {initialize,create,verify,edit,rename,order,finish,rank,ready,tier}
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Service;
