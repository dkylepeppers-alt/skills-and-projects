const assert=require('node:assert/strict'),fs=require('node:fs');
const M=global.M=require('./engine'),C=require('./campaign');
let turns=0;
for(let preset in M.settings)for(let count of [2,5,12]){
 const cfg={...M.defaults(preset),count,player:count-1,seed:'Lime'+count};
 let a=M.start(cfg);a.timeline=[{turn:1,type:'Rain',a:0,b:1,text:'River season'}];
 for(let i=0;i<cfg.rounds&&!a.done;i++){
  C.verify(a);
  const u=a.units.find(t=>t.f===cfg.player);
  if(u)M.plan(a,u.id,'march',a.sites[count]);
  const b=C.load({format:'meridian-save',version:1,state:M.copy(a)});
  M.resolve(a);M.resolve(b);assert.deepEqual(a,b);C.verify(a);turns++;
  if(i===0)assert.equal(a.weather,'Rain')
 }
 assert.equal(!!a.done,cfg.goal!=='Sandbox')
}
let s=M.start(M.defaults());assert.equal(C.lore(require('./Charterlands.marinara.json')).length,4);
let b=M.gen(9,'Plains','test');b.t[1]=4;assert.equal(M.route({b},0,1),null);
M.treaty(s,0,1,'ally');assert(M.vision(s,0).has(s.f[1].home));
assert.throws(()=>C.load({format:'meridian-save',version:1,state:{...s,owner:[]}}));
let wide=M.start({...M.defaults(),size:200,count:12,teams:1});assert.equal(wide.b.t.length,40000);C.verify(M.resolve(wide));
for(const file of process.argv.slice(2)){
 let board=M.importBoard(JSON.parse(fs.readFileSync(file)));
 let a=M.start(M.defaults('Orchard Line'),board); C.verify(M.resolve(a)); console.log(board.xy.length,board.unit)
}
console.log('Passed 12 campaigns, '+turns+' reproducible turns, maximum board smoke test, diplomacy, water, save validation, lore.');

const S=M.Service;
let squad=M.start({...M.defaults('Open table'),count:2,teams:4});
const legacy=M.copy(squad);
delete legacy.commands;delete legacy.serviceVersion;delete legacy.retired;
legacy.units=legacy.units.map(({id,f,at,hp,spirit,stock,guard})=>({id,f,at,hp,spirit,stock,guard}));
assert.throws(()=>C.load({format:'meridian-save',version:2,state:legacy}));
C.load({format:'meridian-save',version:1,state:legacy});
assert.equal(legacy.units[0].raised,null);
assert.equal(legacy.units[0].at,squad.units[0].at);
assert.equal(legacy.units[0].name,'Brigade 1');
S.rename(squad,1,'Coast');
S.edit(squad,1,'Saffron',1);
assert.throws(()=>S.rename(squad,2,' COAST '));
assert.throws(()=>S.edit(squad,5,'Foreign',0));
S.order(squad,1,'guard');
assert.deepEqual(Object.keys(squad.orders),['1','4']);
S.order(squad,1,'clear');assert.deepEqual(squad.orders,{});
S.order(squad,1,'recover');squad.units[0].readiness=22;
M.resolve(squad);assert.equal(squad.units[0].readiness,57);
assert.match(C.report(squad,0),/Saffron \/ Coast/);
assert.deepEqual(C.load({format:'meridian-save',version:2,state:M.copy(squad)}),squad);
const broken=M.copy(squad);broken.units[0].command=5;
assert.throws(()=>C.verify(broken));
let u=M.recruit(squad,squad.f[0]);assert.equal(u.raised,2);
for(let i=0;i<6;i++)S.finish(squad,u,'march',1,true);
assert.equal(S.rank(u),'Veteran');assert.equal(u.readiness,0);
assert.equal(u.hexesMoved,6);assert.equal(u.contests,6);
const end=M.start({...M.defaults('Open table'),count:2,teams:1});
end.units[0].hp=1;end.units[0].at=end.units[1].at;
end.units[1].readiness=10;
M.resolve(end);C.verify(end);
assert.equal(end.retired[0].id,1);assert.equal(end.retired[0].lost,1);
assert.equal(end.units[0].readiness,27);
assert.throws(()=>C.verify({...end,retired:[...end.retired,...end.retired]}));
console.log('Passed service history, old saves, group orders, readiness, rank, retirement and corruption checks.');
