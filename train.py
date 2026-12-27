import requests,os
src="https://huggingface.co/datasets/breitburg/penpal/resolve/8dd7247be2b7027a7451d44592044a9721be43e4/train.parquet"
import pyarrow.parquet as pq
def fetch():
 r=requests.get(src,headers={'Range':'bytes=-8388608'},stream=True,timeout=50)
 print('INFO header',r.status_code,r.headers.get('content-range'))
 if r.status_code==206:
  size=int(r.headers['content-range'].split('/')[-1])
  with open('/tmp/p.parquet','wb') as f:
   f.seek(size-8388608);f.write(r.content)
  d=pq.ParquetFile('/tmp/p.parquet')
  print('INFO groups',d.num_row_groups,d.metadata.row_group(0).num_rows,d.metadata.row_group(0).total_byte_size)
  with open('/tmp/p.parquet','r+b') as f:
   f.write(requests.get(src+'?download=true',headers={'Range':'bytes=0-165000000'},timeout=90).content)
 else:
  r.raise_for_status()
  with open('/tmp/p.parquet','wb') as f:
   for chunk in r.iter_content(1024*1024): f.write(chunk)
 return pq.ParquetFile('/tmp/p.parquet')
import numpy as np,torch,torch.nn as nn,random,re,base64,json,itertools
torch.set_num_threads(3)
torch.manual_seed(31)
random.seed(31)
d=fetch()
# Train on continuous trajectories including unobserved in-air joins.
train=[];validation=[]
for i in range(4):
 for batch in d.iter_batches(256,row_groups=[i],columns=['text','strokes','author']):
  for row in batch.to_pylist():
   words=row['text'].split()
   if len(words)!=len(row['strokes']):continue
   for w,st in zip(words,row['strokes']):
    if not re.fullmatch('[A-Za-z]{2,10}',w):continue
    xy=np.asarray([[p['x'],p['y']] for s in st for p in s['points']])
    if len(xy)<10 or np.ptp(xy[:,1])<4:continue
    arc=np.r_[0,np.linalg.norm(np.diff(xy,axis=0),axis=1).cumsum()]
    xy=np.array([np.interp(np.linspace(0,arc[-1],64),arc,v) for v in xy.T])
    xy=(xy-xy.mean(1,keepdims=True))/max(1,np.ptp(xy[1]))
    (validation if i==3 else train).append((w.lower(),xy))
print('INFO sizes',len(train),len(validation),flush=True)
def pack(rows):
 words,xy=zip(*rows)
 return torch.tensor(np.stack(xy),dtype=torch.float32),torch.tensor([[ord(c)-96 for c in w]+[0]*(10-len(w)) for w in words]),torch.tensor(list(map(len,words)))
X,Y,L=pack(train)
def features(x,augment=False):
 n=len(x)
 if augment:
  # Hand slant, oblique scale, roll, tracking noise and time sampling
  m=torch.eye(2).repeat(n,1,1)+torch.randn(n,2,2)*torch.tensor([[.12,.13],[.034,.11]])
  x=m.bmm(x)+torch.randn_like(x)*torch.rand(n,1,1)**2*.028
  x=x+(nn.functional.avg_pool1d(nn.functional.pad(x,(2,2),mode='replicate'),5,stride=1)-x)*torch.rand(n,1,1)*.9
 x=x-x.mean(2,keepdims=True)
 x=x/(x.amax(2,keepdims=True)-x.amin(2,keepdims=True))[:,1:].clamp(min=.01)
 d=nn.functional.pad(x.diff(dim=2),(1,0))
 u=d/(d.square().sum(1,keepdims=True)+.00001).sqrt()
 return torch.cat((x*.8,d*6,u,nn.functional.pad(u.diff(dim=2),(1,0))),1)
channels=48
layers=[]
for i,k in enumerate([1,1,2,4,8,1]):
 layers.extend([nn.Conv1d(channels if i else 8,channels,3,padding=k,dilation=k,bias=False),nn.BatchNorm1d(channels),nn.ReLU(),nn.Dropout(.08)])
net=nn.Sequential(*layers,nn.Conv1d(channels,27,1))
opt=torch.optim.AdamW(net.parameters(),lr=.003)
steps=4200
sched=torch.optim.lr_scheduler.OneCycleLR(opt,.004,steps,pct_start=.07)
ctc=nn.CTCLoss()
random.shuffle(validation)
def decode(x):
 return ''.join(chr(k+96) for k,g in itertools.groupby(x) if k)
for i in range(steps):
 ix=torch.randint(len(X),(64,))
 net.train()
 logits=net(features(X[ix],True)).permute(2,0,1)
 loss=ctc(logits.log_softmax(2),Y[ix],torch.full((len(ix),),64),L[ix])
 opt.zero_grad();loss.backward();nn.utils.clip_grad_norm_(net.parameters(),4);opt.step();sched.step()
 if i%500==0 or i==steps-1:
  net.eval()
  with torch.no_grad():
   items=validation[:512]
   pred=[decode(a) for a in net(features(pack(items)[0])).argmax(1).tolist()]
   print("INFO",i,loss.item(),sum(a==b[0] for a,b in zip(pred,items)),list(zip(pred[:8],[q[0] for q in items[:8]])),flush=True)
net.eval()
export=[]
for i in range(0,len(net),4):
 layer=net[i] if i==len(net)-1 else nn.utils.fusion.fuse_conv_bn_eval(net[i],net[i+1])
 w=layer.weight.detach().numpy()
 scale=float(np.max(np.abs(w))/127)
 export.append([scale,base64.b64encode(np.rint(w/scale).astype('int8').tobytes()).decode(),layer.bias.tolist()])
s=json.dumps(export,separators=(',',':'))
for i in range(0,len(s),3000):print("WEIGHTS"+s[i:i+3000])
