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
        print(key,os.path.getsize(key),call("ffprobe","-loglevel","error","-show_entries","format=duration:stream=width,height,channels","-of","csv",key).decode().strip(),flush=True)
    except Exception as e: print(key,str(e),getattr(e,'stderr',b''),flush=True)
def show(name,data):
    print("PHOTO"+name+"="+base64.b64encode(data).decode(),flush=True)
names=dict(pen="Handwriting_Minuscule_Alphabet.webm",night="Traffic_on_bridge_at_night.webm",city="Street_traffic.webm",ball="Bouncy_ball_240fps.webm",hum="MainsBrum50Hz.ogg",room="Clap1.ogg",book="Blisscopy-1.jpg",train="E217Accelerate.ogg",road="Traffic_on_Slovenska_street.webm",metro="London_Underground_1996_Stock_train_departing_a_station.ogg")
with ThreadPoolExecutor(4) as pool: list(pool.map(get,names.items()))
for key in names:
    if not Path(key).exists():continue
    try:
        if names[key].endswith(".webm"):
            show(key,ff("-i",key,"-t",45,"-vf","fps=1/5:start_time=0,scale=224:-2,tile=3x3","-frames:v",1,"-f","mjpeg","-"))
        elif names[key].endswith(".jpg"):
            show(key,ff("-i",key,"-vf","scale=250:-2","-f","mjpeg","-"))
        else:
            ff("-i",key,"-ar","24000","-ac","2","-f","f32le",key+".raw")
            callstr="""import fs from 'node:fs';import {hum,room,stereo} from './dist/acoustics.js';
            let a=new Float32Array(fs.readFileSync('"""+key+""".raw').buffer);let l=a.filter((x,i)=>!(i%2)),r=a.filter((x,i)=>i%2);
            for(let f of [hum,room,stereo])try{let o=f===stereo?f(l,r,24000):f(l,24000);delete o.rows;console.log(f.name,o)}catch(e){console.log(e.message)}"""
            print(key,call("node","--input-type=module","-e",callstr).decode())
    except Exception as e: print(str(e),getattr(e,'stderr',b'')[:280])
