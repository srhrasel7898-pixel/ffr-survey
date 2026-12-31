const L='::Bangla (bn)',$=s=>document.querySelector(s);
let tree,choices={},formVersion,formId,db,rec,pages,page=0,errors={};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids.filter(k=>k!=null&&k!==false));return e};
const btn=(t,f,c)=>el('button',{textContent:t,onclick:f,className:c||'',type:'button'});
const uid=()=>crypto.randomUUID();
const idb=(mode,f)=>new Promise((ok,no)=>{const t=db.transaction('r',mode),r=f(t.objectStore('r'));t.oncomplete=()=>ok(r.result);t.onerror=()=>no(t.error)});
const save=()=>idb('readwrite',s=>s.put(rec));
const all=()=>idb('readonly',s=>s.getAll());
const cfg=()=>JSON.parse(localStorage.getItem('cfg')||'{}');

async function loadForm(){
 const wb=XLSX.read(await (await fetch('form.xlsx')).arrayBuffer());
 const rows=n=>XLSX.utils.sheet_to_json(wb.Sheets[n],{raw:false,defval:''});
 for(const c of rows('choices'))(choices[c.list_name]??=[]).push(c);
 const s=rows('settings')[0];formVersion=s.version;formId=s.form_id;
 tree={kids:[]};const stack=[tree];
 for(const r of rows('survey')){
  const[type,list]=String(r.type).trim().split(/\s+/);if(!type)continue;
  if(type.startsWith('end_')){stack.pop();continue}
  const n={...r,type,list};stack.at(-1).kids.push(n);
  if(type.startsWith('begin_')){n.kids=[];stack.push(n)}
 }
}
// ---- calculation: relevance + calculated fields, in form order ----
let rel=new Map(),repeatNames=new Set();
const key=(n,i)=>i==null?n.name:n.name+'#'+i;
function ctx(i,name){return{pos:(i??0)+1,cur:name?val(name,i):'',ref:x=>{
 if(repeatNames.has(x))return i!=null?val(x,i):(rec.data.roster||[]).map((_,j)=>val(x,j));
 return val(x)}}}
function val(name,i){const rows=rec.data.roster||[];const v=repeatNames.has(name)?rows[i]?.[name]:rec.data[name];return rec.off.has(repeatNames.has(name)?name+'#'+i:name)?'':v??''}
function walk(n,on,i){
 for(const k of n.kids){
  const r=on&&(!k.relevant||X.bool(X.ev(k.relevant,ctx(i))));rel.set(key(k,i),r);
  if(k.name){r?rec.off.delete(key(k,i)):rec.off.add(key(k,i))}
  if(k.type==='begin_repeat'){rec.data.roster??=[{}];rec.data.roster.forEach((_,j)=>walk(k,r,j))}
  else if(k.kids)walk(k,r,i);
  else if(r&&k.calculation){const v=X.str(X.ev(k.calculation,ctx(i)));(i==null?rec.data:rec.data.roster[i])[k.name]=v}
 }
}
function recalc(){rec.off??=new Set();for(let p=0;p<2;p++)walk(tree,true)}
function markRepeat(n,inR){for(const k of n.kids){if(inR)repeatNames.add(k.name);if(k.kids)markRepeat(k,inR||k.type==='begin_repeat')}}
// ---- pages ----
function buildPages(){pages=[];(function f(n){for(const k of n.kids){
 if(k.type==='begin_repeat'||(k.type==='begin_group'&&/field-list/.test(k.appearance)))pages.push(k);
 else if(k.kids)f(k);else if(!['calculate','start','end','deviceid','username'].includes(k.type))pages.push(k)}})(tree)}
const leaves=(n,i,out=[])=>{if(!rel.get(key(n,i)))return out;
 if(n.type==='begin_repeat')(rec.data.roster||[]).forEach((_,j)=>n.kids.forEach(k=>leaves(k,j,out)));
 else if(n.kids)n.kids.forEach(k=>leaves(k,i,out));
 else if(!['calculate','start','end','deviceid','username'].includes(n.type))out.push([n,i]);return out};
