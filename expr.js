// XLSForm expression evaluator (no eval)
(function(){
const RE=/\s*(\$\{[^}]+\}|'[^']*'|"[^"]*"|\d+(?:\.\d+)?|!=|<=|>=|\.\.|[A-Za-z_][\w-]*|[()=<>+\-*,.])/y;
function lex(s){const t=[];RE.lastIndex=0;let m,end=0;while((m=RE.exec(s))){t.push(m[1]);end=RE.lastIndex}
 if(s.slice(end).trim())throw Error('বোঝা যায়নি: '+s);return t}
const cache=new Map();
function parse(s){if(cache.has(s))return cache.get(s);const t=lex(s);let i=0;
 const bin=(next,ops)=>()=>{let a=next();while(ops.includes(t[i])){const o=t[i++],b=next();a=['op',o,a,b]}return a};
 const prim=()=>{const k=t[i++];
  if(k==='('){const e=or();i++;return e}
  if(k==='-')return['op','-',['lit',0],prim()];
  if(k.startsWith('${'))return['ref',k.slice(2,-1)];
  if(k[0]==="'"||k[0]==='"')return['lit',k.slice(1,-1)];
  if(/^\d/.test(k))return['lit',Number(k)];
  if(k==='.')return['cur'];if(k==='..')return['lit',''];
  if(t[i]==='('){i++;const a=[];while(t[i]!==')'){a.push(or());if(t[i]===',')i++}i++;return['fn',k,a]}
  throw Error('বোঝা যায়নি: '+s)};
 const mul=bin(prim,['*','div','mod']),add=bin(mul,['+','-']),rel=bin(add,['<','>','<=','>=']),eq=bin(rel,['=','!=']),and=bin(eq,['and']),or=bin(and,['or']);
 const e=or();if(i!==t.length)throw Error('বোঝা যায়নি: '+s);cache.set(s,e);return e}
const str=x=>Array.isArray(x)?str(x[0]??''):x===true?'true':x===false?'false':Number.isNaN(x)?'':String(x??'');
const num=x=>typeof x==='number'?x:typeof x==='boolean'?+x:str(x).trim()===''?NaN:Number(str(x));
const bool=x=>typeof x==='number'?!!x:Array.isArray(x)?x.length>0:!!x;
function run(n,c){switch(n[0]){
 case'lit':return n[1];case'cur':return c.cur;case'ref':return c.ref(n[1]);
 case'op':{const o=n[1];if(o==='and')return bool(run(n[2],c))&&bool(run(n[3],c));if(o==='or')return bool(run(n[2],c))||bool(run(n[3],c));
  const a=run(n[2],c),b=run(n[3],c);
  if(o==='='||o==='!='){const s=(typeof a==='number'||typeof b==='number')?num(a)===num(b):str(a)===str(b);return o==='='?s:!s}
  const x=num(a),y=num(b);return{'<':x<y,'>':x>y,'<=':x<=y,'>=':x>=y,'+':x+y,'-':x-y,'*':x*y,div:x/y,mod:x%y}[o]}
 case'fn':{const f=n[1],a=n[2];
  if(f==='position')return c.pos;
  if(f==='if')return bool(run(a[0],c))?run(a[1],c):run(a[2],c);
  const v=a.map(e=>run(e,c)),list=x=>(Array.isArray(x)?x:[x]).filter(y=>str(y)!=='');
  switch(f){
   case'selected':return str(v[0]).split(' ').includes(str(v[1]));
   case'count-selected':return str(v[0]).split(' ').filter(Boolean).length;
   case'not':return!bool(v[0]);
   case'substr':return str(v[0]).substring(num(v[1]),v.length>2?num(v[2]):undefined);
   case'concat':return v.map(str).join('');
   case'string':return str(v[0]);case'number':return num(v[0]);
   case'count':return list(v[0]).length;
   case'sum':return list(v[0]).reduce((s,x)=>s+num(x),0);
   case'round':{const p=10**num(v[1]??0);return Math.round(num(v[0])*p)/p}
   case'now':return new Date().toISOString();
   case'today':return local(new Date());
   case'format-date-time':return str(v[0])?local(new Date(str(v[0]))):'';
   case'decimal-date-time':return Date.parse(str(v[0]))/864e5;
  }
  throw Error('অজানা ফাংশন: '+f)}}}
const local=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
window.X={ev:(s,c)=>run(parse(s),c),str,bool,parse};
})();
