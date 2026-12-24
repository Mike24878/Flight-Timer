"""Fits the correction table etaCorr() in site/app.js (copies: netlify/functions/pick.mts, site/widget/flight-timer.scriptable.js).
Train split plus touchdowns seen in the ground recordings; scored on the val split. Usage: python3 wip/model/fit_eta_corr.py (about a minute)"""
import json,gzip,collections
import pandas as pd,numpy as np
import os
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'data','')
ap=pd.read_csv(D+'airports.csv')
code=[c for c in ('iata','code','ap') if c in ap][0];la=[c for c in ap if c.startswith('lat')][0];lo='lon' if 'lon' in ap else 'lng'
A=ap.dropna(subset=[la]).drop_duplicates(code).set_index(code)
def load(s):
    d=pd.read_csv(D+s+'.csv.gz',usecols=['hex','time_utc','callsign','aircraft_type','lat','lon','alt_ft','gs_kt','vrate_fpm','t_to_land_min','label']);d=d[d.label.isin(A.index)&(d.t_to_land_min>1)].copy()
    a=np.radians(d.lat);b=np.radians(A.loc[d.label,la].values);dl=np.radians(A.loc[d.label,lo].values-d.lon)
    d['left']=2*3440.065*np.arcsin(np.sqrt(np.clip(np.sin((b-a)/2)**2+np.cos(a)*np.cos(b)*np.sin(dl/2)**2,0,1)))
    d['alt_ft']=d.alt_ft.fillna(0);d['gs_kt']=d.gs_kt.fillna(0);d['vr']=d.vrate_fpm.fillna(0)
    t=d.aircraft_type.fillna('');d['ck']=np.where(t.str.match(r'^(AT[4-7]|DH8|SF34|B190|C208|PC12|E120|BE|SW4|JS)'),270,np.where(t.str.match(r'^(CRJ|E1[3479]|E[27]|E45|E17)'),410,450));return d
def base(d,ck=None):
    L,g,al,vr=d.left.values,d.gs_kt.values,d.alt_ft.values,d.vr.values;cr=(al>=25000)&(abs(vr)<300)&(g>=100)
    far=np.where(cr,g,np.maximum(g,d.ck.values*np.minimum(1,.75+L/2000)));near=np.maximum(g,160);w=np.clip((L-150)/100,0,1);return L/(near+(far-near)*w)*60+np.minimum(10,L/20)
import scipy.sparse as sp
LK=np.array([0,5,10,30,60,100,150,250,400,700.]);AK=np.array([0,10,20,30,40.])
def hat(x,K):
    x=np.clip(x,K[0],K[-1]);i=np.clip(np.searchsorted(K,x,'right')-1,0,len(K)-2);f=(x-K[i])/(K[i+1]-K[i]);return i,f
def design(d):
    i,f=hat(d.left.values,LK);j,g=hat(d.alt_ft.values/1000,AK);c=np.clip(d.vr.values/1000,0,1);n=len(d);nA=len(AK);R=[];C=[];V=[];r=np.arange(n)
    for a,wa in((0,1-f),(1,f)):
        for b,wb in((0,1-g),(1,g)):
            k=(i+a)*nA+(j+b)
            for s,wc in((0,1-c),(1,c)): R.append(r);C.append(k+s*len(LK)*nA);V.append(wa*wb*wc)
    return sp.csr_matrix((np.concatenate(V),(np.concatenate(R),np.concatenate(C))),shape=(n,2*len(LK)*nA))
def smooth(l1):
    nL,nA=len(LK),len(AK);R=[];
    def row(a,b): v=np.zeros(2*nL*nA);v[a]=1;v[b]=-1;R.append(v)
    for s in(0,1):
        for i in range(nL):
            for j in range(nA):
                k=s*nL*nA+i*nA+j
                if i+1<nL: row(k,k+nA)
                if j+1<nA: row(k,k+1)
                if s==0: row(k,k+nL*nA)
    M=np.array(R);return l1*M.T@M