const onPage=p=>{const chain=ancestors(p);return chain.every(a=>rel.get(a.name))&&leaves(p).length>0};
function ancestors(t){let res=[];(function f(n,path){for(const k of n.kids){if(k===t)res=path;else if(k.kids)f(k,[...path,k])}})(tree,[]);return res}
const text=(s,i)=>String(s||'').replace(/\*\*|^#+\s*/gm,'').replace(/\$\{([^}]+)\}/g,(_,x)=>X.str(ctx(i).ref(x)));
function options(n,i){let o=choices[n.list]||[];if(n.choice_filter){const m=n.choice_filter.match(/^(\w+)\s*=\s*\$\{(\w+)\}$/);o=o.filter(c=>c[m[1]]===X.str(ctx(i).ref(m[2])))}return o}
function problem(n,i){
 if(n.type==='note')return'';const v=val(n.name,i);
 if(v==='')return n.required==='yes'?n['required_message'+L]||'এই ঘরটি পূরণ করুন':'';
 if(n.type==='integer'&&!/^-?\d+$/.test(v))return'পূর্ণ সংখ্যা লিখুন';
 if(n.type==='decimal'&&!Number.isFinite(Number(v)))return'সংখ্যা লিখুন';
 if(n.constraint&&!X.bool(X.ev(n.constraint,ctx(i,n.name))))return n['constraint_message'+L]||'উত্তরটি গ্রহণযোগ্য নয়';
 if(n.list&&!v.split(' ').every(x=>options(n,i).some(c=>c.name===x)))return'আবার বাছাই করুন';
 return''}
function field(n,i){
 const k=key(n,i),store=i==null?rec.data:rec.data.roster[i],cur=store[n.name]??'';
 const box=el('div',{className:'q'},el(n.type==='note'?'span':'b',{textContent:text(n['label'+L],i)}));
 if(n['hint'+L])box.append(el('span',{className:'hint',textContent:text(n['hint'+L],i)}));
 const set=async v=>{store[n.name]=v;delete errors[k];recalc();await save();render(true)};
 if(n.type.startsWith('select')){
  const multi=n.type==='select_multiple',o=options(n,i),picked=cur.split(' ').filter(Boolean);
  if(!multi&&(/minimal/.test(n.appearance)||o.length>8)){
   const s=el('select',{onchange:e=>set(e.target.value)},el('option',{value:'',textContent:'— বাছাই করুন —'}),...o.map(c=>el('option',{value:c.name,textContent:c['label'+L]})));
   s.value=cur;box.append(s)}
  else for(const c of o){
   const inp=el('input',{type:multi?'checkbox':'radio',name:k,checked:picked.includes(c.name)});
   inp.onclick=()=>set(multi?(inp.checked?[...picked,c.name]:picked.filter(x=>x!==c.name)).join(' '):(cur===c.name?'':c.name));
   box.append(el('label',{className:'o'},inp,c['label'+L]))}
 }else if(n.type!=='note'){
  const t=el(/multiline/.test(n.appearance)?'textarea':'input',{value:cur});
  if(n.type==='integer')t.inputMode='numeric';if(n.type==='decimal')t.inputMode='decimal';if(n.type==='date')t.type='date';
  t.oninput=()=>{store[n.name]=t.value.replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d)).trim();recalc();save()};
  t.onchange=()=>{delete errors[k];setTimeout(()=>render(true),150)};box.append(t)}
 if(errors[k])box.append(el('div',{className:'err',textContent:errors[k]}));
 return box}
function render(keep){
 const y=scrollY;recalc();const p=pages[page],m=$('#m');m.textContent='';
 $('#h').textContent=`প্রশ্ন পাতা ${page+1}/${pages.length}  ${rec.data.hh_serial&&rec.data.participant_serial?rec.data.participant_id:''}`;
 if(p.type==='begin_repeat'){
  m.append(el('h3',{textContent:text(p['label'+L])}));
  rec.data.roster.forEach((_,j)=>{m.append(el('h4',{textContent:'সদস্য '+(j+1)}));leaves({...p,type:'begin_group'},j).length;
   for(const k of p.kids)for(const[n,i]of leaves(k,j))m.append(field(n,i));
   if(rec.data.roster.length>1)m.append(btn('এই সদস্য মুছুন',()=>{if(confirm('মুছবেন?')){rec.data.roster.splice(j,1);errors={};save();render()}},'s'))});
  m.append(btn('+ আরেকজন সদস্য',()=>{rec.data.roster.push({});save();render(true)},'s'));
 }else{
  if(p.kids&&p['label'+L])m.append(el('h3',{textContent:text(p['label'+L])}));
  for(const[n,i]of leaves(p))m.append(field(n,i))}
 m.append(el('div',{className:'nav'},btn('← আগে',()=>move(-1),'s'),btn('পরের →',()=>move(1))),btn('খসড়া রেখে মূল পাতায়',home,'s'));
 scrollTo(0,keep?y:0)}
function check(p){let ok=true;for(const[n,i]of leaves(p)){const e=problem(n,i);if(e){errors[key(n,i)]=e;ok=false}}return ok}
async function move(d){
 recalc();if(d>0&&!check(pages[page]))return render(true);
 let j=page+d;while(j>=0&&j<pages.length&&!onPage(pages[j]))j+=d;
 if(j<0)return home();if(j>=pages.length)return finish();page=j;rec.page=j;await save();render()}
