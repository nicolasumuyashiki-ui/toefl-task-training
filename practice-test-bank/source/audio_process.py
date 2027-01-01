import sys,re,json,subprocess,difflib,numpy as np,sherpa_onnx
sys.dont_write_bytecode=True;sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'')
from content import *
SR=44100;D=sys.argv.pop(1).rstrip('/')+'/'
M=D+'asr/sherpa-onnx-whisper-base.en/base.en-'
rec=sherpa_onnx.OfflineRecognizer.from_whisper(encoder=M+'encoder.int8.onnx',decoder=M+'decoder.int8.onnx',tokens=M+'tokens.txt',num_threads=2)
def load(p,sr=SR): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar',str(sr),'-f','s16le','-'],capture_output=True,check=True).stdout,np.int16).astype(np.float32)/32768
def asr(x):
    s=rec.create_stream();n=int(len(x)*16000/SR);y=np.interp(np.arange(n)*SR/16000,np.arange(len(x)),x).astype(np.float32)
    s.accept_waveform(16000,np.concatenate([np.zeros(4800,np.float32),y,np.zeros(8000,np.float32)]));rec.decode_stream(s);return s.result.text
W=lambda t:re.findall(r"[a-z0-9']+",t.lower().replace('’',"'").replace('-',' '))
def sil(x,mind=.13):
    h=441;r=np.sqrt(np.convolve(x**2,np.ones(882)/882,'same')[::h]+1e-12);th=max(r.max()*.012,.0015);q=r<th;o=[];i=0
    while i<len(q):
        if q[i]:
            j=i
            while j<len(q) and q[j]: j+=1
            if (j-i)*.01>=mind or i==0 or j==len(q): o.append((i*h,min(j*h,len(x))))
            i=j
        else: i+=1
    return o
S={}   # 名前 -> [(区切りの種類, 文章)]
NL={k+str(i):x['narr'] for k,G in (('conv',CONV),('ann',ANN),('talk',TALK)) for i,x in enumerate(G,1)}
for i,x in enumerate(LCR,1): S[f'lcr-q{i}']=[('end',x[4])]
for i,c in enumerate(CONV,1): S[f'conv{i}']=[('narr',NL[f'conv{i}'])]+[('turn',b) for _,b in c['lines']]
for i,a in enumerate(ANN,1): S[f'ann{i}']=[('narr',NL[f'ann{i}']),('end',a['text'])]
for i,t in enumerate(TALK,1): S[f'talk{i}']=[('narr',NL[f'talk{i}'])]+[('para',p) for p in t['paras']]
S['lr-scenario']=[('end',LR['scenario'])]
for i,x in enumerate(LR['lines'],1): S[f'lr-{i}']=[('end',x)]
S['ti-narrator']=[('end',TI['narrator'])]
for i,q in enumerate(TI['qs'],1):
    p=re.split(r' <break[^>]*> ',q); S[f'ti-{i}']=[('two',p[0]),('end',p[1])] if len(p)>1 else [('end',q)]
