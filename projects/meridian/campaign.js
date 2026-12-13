// Import/export, campaign timeline and lore. No network access.
const Campaign=(()=>{
const {check,copy}=M;
function verify(s){
 check(s&&s.cfg&&Object.keys(M.scales).includes(s.cfg.scope)&&Array.isArray(s.f)&&s.f.length>=2&&s.f.length<=12&&Number.isInteger(s.cfg.player)&&s.f[s.cfg.player],'Unknown campaign.');
 check(Number.isInteger(s.cfg.rounds)&&s.cfg.rounds>0&&s.cfg.rounds<=500&&Number.isSafeInteger(s.serial)&&s.serial>=0&&typeof s.cfg.story==='string'&&['Clear','Rain','Mist'].includes(s.weather),'Invalid campaign settings.');
 check(s.journal.every(j=>Array.isArray(j.events))&&Object.values(s.memory).every(m=>Number.isInteger(m.turn)),'Bad history.');
 check(Array.isArray(s.timeline||[])&&(s.timeline||[]).every(e=>Number.isInteger(e.a)&&Number.isInteger(e.b)&&s.f[e.a]&&s.f[e.b]&&typeof e.text==='string'&&Number.isInteger(e.turn)&&typeof e.type==='string'&&(!['ally','neutral','enemy'].includes(e.type)||e.a!==e.b)),'Bad event schedule.');
 M.validateBoard(s.b);
 const valid=i=>Number.isInteger(i)&&i>=0&&i<s.b.xy.length,pass=i=>valid(i)&&s.b.t[i]!==4;
 check(s.f.every((f,j)=>f.id===j&&typeof f.name==='string'&&f.name.trim()&&/^#[a-f0-9]{6}$/i.test(f.color)&&pass(f.home)&&s.sites.includes(f.home)&&[f.funds,f.score,f.streak].every(Number.isFinite)),'Damaged faction data.');
 check(s.sites.length<=200&&new Set(s.sites).size===s.sites.length&&s.sites.every(pass)&&new Set(s.f.map(f=>f.home)).size===s.f.length,'Bad objectives.');
 for(let f of s.f)for(let g of s.f)check(['ally','neutral','enemy'].includes(s.cfg.rel[f.id][g.id])&&s.cfg.rel[f.id][g.id]===s.cfg.rel[g.id][f.id]&&(f!==g||s.cfg.rel[f.id][g.id]==='ally'),'Bad diplomatic matrix.');
 check(s.owner.length===s.b.xy.length&&s.owner.every(i=>Number.isInteger(i)&&(i===-1||s.f[i])),'Bad control layer.');
 check(Array.isArray(s.units)&&s.units.length<=360&&new Set(s.units.map(u=>u.id)).size===s.units.length&&s.units.every(u=>Number.isInteger(u.id)&&u.id>0&&u.id<=s.serial&&pass(u.at)&&Number.isInteger(u.f)&&s.f[u.f]&&[u.hp,u.stock,u.spirit].every(Number.isFinite)),'Invalid formation.');
 check(Number.isInteger(s.turn)&&s.turn>0&&Array.isArray(s.log)&&Array.isArray(s.lore)&&Array.isArray(s.journal)&&s.orders&&s.memory,'Missing state.');
 check(Object.keys(s.orders).every(id=>s.units.some(u=>String(u.id)===id&&u.f===s.cfg.player)&&pass(s.orders[id].to)&&['march','recover','guard'].includes(s.orders[id].type)),'Invalid orders.');
 check(Object.keys(s.memory).every(i=>valid(+i)&&Number.isInteger(s.memory[i].f)&&s.f[s.memory[i].f]),'Invalid contacts.');
 check(s.lore.every(e=>typeof e.name==='string'&&typeof e.content==='string'&&Array.isArray(e.keys)&&e.keys.every(k=>typeof k==='string')),'Invalid lore.');
 M.Service.verify(s);return s;
}
function load(o){
 check(['meridian-save','meridian-scenario'].includes(o.format)&&[1,2].includes(o.version)&& (o.version===1||o.state?.serviceVersion===1),'Choose a Meridian save or scenario file.');
 return verify(o.state)
}
function lore(o){
 const d=o.data||o;
 check(Array.isArray(d.entries),'Choose a native Marinara lorebook export.');
 const off=new Set((d.folders||[]).filter(f=>f.enabled===false).map(f=>f.id));
 for(let i=0;i<(d.folders||[]).length;i++){
  let before=off.size;for(let f of d.folders)if(off.has(f.parentFolderId))off.add(f.id);if(before===off.size)break
 }
 const result=d.entries.filter(e=>e.enabled!==false&&!off.has(e.folderId)&&typeof e.content==='string'&&e.content.trim()).map(e=>({
  name:String(e.name||'Note'),content:e.content,keys:Array.isArray(e.keys)?e.keys.filter(k=>typeof k==='string'&&k.trim()):[],constant:!!e.constant,book:String(d.lorebook&&d.lorebook.name||'Imported')
 }));
 check(result.length>0,'No enabled entries.');return result;
}
function match(s,i){
 const ctx=[s.cfg.title,s.f[s.cfg.player].name,s.b.names[i],s.b.notes[i],s.b.codes[i],M.terrain[s.b.t[i]],s.weather,...s.log].join(' ').toLowerCase();
 return s.lore.filter(e=>e.constant||e.keys.some(k=>ctx.includes(k.toLowerCase())))
}
function report(s,i){
 const me=s.cfg.player,v=M.vision(s,me);
 const data=['Meridian · '+s.cfg.title,s.cfg.scope+' / Turn '+s.turn+' / '+s.weather,s.cfg.story,'Focus · '+M.label(s,i)+' ('+s.b.codes[i]+')',s.b.notes[i]||'','', 'Public standings'];
 for(let f of s.f)data.push(f.name+' · '+(me===f.id?'player':M.relation(s,me,f.id))+' · '+f.score+' points · '+s.sites.filter(a=>s.owner[a]===f.id).length+' objectives');
 data.push('','Known formations');
 for(let u of s.units)if(v.has(u.at))data.push(s.f[u.f].name+' #'+u.id+' · '+M.label(s,u.at)+(M.relation(s,me,u.f)==='ally'?' · '+u.name+' / '+s.commands[u.f][u.command]+' · '+M.Service.rank(u)+' · readiness '+u.readiness+'% · strength '+u.hp+'/10':''));
 data.push('','Latest report',...s.log,'','Selected setting notes',...match(s,i).slice(0,6).map(e=>e.name+' — '+e.content.slice(0,700)));
 return data.join('\n')
}
function archive(){
 let db=null;
 async function connect(){
  if(!db)db=await new Promise((ok,bad)=>{
   const r=indexedDB.open('meridian.campaigns.v1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('slots');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onblocked=()=>bad(Error('Storage blocked'))
  });
  return db
 }
 async function run(method,...args){
  let base=await connect();return new Promise((ok,bad)=>{
   const tx=base.transaction('slots',method==='get'?'readonly':'readwrite'),r=tx.objectStore('slots')[method](...args);
   tx.oncomplete=()=>ok(r.result);tx.onabort=tx.onerror=()=>bad(tx.error||Error('Storage error'))
  })
 }
 return {get:k=>run('get',k),put:(k,v)=>run('put',v,k),close:()=>{if(db)db.close()}}
}
return {load,lore,verify,match,report,archive}
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Campaign;