trk=collections.defaultdict(list)
def rd(f,o):
    for l in o(f,'rt'):
        try:q=json.loads(l)
        except: continue
        for a in q['ac']:
            if a[4] is not None and a[2] is not None and (a[8] or 0)<20: trk[(q['ap'],a[0],a[1],a[7])].append((q['t']-(a[8] or 0),a[2],a[3],a[4],a[5] or 0,a[9] or 0))
N1=0
rd(D+'ground1.jsonl.gz',gzip.open);K1=set(trk);rd(D+'ground2.jsonl.gz',gzip.open)
out=[]
for (ap,h,cs,ty),F in trk.items():
    if ap not in A.index: continue
    F.sort();pa,po=A.loc[ap,'lat'],A.loc[ap,'lon'];el=A.loc[ap,'elevation_ft']
    for i in range(1,len(F)):
        if F[i][3]==-1 and F[i-1][3]>=0 and F[i][0]-F[i-1][0]<60 and F[i-1][3]-el<1500 and F[i][4]>30:
            td=(F[i][0]+F[i-1][0])/2
            for f in F[:i]:
                if td-f[0]<3600 and f[3]>=0:
                    a,b=np.radians(f[1]),np.radians(pa);L=2*3440.065*np.arcsin(np.sqrt(np.sin((b-a)/2)**2+np.cos(a)*np.cos(b)*np.sin(np.radians(po-f[2])/2)**2))
                    out.append(((ap,h,cs,ty) in K1,h,L,f[3],f[4],f[5],(td-f[0])/60,450))
            break
d=pd.DataFrame(out,columns='g1 hex left alt_ft gs_kt vr t ck'.split());d['e']=base(d)-d.t
tr,va=load('train'),load('val');g=d.copy();g['alt_ft']=np.maximum(g.alt_ft,0);g=g[g.t<30];a,b2=g[g.g1],g[~g.g1]
nK=len(LK)*len(AK)
def solve(sets,S):
    M=np.zeros((2*nK,2*nK));P=[]
    for d,t,tot in sets:
        X=design(d);y=(t-base(d)).values;w=(1/d.groupby('hex').hex.transform('size')).values**.5;P.append((X,y,w*tot/w.sum()))
    b=np.zeros(2*nK)
    for _ in range(25):
        M=S.copy();r=np.zeros(2*nK)
        for X,y,w in P: q=w/np.maximum(abs(y-X@b),.3);M+=(X.T@sp.diags(q)@X).toarray();r+=X.T@(q*y)
        for z in list(range(5))+list(range(nK,nK+5)): M[z,z]+=1e9
        b=np.linalg.solve(M,r)
    return b
def show(b):
    e=np.maximum(.2,base(va)+design(va)@b)-va.t_to_land_min;e0=base(va)-va.t_to_land_min
    print('val MAE %.2f -> %.2f, within 5: %.1f -> %.1f%%, bias %.2f -> %.2f'%(abs(e0).mean(),abs(e).mean(),100*(abs(e0)<=5).mean(),100*(abs(e)<=5).mean(),e0.mean(),e.mean()))
    n=np.maximum(.2,base(b2)+design(b2)@b)-b2.t
    print(pd.DataFrame({'L':pd.cut(b2.left,[0,2,5,7.5,10]),'old':abs(b2.e),'new':abs(n),'om':b2.e,'nm':n}).groupby('L',observed=True).agg(n=('old','size'),old=('old','mean'),new=('new','mean'),oldmed=('om','median'),newmed=('nm','median')).round(2))
T=[(tr,tr.t_to_land_min,1.0),(a,a.t,.12)]
b=solve(T,smooth(2e-5));show(b)
b=solve([(tr,tr.t_to_land_min,1.0),(g,g.t,.12)],smooth(2e-5));B=np.round(b.reshape(2,len(LK),5),1);print('final, both recordings:');show(B.ravel());print('EC =',json.dumps([[round(x*10) for x in sum(b,[])] for b in B.tolist()]))