R={'narr':(.9,1.1),'turn':(.45,.7),'para':(.85,1.15),'two':(2,2),'sent':(.4,.75),'in':(0,.5)}
def go(n):
    x=load(D+f'au/raw/t4-{n}.mp3')
    if n=='conv2':
        x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-af','atempo=0.94','-f','f32le','-'],input=x.astype(np.float32).tobytes(),capture_output=True,check=True).stdout,np.float32)
    z=sil(x,.05 if n=='conv2' else .13);a=z[0][1] if z and z[0][0]==0 else 0;b=z[-1][0] if z and z[-1][1]>=len(x)-900 else len(x)
    g=[s for s in z if s[0]>a and s[1]<b];cut=[a]+[v for s in g for v in s]+[b];seg=[(cut[i],cut[i+1]) for i in range(0,len(cut),2)]
    words=[];bd={};k=0
    for kind,t in S[n]:
        ss=re.split(r'(?<=[.?!])["”]? (?=[A-Z])',t)
        for j,y in enumerate(ss): words+=W(y);bd[len(words)]='sent' if j<len(ss)-1 else kind
    bd.pop(len(words));hyp=[];own=[]
    for i,(p,q) in enumerate(seg):
        w=W(asr(x[max(0,p-900):q+900]));hyp+=w;own+=[i]*len(w)
    sm=difflib.SequenceMatcher(None,words,hyp,False);mp={}
    for bl in sm.get_matching_blocks():
        for o in range(bl.size): mp[bl.a+o]=own[bl.b+o]
    kind={}
    for e,kd in bd.items():
        # 区切りの前後の語がどの区間にあるか
        l=next((mp[i]+0 for i in range(e-1,max(-1,e-4),-1) if i in mp),None);r=next((mp[i] for i in range(e,min(len(words),e+4)) if i in mp),None)
        if l is None or r is None or r<=l: print('  ? 無音なし',n,kd,' '.join(words[max(0,e-3):e+3]),l,r);continue
        c=range(l,r);kind[max(c,key=lambda i:g[i][1]-g[i][0])]=kd
    out=[x[max(0,a-int(.02*SR)):seg[0][1]]];gl=[]
    for i,s in enumerate(g):
        d=(s[1]-s[0])/SR;lo,hi=R[kind.get(i,'in')];t=min(max(d,lo),hi);gl.append((kind.get(i,'in'),round(d,2),round(t,2)))
        m=(s[0]+s[1])//2;N=int(t*SR)
        sl=x[s[0]:s[1]]
        if N<=len(sl): h=N//2;sl=np.concatenate([sl[:h],sl[len(sl)-(N-h):]])
        else: h=len(sl)//2;f=np.zeros(N-len(sl),np.float32);sl=np.concatenate([sl[:h]*np.linspace(1,0,h),f,sl[h:]*np.linspace(0,1,len(sl)-h)])
        out+=[sl,x[seg[i+1][0]:seg[i+1][1]]]
    y=np.concatenate(out+[np.zeros(int(.25*SR),np.float32)]).astype(np.float32);y=np.concatenate([np.zeros(int(.15*SR),np.float32),y])
    o=D+f'au/out/{n}.mp3';raw=(np.clip(y,-1,1)*32767).astype(np.int16).tobytes();pre=['ffmpeg','-v','info','-hide_banner','-y','-f','s16le','-ar',str(SR),'-ac','1','-i','-']
    e=subprocess.run(pre+['-af','ebur128','-f','null','-'],input=raw,capture_output=True).stderr.decode();I=float(re.findall(r'I:\s+(-?[\d.]+) LUFS',e)[-1])
    if I<-60: I=10*np.log10((y[np.abs(y)>.003]**2).mean())
    subprocess.run(pre+['-af',f'volume={-20.3-I}dB,alimiter=limit=0.89:level=false','-ar',str(SR),'-b:a','128k',o],input=raw,capture_output=True,check=True)
    # 出来上がりを文字起こしして台本と照合
    v=load(o);tx=[];p=0
    vs=sil(v,.3)
    while p<len(v):
        e=p+26*SR
        if e<len(v): e=max(((s[0]+s[1])//2 for s in vs if p+5*SR<(s[0]+s[1])//2<e),default=e)
        tx.append(asr(v[p:e]));p=e
    h=W(' '.join(tx));sm=difflib.SequenceMatcher(None,words,h,False)
    df=[(' '.join(words[i:j]),' '.join(h[k:l])) for t,i,j,k,l in sm.get_opcodes() if t!='equal']
    wpm=len(words)/(len(v)/SR-sum(q[2] for q in gl if q[0]!='in'))*60
    print(f'{n}: {len(v)/SR:.1f}s {wpm:.0f}wpm 一致{sm.ratio()*100:.0f}% I{I:.1f} 相違{df}');print('   ',[q for q in gl if q[0]!='in'],'最長の文中',max([q[2] for q in gl if q[0]=="in"],default=0))
for n in sys.argv[1:]: go(n)
