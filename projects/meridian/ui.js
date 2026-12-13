function install(host,style,starter){
'use strict';
const node=document.createElement('div');
node.id='meridian-campaign-host';
const root=node.attachShadow({mode:'open'});
document.body.appendChild(node);
const $=id=>root.getElementById(id),esc=t=>String(t==null?'':t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const B=(cmd,t,cls='',off=false)=>'<button data-do="'+esc(cmd)+'" class="'+cls+'" '+(off?'disabled':'')+'>'+t+'</button>';
const options=(a,v)=>a.map((t,i)=>'<option value="'+esc(t)+'" '+(t===v?'selected':'')+'>'+esc(t)+'</option>').join('');
const select=(id,l,a,v)=>'<label>'+l+'<select id="'+id+'">'+options(a,v)+'</select></label>';
const input=(id,l,v,p='')=>'<label>'+l+'<input id="'+id+'" value="'+esc(v)+'" '+p+'></label>';
const tick=(id,label,v)=>'<label class="check"><input type="checkbox" id="'+id+'" '+(v?'checked':'')+'>'+label+'</label>';
const card=t=>'<div class="panel">'+t+'</div>',row=t=>'<div class="row wrap">'+t+'</div>',two=t=>'<div class="two">'+t+'</div>';
const cap=t=>'<div class="cap">'+esc(t)+'</div>',txt=t=>'<p>'+esc(t)+'</p>',dim=t=>'<small>'+esc(t)+'</small>';
const tabs=['Map','Forces','Factions','Lore','History','Files'],icons=['⬡','▤','⚑','▥','◷','☰'];
root.innerHTML='<style>'+style+'</style>'+B('show','⬡ Meridian').replace('<button','<button id="launch"')+
 '<section id="shell" hidden><header><svg class="logo" viewBox="0 0 40 40"><path fill="none" stroke="#7ce2c7" stroke-width="2" d="M20 2 36 11V29L20 38 4 29V11Z"/><path fill="#ffcd7a" d="M20 6 27 29 20 24 13 29Z"/></svg><div class="title"><h1>Meridian</h1><div id="subtitle" class="dim"></div></div><div class="stat wide" id="fund"></div><div class="stat" id="clock"></div>'+B('commit','End turn','major').replace('<button','<button id="end"')+B('hide','×')+'</header>'+
 '<div id="main"><div id="field"><canvas id="map" aria-label="Campaign hex board"></canvas><div id="tools">'+B('layer','Land').replace('<button','<button id="layer"')+B('center','Locate')+B('search','Find')+B('expand','⛶')+'</div><div id="north">↑ N</div><div id="scale"></div><div id="zoom">'+B('minus','−')+B('fit','Fit')+B('plus','+')+'</div></div><aside id="side"></aside></div><nav>'+tabs.map((t,i)=>B('tab:'+i,'<span>'+icons[i]+'</span>'+t)).join('')+'</nav><div id="shade" hidden><section id="modal"><div class="between"><h2 id="heading"></h2>'+B('close','×')+'</div><div id="body"></div></section></div><div id="toast" hidden></div><input id="file" type="file" accept=".json,application/json" hidden></section>';
const later=(fn,ms)=>host?host.setTimeout(fn,ms):window.setTimeout(fn,ms);
const cancelTimer=id=>host?host.clearTimeout(id):window.clearTimeout(id);
const archive=Campaign.archive();
let s=null,focus=0,uid=0,tab=0,layer=0,paint='',fileMode='',config=null,custom=null,history=[],timer=0,saveState='Ready',saved=true,disposed=false,init=false,revision=0;
const board=theater($('map'),pick,$('scale'),later);
const me=()=>s.f[s.cfg.player],unit=()=>s.units.find(u=>u.id===uid&&u.f===s.cfg.player);
function toast(t){$('toast').textContent=t;$('toast').hidden=false;cancelTimer(timer);timer=later(()=>$('toast').hidden=true,3800)}
function dialog(title,html){
 $('heading').textContent=title;$('body').innerHTML='<div class="stack">'+html+'</div>';$('shade').hidden=false;$('modal').scrollTop=0;
}
function close(){$('shade').hidden=true}
function download(filename,obj){
 const url=URL.createObjectURL(new Blob([typeof obj==='string'?obj:JSON.stringify(obj)],{type:typeof obj==='string'?'text/plain':'application/json'}));
 let a=document.createElement('a');a.href=url;a.download=filename;root.appendChild(a);a.click();a.remove();later(()=>URL.revokeObjectURL(url),20000);
}
function selectFile(mode){fileMode=mode;$('file').value='';$('file').click()}
function pip(f){return '<span class="pip" style="background:'+f.color+'"></span>'+esc(f.name)}
function faction(i){return i>=0?pip(s.f[i]):'Unclaimed'}
function point(i){return esc(M.label(s,i))}
function snapshot(){
 const {b,journal,lore,...state}=s;
 history.push({state:M.copy(state),at:journal.length});if(history.length>24)history.shift()
}
async function save(slot='auto'){
 const n=++revision;
 saveState='Saving…';saved=false;
 try{
  await archive.put(slot,M.copy(s));
  if(n===revision){saveState=slot==='auto'?'Autosaved':'Saved slot '+slot;saved=true}
  if(slot!=='auto')toast('Saved to slot '+slot)
 }catch(e){saveState='Storage unavailable · export a save';toast(saveState)}
 if(tab===5&&n===revision)render()
}
function use(state,persist=true){
 s=Campaign.verify(state);history=[];uid=0;tab=0;paint='';focus=me().home;
 close();render();board.resize();board.fit();
 if(s.b.xy.length>1700)board.locate(focus);$('side').scrollTop=0;
 if(persist)save()
}
function pick(i){
 if(paint){
  const occupied=s.units.some(u=>u.at===i);
  if(paint==='site'){
   if(s.b.t[i]===4||s.f.some(f=>f.home===i))return toast('Choose a land cell outside a home.');
   if(s.sites.includes(i)){s.sites=s.sites.filter(a=>a!==i);s.owner[i]=-1}
   else if(s.sites.length<200)s.sites.push(i);else return toast('200 objectives already placed.')
  }else if(paint.startsWith('home')){
   let f=s.f[+paint.split('-')[1]];
   if(s.b.t[i]===4||occupied||s.sites.includes(i))return toast('Choose vacant land.');
   s.owner[f.home]=-1;s.sites[s.sites.indexOf(f.home)]=i;f.home=i;
   s.units.filter(u=>u.f===f.id).forEach(u=>u.at=i);s.owner[i]=f.id;paint='';
  }else if(paint.startsWith('post')){
   if(s.b.t[i]===4||s.units.some(u=>u.at===i&&u.f!==+paint.split('-')[1]))return toast('Choose clear land.');
   let a=s.units.find(u=>u.id===+paint.split('-')[2]);a.at=i;delete s.orders[a.id];paint='';
  }else{
   if(+paint===4&&(s.sites.includes(i)||occupied))return toast('Move formations and objectives first.');
   s.b.t[i]=+paint;if(+paint===4)s.owner[i]=-1;
  }
  s.memory={};s.orders={};M.observe(s);save()
 }
 focus=i;tab=0;render()
}
function choose(id){
 let u=s.units.find(a=>a.id===id);
 if(!u)return;
 uid=id;focus=u.at;tab=0;paint='';$('shell').classList.remove('expand');board.locate(focus);render()
}
const describe=u=>u.name+' #'+u.id+' · '+u.hp+'/10 strength · '+u.stock+'/5 supply · '+u.spirit+'/8 morale';
function roster(list){
 return list.map(u=>{
  const order=s.orders[u.id];
  const a=order?(order.type==='march'?'→ '+point(order.to):esc(order.type)):'Hold';
  return B('unit:'+u.id,'<div>'+pip(s.f[u.f])+' · '+esc(u.name)+' #'+u.id+' · '+point(u.at)+'<small>'+esc(M.Service.rank(u)+' · '+u.readiness+'% ready · '+u.hp+'/10 strength · '+u.stock+'/5 supply')+'</small></div><span class="tag">'+a+'</span>','unit '+(u.id===uid?'active':''))
 }).join('')
}
function mapPanel(){
 const i=focus,b=s.b,f=me(),u=unit(),v=M.vision(s,f.id),known=v.has(i)||s.sites.includes(i),last=s.memory[i];
 let out='';
 if(paint)out+=card(cap('Edit mode · '+(M.terrain[paint]||paint))+txt('Tap cells to apply. Editing clears pending orders.')+B('stop','Done editing','major'));
 if(u&&!s.done){
  let path=M.route(s,u.at,i),ord=s.orders[u.id],msg=ord?ord.type+(ord.type==='march'?' → '+M.label(s,ord.to):''):'Holding';
  out+=card('<div class="between">'+cap('Selected · '+msg)+B('clear','×')+'</div>'+dim(describe(u))+
   (u.at!==i?txt(path?path.length+' hexes · '+path.reduce((a,j)=>a+M.cost[b.t[j]],0)+' movement cost · '+M.steps(s)+' per turn':'No land route'):txt('Tap another hex to plot a march.'))+
   row(B('march','March','major',!path||u.at===i)+B('guard','Guard')+B('recover','Recover')+B('cancel','Clear order','',!ord)+B('record:'+u.id,'Service record')));
 }
 out+=cap('Hex '+b.codes[i]+' · '+M.terrain[b.t[i]]+(s.sites.includes(i)?' · Objective':''));
 out+='<div class="between"><h2>'+point(i)+'</h2>'+B('info','Guide')+'</div>';
 out+=row((known?faction(s.owner[i]):'Unobserved')+dim(v.has(i)?'In view':last?'Last seen '+s.f[last.f].name+' · T'+last.turn:'Outside vision'));
 let here=s.units.filter(a=>a.at===i&&v.has(i));
 out+=roster(here.filter(a=>a.f===f.id));
 for(let a of here.filter(a=>a.f!==f.id))out+=card(pip(s.f[a.f])+' #'+a.id+' · '+M.relation(s,f.id,a.f)+ (M.relation(s,f.id,a.f)==='ally'?'<br>'+dim(describe(a)):''));
 if(!u&&!here.some(a=>a.f===f.id))out+=B('tab:1','Select a formation');
 if(b.notes[i])out+=txt(b.notes[i]);
 const matches=Campaign.match(s,i);
 if(matches.length)out+=B('tab:3',matches.length+' matching lore entries');
 if(s.turn===1&&!s.done)out+=row(B('edit','Edit board')+B('setup','New campaign'));
 return out
}
function standings(){
 return s.f.slice().sort((a,b)=>b.score-a.score).map(f=>{
  let rel=M.relation(s,me().id,f.id);
  return card('<div class="between"><b>'+pip(f)+'</b><span class="chip">'+f.score+' VP</span></div>'+txt((f===me()?'You':rel+' · '+f.style)+' · '+s.sites.filter(i=>s.owner[i]===f.id).length+' sites · '+f.streak+' consecutive majorities')+
  dim('Home · '+M.label(s,f.home))+(rel==='ally'?txt(s.units.filter(u=>u.f===f.id).length+' formations · '+f.funds+' credits'):'')+
  row(B('go:'+f.home,'Locate')+(f!==me()?B('talk:'+f.id,'Diplomacy','',!!s.done):'')))
 }).join('')
}
function render(){
 if(!s||disposed)return;
 let f=me();$('subtitle').textContent=s.cfg.title+' · '+s.cfg.scope;
 $('fund').innerHTML=pip(f)+'<b>'+f.score+' VP · '+f.funds+' cr</b>';
 $('clock').innerHTML=dim(s.done?'Final':s.weather)+'<b>T'+(s.done?s.journal.length:s.turn)+(s.cfg.goal==='Sandbox'?'':' / '+s.cfg.rounds)+'</b>';
 $('end').textContent=s.done?'Results':'End turn';
 root.querySelectorAll('nav button').forEach((b,i)=>b.classList.toggle('active',tab===i));
 let out=s.done?card(cap('Campaign complete')+txt(s.done)+B('setup','New campaign')):'';
 if(tab===0)out+=mapPanel();
 if(tab===1){
  let troops=s.units.filter(u=>u.f===f.id);
  out+=cap(M.scales[s.cfg.scope].label+' · '+troops.length+' / 30')+
   '<h2>'+pip(f)+'</h2>'+row(B('recruit','Raise formation · 8 cr','major',!!s.done||f.funds<8||s.owner[f.home]!==f.id||troops.length>=30)+dim(f.funds+' credits'))+
   B('commands','Command roster & records','major')+dim('Select a formation, then tap its destination.')+roster(troops);
  let vis=M.vision(s,f.id);
  out+=cap('Other factions in view')+s.units.filter(u=>u.f!==f.id&&vis.has(u.at)).map(u=>B('go:'+u.at,pip(s.f[u.f])+' #'+u.id+' · '+point(u.at),'unit')).join('');
 }
 if(tab===2)out+=cap('Public standings')+txt(s.cfg.story)+B('matrix','Relations table')+standings();
 if(tab===3){
  let active=Campaign.match(s,focus);
  out+=cap('Field library · '+s.lore.length+' entries')+row(B('book','Import lorebook')+B('note','Write note'))+B('brief','Brief for Marinara chat','major')+
   dim('Matches names, cell codes, terrain, weather and recent reports. Tap entries to read.')+cap('In context · '+active.length);
  const show=e=>'<details class="panel"><summary>'+esc(e.name)+'</summary><div class="report">'+esc(e.content)+'</div>'+txt(e.book+' · '+e.keys.join(', '))+B('delnote:'+s.lore.indexOf(e),'Remove from campaign','warn')+'</details>';
  out+=active.map(show).join('')+cap('Other entries')+s.lore.filter(e=>!active.includes(e)).map(show).join('')
 }
 if(tab===4)out+=cap('Turn archive')+row(B('undo','Rewind one turn','',!history.length)+B('log','Export log'))+dim('Rewind restores orders and diplomacy at the start of resolution. Notes persist.')+s.journal.slice().reverse().map(j=>card(cap('Turn '+j.turn)+j.events.map(txt).join(''))).join('')+(!s.journal.length?txt(s.cfg.story):'');
 if(tab===5)out+=cap('Campaign room')+row(B('setup','New campaign','major')+B('info','Rules'))+txt(s.cfg.title+' · '+s.b.xy.length+' hexes · '+s.cfg.goal)+dim(saveState)+
  two(B('export','Export save')+B('import','Load file'))+
  [1,2,3].map(n=>row(B('save:'+n,'Save '+n,'grow')+B('load:'+n,'Load '+n,'grow'))).join('')+
  cap('Scenario workshop')+row(B('timeline','Schedule events','',s.turn!==1||!!s.done)+B('board','Export board')+B('scenario','Export scenario','',s.turn!==1||!!s.done)+B('edit','Edit board','',s.turn!==1||!!s.done))+
  dim('For a new map, use New campaign → Load map. Import a saved scenario with Load file.')+
  cap('Display')+row(B('grid','Grid')+B('labels','Labels')+B('fog',s.cfg.fog?'Fog on':'Fog off'))+B('finish','End campaign now','warn',!!s.done);
 $('side').innerHTML='<div class="stack">'+out+'</div>';
 board.set(s,focus,uid);
}
function setup(reset=true){
 if(reset){config=M.defaults();custom=null}
 let c=config;
 dialog('New campaign',select('preset','Scenario',Object.keys(M.settings),c.preset||c.title)+input('title','Campaign name',c.title,'maxlength=80')+
  '<label>Situation<textarea id="story" maxlength="3000">'+esc(c.story)+'</textarea></label>'+
  two(select('scope','Scale',Object.keys(M.scales),c.scope)+select('goal','Victory',['Points','Majority','Endurance','Sandbox'],c.goal))+
  dim(M.scales[c.scope].label+' · '+M.scales[c.scope].time+' per turn · '+M.scales[c.scope].steps+' movement · '+M.scales[c.scope].unit+' per generated hex')+
  two(input('rounds','Turn limit',c.rounds,'type=number min=1 max=500')+input('seed','Seed',c.seed,'maxlength=50'))+
  two(input('count','Factions · 2–12',c.count,'type=number min=2 max=12')+input('teams','Formations per side · 1–12',c.teams,'type=number min=1 max=12'))+
  (custom?card(esc(custom.source)+' · '+custom.xy.length+' cells '+B('unmap','Remove map'))+input('unitSize','Distance per imported hex',custom.unit||'1 hex','maxlength=24'):
  two(select('land','Landscape',['Coast','Highlands','Woodlands','Plains'],c.land)+input('size','Side · 9–200',c.size,'type=number min=9 max=200'))+B('loadmap','Load map from file'))+
  row(tick('fogset','Fog of war',c.fog)+tick('events','Weather and events',c.events))+
  '<div class="actions">'+B('sides','Choose factions →','full major')+'</div>')
}
function readSetup(){
 const c=config;for(let k of ['title','story','scope','goal','seed','land','preset'])if($(k))c[k]=$(k).value.trim();
 for(let [k,min,max] of [['rounds',1,500],['count',2,12],['teams',1,12],['size',9,200]])if($(k)){
  c[k]=Number($(k).value);M.check(Number.isInteger(c[k])&&c[k]>=min&&c[k]<=max,k+' must be '+min+'–'+max)
 }
 if(custom)custom.unit=$('unitSize').value.trim()||'1 hex';
 c.fog=$('fogset').checked;c.events=$('events').checked;c.player=Math.min(c.player,c.count-1);
 M.check(c.title&&c.seed,'Give the campaign a title and seed.')
}
function sides(){
 const c=config;
 dialog('Factions',dim('Choose your side and set the relationship for every pair. Each other faction plays independently.')+
 c.factions.slice(0,c.count).map((f,i)=>card(row('<label class="check"><input type="radio" name="player" value="'+i+'" '+(i===c.player?'checked':'')+'>Play '+(i+1)+'</label><input aria-label="Color" type="color" id="color'+i+'" value="'+f.color+'"><input id="name'+i+'" maxlength="28" aria-label="Faction name" value="'+esc(f.name)+'">')+
 select('style'+i,'AI personality',['Balanced','Builder','Guardian','Bold'],f.style))).join('')+
 '<div class="actions">'+two(B('back','Back')+B('pairs','Relations →','major'))+'</div>')
}
function readSides(){
 let c=config;c.player=+root.querySelector('input[name=player]:checked').value;
 for(let i=0;i<c.count;i++)c.factions[i]={name:$('name'+i).value.trim(),color:$('color'+i).value,style:$('style'+i).value};
 const a=c.factions.slice(0,c.count).map(f=>f.name.toLowerCase());M.check(a.every(Boolean)&&new Set(a).size===a.length,'Use a distinct name for each faction.')
}
function matrix(editing){
 const c=editing?config:s.cfg,fs=editing?c.factions.slice(0,c.count):s.f;
 let out=dim('Allies share vision and supply. Neutrals coexist. Only enemies contest a hex. Scores are individual.');
 for(let i=0;i<fs.length-1;i++){
  let part='<b>'+pip(fs[i])+(i===c.player?' (you)':'')+'</b>';
  for(let j=i+1;j<fs.length;j++){
   let rel=c.rel[i][j];part+='<div class="row"><span class="flex">'+pip(fs[j])+'</span>'+(editing?'<select aria-label="Relation" id="r'+i+'-'+j+'">'+options(['ally','neutral','enemy'],rel)+'</select>':esc(rel))+'</div>'
  }
  out+=card(part)
 }
 if(editing)out+=txt('Start replaces the current autosave. Manual slots are kept.')+'<div class="actions">'+two(B('sidesback','Back')+B('start','Start campaign','major'))+'</div>';
 dialog('Diplomacy',out)
}

function schedulePanel(){
 const events=s.timeline||[];
 dialog('Scenario events',dim('Public events run after scoring on the chosen turn. Weather carries into the next turn. Scheduled events run even with random events off.')+
 events.map((e,i)=>card(txt('T'+e.turn+' · '+e.type+' · '+s.f[e.a].name+' · '+e.text)+B('drop:'+i,'Remove'))).join('')+
 input('when','After turn',1,'type=number min=1 max=9999')+input('headline','Bulletin','','maxlength=220')+
 select('effect','Effect',['Bulletin','Grant 8 credits','Reinforcement','ally','neutral','enemy','Clear','Mist','Rain'],'Bulletin')+
 select('sideA','Recipient or first party',s.f.map(f=>f.name),s.f[0].name)+select('sideB','Second party for relations',s.f.map(f=>f.name),s.f[1].name)+B('addevent','Schedule event','major'))
}

function recordSummary(u){
 return txt(M.Service.rank(u)+' · '+u.xp+' XP · '+u.readiness+'% · '+M.Service.ready(u))+
 dim((u.raised===null?'Joined before upgrade':'Raised T'+u.raised)+' · '+u.served+' turns · '+u.hexesMoved+' hexes moved · '+u.contests+' contests')
}
function commands(){
 const id=me().id;
 let out=cap(me().name+' / Command roster')+dim('Group orders replace individual orders. Tap a formation to edit its service record or change its parent command.');
 s.commands[id].forEach((name,i)=>{
  const group=s.units.filter(u=>u.f===id&&u.command===i);
  const mean=group.length?Math.round(group.reduce((a,u)=>a+u.readiness,0)/group.length):0;
  out+=card(row('<b>'+esc(name)+'</b>'+B('renamegroup:'+i,'Rename','',!!s.done))+
   txt(group.length+' formations'+(group.length?' · '+mean+'% average readiness':''))+
   group.map(u=>B('record:'+u.id,'<span>'+esc(u.name)+' #'+u.id+'<small>'+esc(M.Service.rank(u))+' · '+u.readiness+'% · '+esc(s.orders[u.id]?.type||'Hold')+'</small></span>›','unit')).join('')+
   (group.length&&!s.done?row(['guard','recover','clear'].map(o=>B('group:'+i+':'+o,o+' all')).join('')):''))
 });
 const retired=s.retired.filter(u=>u.f===id);
 out+=cap('Dissolved · '+retired.length)+retired.map(u=>card(txt(u.name+' #'+u.id+' · '+u.commandName+' · T'+u.lost)+recordSummary(u))).join('');
 dialog('Chain of command',out)
}
function record(id){
 const u=s.units.find(u=>u.id===id&&u.f===me().id);
 if(!u)return;
 const names=s.commands[u.f];
 dialog('Service record',cap(u.name+' #'+id)+txt(names[u.command]+' · '+M.label(s,u.at))+recordSummary(u)+
  txt(u.hp+'/10 strength · '+u.stock+'/5 supply · '+u.spirit+'/8 morale')+
  dim('Seasoned at 4 XP, Veteran at 12. Movement and contests build experience. Guard and Recover restore readiness.')+
  (s.done?'':input('call','Formation name',u.name,'maxlength=40')+select('groupName','Parent command',names,names[u.command])+B('editrecord:'+id,'Save record','major'))+
  row(B('commands','All commands')+B('locateunit:'+id,'Show on map')))
}

function results(){
 dialog(s.done||'Turn '+(s.turn-1),s.log.map(txt).join('')+(s.done?standings():'')+row(B('close','Continue','major')+B('brief','Chat brief')))
}
function search(){
 let q=$('query').value.toLowerCase(),a=[];
 for(let i=0;i<s.b.xy.length&&a.length<40;i++)if(q?(s.b.codes[i]+' '+M.label(s,i)).toLowerCase().includes(q):s.sites.includes(i))a.push(B('go:'+i,point(i)+' · '+esc(s.b.codes[i])));
 $('hits').innerHTML=a.join('')||dim('No match')
}
async function action(raw){
 const [cmd,k,r]=raw.split(':'),n=+k;
 if(cmd==='show'){
  $('launch').hidden=true;$('shell').hidden=false;
  if(!init){
   init=true;let a;
   try{a=await archive.get('auto');if(a)Campaign.verify(a)}catch(e){a=null;toast('Could not restore autosave.')}
   if(disposed)return;
   if(a)use(a,false);else{let x=M.start(M.defaults());x.lore=M.copy(starter);use(x)}
  }else board.resize();
  return
 }
 if(cmd==='hide'){close();$('shell').hidden=true;$('launch').hidden=false;return}
 if(cmd==='close')return close();
 if(!s)return;
 if(cmd==='tab'){tab=n;paint='';$('shell').classList.remove('expand');$('side').scrollTop=0;return render()}
 if(cmd==='center')return board.locate(unit()?.at??focus);
 if(cmd==='grid'||cmd==='labels'||cmd==='fit')return board[cmd]();
 if(cmd==='plus'||cmd==='minus')return board.zoom(cmd==='plus'?1.5:1/1.5);
 if(cmd==='expand')return $('shell').classList.toggle('expand');
 if(cmd==='layer'){layer=(layer+1)%3;board.layer($('layer').textContent=['Land','Control','Supply'][layer]);return}
 if(cmd==='search'){dialog('Find a place',input('query','Place or cell code','')+dim('Objectives first · up to 40 matches')+'<div class="stack" id="hits"></div>');search();return $('query').focus()}
 if(cmd==='go'){close();paint='';uid=0;board.locate(n);$('shell').classList.remove('expand');return pick(n)}
 if(cmd==='commands')return commands();
 if(cmd==='record')return record(n);
 if(cmd==='locateunit'){close();return choose(n)}
 if(cmd==='renamegroup')return dialog('Rename command',input('groupTitle','Name',s.commands[me().id][n],'maxlength=40')+B('savegroup:'+n,'Save','major'));
 if(cmd==='editrecord'||cmd==='savegroup'||cmd==='group'){
  if(cmd==='editrecord')M.Service.edit(s,n,$('call').value,$('groupName').selectedIndex);
  if(cmd==='savegroup')M.Service.rename(s,n,$('groupTitle').value);
  if(cmd==='group')M.Service.order(s,n,r);
  render();save();return commands()
 }
 if(cmd==='unit')return choose(n);
 if(cmd==='timeline')return schedulePanel();
 if(cmd==='drop'){s.timeline.splice(n,1);save();return schedulePanel()}
 if(cmd==='addevent'){
  const e={turn:+$('when').value,type:$('effect').value,text:$('headline').value.trim(),a:$('sideA').selectedIndex,b:$('sideB').selectedIndex};
  M.check(Number.isInteger(e.turn)&&e.turn>=1&&e.turn<=9999&&e.text,'Set a valid turn and bulletin.');
  M.check(!['ally','enemy','neutral'].includes(e.type)||e.a!==e.b,'Choose two different parties.');
  if(!s.timeline)s.timeline=[];s.timeline.push(e);s.timeline.sort((a,b)=>a.turn-b.turn);save();return schedulePanel()
 }
 if(cmd==='setup')return setup();
 if(cmd==='sides'){readSetup();return sides()}
 if(cmd==='back'){readSides();return setup(false)}
 if(cmd==='pairs'){readSides();return matrix(true)}
 if(cmd==='matrix')return matrix(false);
 if(cmd==='sidesback'||cmd==='start'){
  for(let i=0;i<config.count;i++)for(let j=i+1;j<config.count;j++)config.rel[i][j]=config.rel[j][i]=$('r'+i+'-'+j).value;
  if(cmd==='sidesback')return sides();
  let a=M.start(config,custom||undefined);a.lore=M.copy(starter);return use(a)
 }
 if(cmd==='loadmap'){readSetup();return selectFile('map')}
 if(cmd==='unmap'){readSetup();custom=null;return setup(false)}
 if(cmd==='commit'){
  if(s.done)return results();
  return dialog('Resolve turn '+s.turn+'?',txt(s.weather+' · '+Object.keys(s.orders).length+' orders. Unassigned formations guard.')+txt(s.cfg.goal+' · '+me().score+' points')+row(B('close','Review')+B('resolve','Resolve all sides','major')))
 }
 if(cmd==='resolve'){snapshot();M.resolve(s);uid=0;paint='';render();save();return results()}
 if(cmd==='undo'){
  const h=history.pop();if(!h)return;
  s={...h.state,b:s.b,lore:s.lore,journal:s.journal.slice(0,h.at)};uid=0;paint=''
 }else if(cmd==='finish')return dialog('Close the campaign?',txt('Rank all factions by points now.')+B('rank','Finish','warn'));
 else if(cmd==='rank'){snapshot();s.done='Points leader · '+s.f.filter(f=>f.score===Math.max(...s.f.map(g=>g.score))).map(f=>f.name).join(' + ');results()}
 else if(cmd==='clear'){uid=0;return render()}
 else if(cmd==='cancel')delete s.orders[uid];
 else if(['march','guard','recover'].includes(cmd)){M.plan(s,uid,cmd,focus);toast('Order recorded');uid=0}
 else if(cmd==='recruit'){let u=M.recruit(s,me());choose(u.id)}
 else if(cmd==='talk')return dialog('Change relationship',txt(me().name+' & '+s.f[n].name+' · '+M.relation(s,me().id,n))+dim('Referee override. Takes effect immediately for both factions.')+row(['ally','neutral','enemy'].map(a=>B('treaty:'+k+':'+a,a)).join('')));
 else if(cmd==='treaty'){M.treaty(s,me().id,n,r);close()}
 else if(cmd==='fog'){s.cfg.fog=!s.cfg.fog;s.memory={};M.observe(s)}
 else if(cmd==='edit'){
  return dialog('Scenario workshop',cap('Selected · '+s.b.codes[focus])+input('place','Place name',s.b.names[focus]||'')+'<label>Place notes<textarea id="notes">'+esc(s.b.notes[focus])+'</textarea></label>'+B('rename','Save place')+
  cap('Select a brush, then tap the map')+row(M.terrain.map((a,i)=>B('paint:'+i,a)).join('')+B('paint:site','Toggle objective','major'))+
  cap('Reposition sides')+dim('Moving a home gathers all its formations. Each numbered button moves one formation. This view reveals all sides.')+
  s.f.map(f=>card(pip(f)+row(B('paint:home-'+f.id,'Home')+s.units.filter(u=>u.f===f.id).map(u=>B('paint:post-'+f.id+'-'+u.id,'#'+u.id)).join('')))).join(''))
 }
 else if(cmd==='paint'){paint=k;uid=0;tab=0;close();$('side').scrollTop=0;return render()}
 else if(cmd==='stop'){paint='';return render()}
 else if(cmd==='rename'){s.b.names[focus]=$('place').value.trim();s.b.notes[focus]=$('notes').value.trim();close()}
 else if(cmd==='book'||cmd==='import')return selectFile(cmd);
 else if(cmd==='note')return dialog('Field note',input('entry','Title','')+input('keys','Keywords separated by commas',s.b.codes[focus])+'<label>Text<textarea id="prose"></textarea></label>'+tick('always','Always include',false)+B('add','Save note','major'));
 else if(cmd==='add'){
  M.check($('prose').value.trim(),'Enter note text.');
  s.lore.push({name:$('entry').value.trim()||'Note',keys:$('keys').value.split(',').map(x=>x.trim()).filter(Boolean),content:$('prose').value,constant:$('always').checked,book:'Field notes'});close()
 }
 else if(cmd==='delnote')s.lore.splice(n,1);
 else if(cmd==='brief')return dialog('Marinara brief','<textarea id="brief" style="height:44vh">'+esc(Campaign.report(s,focus))+'</textarea>'+row(B('copy','Copy','major')+B('text','Download text')));
 else if(cmd==='copy'){
  $('brief').select();try{await navigator.clipboard.writeText($('brief').value);toast('Copied')}catch(e){toast(document.execCommand('copy')?'Copied':'Select and copy manually.')}return
 }
 else if(cmd==='text')return download('Brief.txt',$('brief').value);
 else if(cmd==='save')return dialog('Write slot '+n+'?',txt('Replaces any campaign in this slot.')+B('write:'+n,'Save','major'));
 else if(cmd==='write'){close();return save(k)}
 else if(cmd==='load'||cmd==='restore'){
  let a=await archive.get(k);M.check(a,'Empty slot.');
  if(cmd==='load')return dialog('Replace autosave?',txt(a.cfg.title+' · T'+a.turn)+B('restore:'+n,'Load slot '+n,'major'));
  return use(a)
 }
 else if(cmd==='open')return use(pending);
 else if(cmd==='log')return download('Meridian-log.json',s.journal);
 else if(cmd==='board')return download('Meridian-board.json',{format:'meridian-board',version:1,board:s.b});
 else if(cmd==='export'||cmd==='scenario'){
  const type=cmd==='scenario'?'scenario':'save';
  return download('Meridian-'+type+'-T'+s.turn+'.json',{format:'meridian-'+type,version:2,state:cmd==='scenario'?{...s,orders:{}}:s})
 }
 else if(cmd==='info'){
  let a=M.scales[s.cfg.scope];
  return dialog('Field guide',B('setup','New campaign','major')+cap(s.cfg.goal+' · '+s.cfg.scope)+txt(s.cfg.story)+
   txt('Forces → choose a formation → tap a destination → March. Orders resolve together. March continues until arrival. Guard adds 2 protection. Recover restores strength, supply and morale.')+
   txt(a.time+' per turn · '+M.steps(s)+' movement. Woods and marsh cost 2, ridge 3, water blocks movement. Other cells cost 1. Enemies meeting in a hex stop and contest it.')+
   txt('Allied sites supply within '+a.range+' hexes. Empty supply reduces morale and strength. Each held site earns 1 VP and '+a.income+' credits per turn. Raise a formation for 8 at your home.')+
   txt('Points awards the highest total at the limit. Majority requires over half of all sites for 3 turns or falls back to points. Endurance requires your home and a formation at the limit. Last faction standing wins early. Sandbox runs until closed.')+
   txt('Allies share vision. Question marks show old sightings for up to four turns. Site ownership is public. Tap Land to cycle layers, Locate to zoom in, Fit to reset.')+
   txt('Files holds saves and the workshop. Lore prepares a brief to paste into chat.'))
 }
 else return;
 render();save()
}
let pending;
function fail(e){toast(e.message||String(e))}
root.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b)action(b.dataset.do).catch(fail)});
root.addEventListener('input',e=>{if(e.target.id==='query')search()});
root.addEventListener('change',async e=>{
 try{
  const t=e.target;
  if(t.id==='preset'){config=M.defaults(t.value);custom=null;return setup(false)}
  if(t.id==='scope'){readSetup();let a=M.scales[config.scope];config.size=a.size;config.teams=a.teams;return setup(false)}
  if(t.id!=='file'||!t.files.length)return;
  let o=JSON.parse(await t.files[0].text());
  if(fileMode==='map'){
   custom=M.importBoard(o);if(!custom.unit)custom.unit=/^q/i.test(custom.codes[0])?'¼ mi':/^v/i.test(custom.codes[0])?'1 mi':'1 hex';setup(false)
  }else if(fileMode==='book'){
   const arr=Campaign.lore(o);s.lore.push(...arr);render();save();toast(arr.length+' entries added')
  }else{
   pending=Campaign.load(o);dialog('Replace autosave?',txt(pending.cfg.title+' · turn '+pending.turn)+B('open','Open campaign','major'))
  }
 }catch(err){fail(err)}
});
root.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')action($('shade').hidden?'hide':'close')});
if(host)host.onCleanup(()=>{disposed=true;cancelTimer(timer);board.destroy();archive.close();node.remove()});
else action('show').catch(fail)
}
