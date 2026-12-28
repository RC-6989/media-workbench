import {readFileSync} from 'node:fs';
const file=name=>readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
const examples=JSON.parse(readFileSync('/tmp/trajectories.json'));
async function evaluate(label,script,names,extra=false){
  const {network,lexicon,readMotion}=await import(script);
  const models=names.map(n=>network(JSON.parse(file(n+'-model.json'))));
  const dict=lexicon((file('words.txt')+(extra?' '+file('additional.txt'):'')).trim().split(/\s+/));
  const checks={};
  for(const [source,view,target,path] of examples){
    const row=checks[source+' '+view]??={correct:0,wrong:0,unread:0,oov:0};
    const result=readMotion(models,dict,path,30);
    const text=result.map(x=>x.words[0]).join(" ");
    if(!dict.rank.has(target))row.oov++;
    if(!text)row.unread++;
    else if(text===target)row.correct++;
    else row.wrong++;
  }
  console.log('RESULT diagnostic',label,JSON.stringify(checks));
}
await evaluate("live","../dist/recognition.js",['motion','print']);
await evaluate("candidate","./recognition.mjs",['motion','print','residual'],true);