async function finish(){
 recalc();for(let j=0;j<pages.length;j++)if(onPage(pages[j])&&!check(pages[j])){page=j;return render()}
 const dup=(await all()).find(r=>r.uuid!==rec.uuid&&r.status!=='draft'&&r.data.record_key&&r.data.record_key===rec.data.record_key);
 if(dup&&!confirm(`একই আইডি (${rec.data.record_key}) আগে সেভ হয়েছে। তবুও সেভ করবেন?`))return render();
 rec.data.end=new Date().toISOString();recalc();rec.status='ready';await save();alert('ফর্ম সেভ হয়েছে।');home()}
// ---- export / send ----
const columns=(n,inR,out=[])=>{for(const k of n.kids){const r=k.type==='begin_repeat';if(k.kids){if(r===false||inR)columns(k,inR,out)}else if(k.type!=='note')out.push(k.name)}return out};
const findRepeat=n=>n.kids.map(k=>k.type==='begin_repeat'?k:k.kids&&findRepeat(k)).find(Boolean);
function payload(r){
 rec=r;recalc();const clean=(names,i)=>Object.fromEntries(names.map(c=>[c,val(c,i)]));
 const meta={uuid:r.uuid,form_id:formId,form_version:r.version};
 const main={...meta,...clean(columns(tree,false))};
 const rep=findRepeat(tree),inRep=rel.get(rep.name),names=columns(rep,true);
 const roster=inRep?(r.data.roster||[]).map((_,i)=>({...meta,...clean(names,i)})):[];
 return{main,roster}}
async function send(){
 const c=cfg();if(!c.url||!c.code)return settings();if(!navigator.onLine)return alert('ইন্টারনেট নেই। পরে পাঠান।');
 let n=0;try{for(const r of(await all()).filter(r=>r.status==='ready')){
  const res=await fetch(c.url,{method:'POST',body:JSON.stringify({code:c.code,...payload(r)})});
  const j=await res.json();if(!j.ok)throw Error(j.error);
  r.status='sent';rec=r;await save();n++}
 alert(n+'টি ফর্ম পাঠানো হয়েছে।')}catch(e){alert(`${n}টি গেছে, বাকিগুলো ফোনেই আছে। সমস্যা: ${e.message}`)}
 home()}
function settings(){const c=cfg(),u=el('input',{value:c.url||''}),k=el('input',{value:c.code||''}),w=el('input',{value:c.user||''});
 $('#m').textContent='';$('#m').append(el('div',{className:'card'},'সার্ভারের ঠিকানা (URL)',u,el('p',{textContent:'টিম কোড'}),k,el('p',{textContent:'আপনার নাম'}),w,
  btn('সেভ',()=>{localStorage.setItem('cfg',JSON.stringify({url:u.value.trim(),code:k.value.trim(),user:w.value.trim()}));home()})))}
function open(r){rec=r;rec.off=new Set();errors={};page=r.page||0;recalc();if(!onPage(pages[page]))page=0;render()}
function fresh(){let d=localStorage.getItem('device');if(!d)localStorage.setItem('device',d=uid());
 const data={start:new Date().toISOString(),deviceid:d,username:cfg().user||''};
 open({uuid:uid(),status:'draft',version:formVersion,data,off:new Set()})}
async function home(){
 const list=await all(),count=s=>list.filter(r=>r.status===s).length,m=$('#m');m.textContent='';$('#h').textContent='FFR Survey (ফর্ম v'+formVersion+')';
 m.append(btn('+ নতুন সাক্ষাৎকার',fresh),btn(`পাঠান (${count('ready')})`,send),btn('সেটিংস',settings,'s'),
  el('p',{textContent:`খসড়া ${count('draft')} · পাঠানো বাকি ${count('ready')} · পাঠানো ${count('sent')}`}));
 for(const r of list.sort((a,b)=>b.data.start.localeCompare(a.data.start)))m.append(el('div',{className:'card'},
  `${r.data.participant_id||'আইডি হয়নি'} · ${{draft:'খসড়া',ready:'পাঠানো বাকি',sent:'পাঠানো হয়েছে'}[r.status]} `,
  r.status!=='sent'&&btn('খুলুন',()=>open(r),'s')))}
(async()=>{
 if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');navigator.storage?.persist?.();
 db=await new Promise((ok,no)=>{const q=indexedDB.open('ffr',1);q.onupgradeneeded=()=>q.result.createObjectStore('r',{keyPath:'uuid'});q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
 await loadForm();markRepeat(tree,false);buildPages();home()})().catch(e=>$('#m').textContent='সমস্যা: '+e.message);
