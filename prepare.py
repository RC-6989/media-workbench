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
out=Path("dist/samples")
out.mkdir(exist_ok=True)
def clip(key,src,start,length):
    ff("-ss",start,"-i",src,"-t",length,"-vf","fps=30,scale=640:360:flags=lanczos,setsar=1","-map_metadata","-1","-an","-vcodec","libx264","-crf",20,"-preset","fast","-g",8,"-pix_fmt","yuv420p","-movflags","+faststart",out/(key+".mp4"))
def frame(key,src,start,width=640):
    ff("-ss",start,"-i",src,"-frames:v",1,"-vf",f"scale={width}:-2","-q:v",2,out/(key+".jpg"))
def wav(key,src,start,length,ch):
    ff("-ss",start,"-i",src,"-t",length,"-ar",24000,"-ac",ch,"-map_metadata","-1",out/(key+".wav"))
    # Actual waveform overview for the sample picker.
    ff("-i",out/(key+".wav"),"-filter_complex","showwavespic=s=780x250:colors=white:scale=sqrt:split_channels=1","-frames:v",1,out/(key+".png"))
wav("mains","hum",0,5.5,1)
wav("clap","room",0,1.04,1)
clip("bridge","night",11,6)
clip("street","road",2.4,8)
frame("golden-gate","night",14)
frame("street-view","road",5)
frame("cyclists","road",4,960)
frame("crossing","road",5,960)
frame("manuscript","book",0,1232)
frame("postcard","post",0,795)
wav("cologne","cars",0,12,2)
clip("lettering","pen",33.33,3.4)
clip("sedan","city",19.8,3)
clip("crosswalk","road",9.6,4)
clip("night-drive","cars",5,7)
clip("buses","city",6,5)
frame("writing",out/"lettering.mp4",1.7)
frame("traffic",out/"sedan.mp4",1)
frame("bike",out/"crosswalk.mp4",1.3)
frame("headlights",out/"night-drive.mp4",4)
frame("bus",out/"buses.mp4",1)
frame("receipt","slip",0,796)
ff("-i",out/"buses.mp4","-i",out/"bridge.mp4","-i",out/"street.mp4","-filter_complex","[0:v]trim=duration=2[a];[1:v]trim=duration=2[b];[2:v]trim=duration=2[c];[a][b][c]concat=n=3:v=1:a=0[v]","-map","[v]","-c:v","libx264","-crf",21,"-g",8,"-movflags","+faststart",out/"cities.mp4")
for key in ["lettering","sedan","crosswalk"]:
    show(key,ff("-i",out/(key+".mp4"),"-frames:v",1,"-f","mjpeg","-"))
show("inks",ff("-i",out/"lettering.mp4","-vf","fps=4,scale=224:-2,tile=4x4","-frames:v",1,"-f","mjpeg","-"))
for p in out.iterdir():print(p,os.path.getsize(p))
