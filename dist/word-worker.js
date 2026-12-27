import {network,lexicon,readMotion} from "./recognition.js";
let ready;
async function init(){
  const [model,list]=await Promise.all(["motion-model.json","words.txt"].map(async file=>{
    const r=await fetch(new URL(file,import.meta.url));
    if(!r.ok)throw Error("Model unavailable");
    return r.text();
  }));
  return [network(JSON.parse(model)),lexicon(list.trim().split(/\s+/))];
}
self.onmessage=async({data:{path,fps,version}})=>{
  try{
    const [infer,dict]=await (ready??=init());
    self.postMessage({version,result:readMotion(infer,dict,path,fps)});
  }catch{
    ready=null;
    self.postMessage({version,error:true});
  }
};
