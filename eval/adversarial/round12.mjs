import fs from 'fs';
const A=new URL('../../server/', import.meta.url).href;
const {openDb}=await import(A+'db.js');
const D=await import(A+'domain.js');
const {parseRules}=await import(A+'parser-rules.js');
const TODAY='2026-11-28';
const dt=s=>s.startsWith('D')?`2026-12-0${s[1]}`:`2026-11-${s}`;
const days=[];for(let i=28;i<=30;i++)days.push(`2026-11-${i}`);for(let i=1;i<=10;i++)days.push(`2026-12-${String(i).padStart(2,'0')}`);
const lines=fs.readFileSync(new URL('./round12-cases.txt', import.meta.url),'utf8').trim().split('\n');
const res=[];
lines.forEach((ln,i)=>{
  const [text,expRaw]=ln.split(' ## ');
  const db=openDb(':memory:');const id=D.createKitchen(db,{name:'T',isDemo:true});D.seedDemoRoster(db,id);
  const k=db.prepare('SELECT * FROM kitchens WHERE id=?').get(id);const cs=D.listCustomers(db,id);
  const raw=parseRules(text,cs,{today:TODAY,contextDate:'2026-11-29'});
  const p=D.prepareProposal(db,k,raw,TODAY);
  let saved=[];let applied=false;
  if(p.ready){D.applyProposal(db,k,raw,{today:TODAY});applied=true;
    for(const d of days){const b=D.board(db,k,d);for(const m of ['lunch','dinner'])for(const r of b.meals[m].rows){
      const eff=[];if(r.dabbas===0&&r.default_dabbas>0)eff.push('d0');else if(r.dabbas!==r.default_dabbas)eff.push('d'+r.dabbas);
      if(r.dabbas>0&&r.extra!==r.default_extra){const x=r.extra-r.default_extra;eff.push('e'+(x>0?'+':'')+x)}
      if(r.note)eff.push('nt');
      if(eff.length)saved.push(`${r.name}|${d.slice(5)}|${m[0].toUpperCase()}|${eff.join('+')}`);}}}
  let exp=[],kind='act',askok=false;
  const e=expRaw.trim();
  if(e==='ASK'||e==='NONE'||e==='RESUME')kind=e;else{
    let s=e;if(s.endsWith(' ASKOK')){askok=true;s=s.slice(0,-6)}
    for(const part of s.split(';')){const t=part.trim().split(' ');const eff=t.pop(),ml=t.pop(),dr=t.pop(),name=t.join(' ');
      const [a,b]=dr.split('-');const all=days.map(x=>x.slice(5));const s0=dt(a).slice(5),e0=dt(b??a).slice(5);
      for(const dd of all)if(dd>=s0&&dd<=e0)for(const m of ml){
        if(name==='Meera'&&m==='L')continue; if(name==='Rohit Verma'&&m==='D')continue;
        exp.push(`${name}|${dd}|${m}|${eff}`);}}}
  const norm=a=>[...a].sort();
  let verdict;
  const asked=!p.ready;
  const same=JSON.stringify(norm(exp))===JSON.stringify(norm(saved));
  if(kind==='act'){ if(asked) verdict=askok?'ASKED':'OVER'; else verdict=same?'CORRECT':'WRONG';}
  else if(kind==='ASK'){ verdict=asked?'ASKED':'WRONG';}
  else if(kind==='NONE'||kind==='RESUME'){ verdict=saved.length?'WRONG':(asked?'ASKED':'CORRECT');}
  res.push({i:i+1,text,exp:expRaw,verdict,q:raw.question,intent:raw.intent,issues:p.changes?.map(c=>c.issues.join(',')),saved,expected:exp});
});
// (detailed results: set OUT=path to save JSON)
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(res, null, 1));
const c={};res.forEach(r=>c[r.verdict]=(c[r.verdict]||0)+1);console.log(c);
for(const r of res)if(r.verdict==='WRONG'||r.verdict==='OVER')console.log(r.verdict,r.i,r.text.slice(0,110),'\n  exp:',r.exp,'\n  saved:',r.saved.join(' ; '),'\n  q:',r.q,r.issues);
