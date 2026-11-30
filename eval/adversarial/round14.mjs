import fs from 'fs';
const A=new URL('../../server/', import.meta.url).href;
const {openDb}=await import(A+'db.js');
const D=await import(A+'domain.js');
// PARSER_FILE=<path> scores another version of the parser (old vs new comparison)
const {interpret,claudeUsageSummary}=await import(A+'ai.js');
// LLM=anthropic scores Claude (Opus) instead of the rule parser: ~64 calls, about $0.7. Needs ANTHROPIC_API_KEY.
const LLM=process.env.LLM||'';
if(LLM)for(const l of (fs.existsSync('.env')?fs.readFileSync('.env','utf8'):'').split('\n')){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
const {parseRules}=await import(process.env.PARSER_FILE?new URL('file://'+process.env.PARSER_FILE).href:A+'parser-rules.js');
const TODAY='2026-11-28';
const dt=s=>s.startsWith('D')?`2026-12-0${s[1]}`:`2026-11-${s}`;
const days=[];for(let i=28;i<=30;i++)days.push(`2026-11-${i}`);for(let i=1;i<=10;i++)days.push(`2026-12-${String(i).padStart(2,'0')}`);
const lines=fs.readFileSync(new URL('./round14-cases.txt', import.meta.url),'utf8').trim().split('\n');
const res=[];
const raws=[];
if(LLM){const tdb=openDb(':memory:');const tid=D.createKitchen(tdb,{name:'T',isDemo:true});D.seedDemoRoster(tdb,tid);const tcs=D.listCustomers(tdb,tid);
  for(let s=0;s<lines.length;s+=4)await Promise.all(lines.slice(s,s+4).map(async(ln,j)=>{raws[s+j]=await interpret(ln.split(' ## ')[0],tcs,{today:TODAY,contextDate:'2026-11-29',provider:LLM});}));}
lines.forEach((ln,i)=>{
  const [text,expRaw]=ln.split(' ## ');
  const db=openDb(':memory:');const id=D.createKitchen(db,{name:'T',isDemo:true});D.seedDemoRoster(db,id);
  const k=db.prepare('SELECT * FROM kitchens WHERE id=?').get(id);const cs=D.listCustomers(db,id);
  const raw=LLM?raws[i].raw:parseRules(text,cs,{today:TODAY,contextDate:'2026-11-29'});
  const p=D.prepareProposal(db,k,raw,TODAY);
  // NEWC Name L D EXTRA PRICE: a new customer
  const ne=expRaw.trim().match(/^NEWC\s+(.+?)\s+(\d)\s+(\d)\s+(\d+)\s+(\d+|-)$/);
  if(ne){const nc=p.new_customer;let verdict;
    if(!p.ready)verdict='OVER';
    else if(p.intent!=='add_customer')verdict='WRONG';
    else verdict=(nc.name.toLowerCase()===ne[1].toLowerCase()&&nc.lunch===+ne[2]&&nc.dinner===+ne[3]&&nc.extra===+ne[4]&&(ne[5]==='-'?nc.price_missing:nc.price===+ne[5]))?'CORRECT':'WRONG';
    res.push({i:i+1,text,exp:expRaw,verdict,q:raw.question,intent:raw.intent,issues:[],saved:nc?[JSON.stringify({...nc,issues:undefined})]:[],expected:[]});return;}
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
if(LLM)res.forEach((r,i)=>{r.parser=raws[i].parser;r.model=raws[i].model;r.fallback=raws[i].fallback_reason;});
// (detailed results: set OUT=path to save JSON)
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(res, null, 1));
const c={};res.forEach(r=>c[r.verdict]=(c[r.verdict]||0)+1);console.log(c);
for(const r of res)if(r.verdict==='WRONG'||r.verdict==='OVER')console.log(r.verdict,r.i,r.model?`[${r.model}]`:'',r.text.slice(0,110),'\n  exp:',r.exp,'\n  saved:',r.saved.join(' ; '),'\n  q:',r.q,r.issues);
if(LLM){
  const by={};res.forEach(r=>{const k=`${r.model||r.parser}`;by[k]=by[k]||{};by[k][r.verdict]=(by[k][r.verdict]||0)+1;});
  console.log('\nwho answered, by verdict:',JSON.stringify(by));
  const via=res.filter(r=>r.parser===LLM).length;console.log(`${via} of ${res.length} went to Claude (the rule parser answered the rest first)`);const fb=res.filter(r=>r.fallback).length;if(fb)console.log(`WARNING: ${fb} Claude calls failed and the rule parser answered instead. First: ${res.find(r=>r.fallback).fallback}`);
  console.log('Claude spend (estimate from token counts):',JSON.stringify(claudeUsageSummary()));
}
