import subprocess as sp, hashlib, urllib.parse, os, base64
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
def call(*args):
    return sp.run([str(x) for x in args],check=True,capture_output=True).stdout
def ff(*args):
    return call("ffmpeg","-loglevel","error","-y","-threads","2",*args)
def get(pair):
    key,name=pair
    h=hashlib.md5(name.encode()).hexdigest()
    url="https://upload.wikimedia.org/wikipedia/commons/"+h[:1]+"/"+h[:2]+"/"+urllib.parse.quote(name)
    try:
        call("curl","--retry","2","-LfsS","--max-time","100","-A","MediaWorkbenchSamples/1.0 (https://github.com/RC-6989/media-workbench)",url,"-o",key)
        print(key, os.path.getsize(key), flush=True)
    except Exception as e: print(key,str(e),getattr(e,'stderr',b''),flush=True)
def show(name,data):
    print("PHOTO"+name+"="+base64.b64encode(data).decode(),flush=True)
names=dict(pen="Handwriting_Minuscule_Alphabet.webm",night="Traffic_on_bridge_at_night.webm",city="Street_traffic.webm",hum="MainsBrum50Hz.ogg",room="Clap1.ogg",book="Blisscopy-1.jpg",road="Traffic_on_Slovenska_street.webm",post="1905DuPontMillpcardback.jpg",slip="Receipt.jpg",sheet="Paperilasku_20180304.jpg",cars="Cars_Passing_by_at_Night.webm")
with ThreadPoolExecutor(4) as pool: list(pool.map(get,names.items()))
for k,t,num in [('pen',33,3),('pen',38,3),('pen',60,2),('city',17,2),('cars',0,1),('road',0,1)]:
    try:
        show(k+str(t),ff("-ss",t,"-i",k,"-vf",f"fps={num},scale=240:-2,tile=4x3","-frames:v",1,"-f","mjpeg","-"))
    except Exception as e: print(e,getattr(e,'stderr',''))
for k in ['post','slip','sheet']:
    try:
        show(k,ff("-i",k,"-vf","scale=398:-2","-f","mjpeg","-"))
    except Exception as e: print(e,getattr(e,'stderr',''))
for k in ['city','road','cars','night']:
    try:
        ff("-i",k,"-t",12,"-ar","24000","-ac","2","-f","f32le",k+".raw")
        print(k,call("node","--input-type=module","-e","""import fs from 'node:fs';import {stereo} from './dist/acoustics.js';
        let a=new Float32Array(fs.readFileSync('"""+k+""".raw').buffer);let l=a.filter((x,i)=>!(i%2)),r=a.filter((x,i)=>i%2);
        let o=stereo(l,r,24000);delete o.rows;console.log(o)""").decode())
    except Exception as e: print(k,getattr(e,'stderr','')[:200])
