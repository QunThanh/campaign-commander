"""Dựng data/map.js: tỉnh, ranh giới, sông, núi, đất láng giềng.
Cách chạy:  pip install -r tools/map/requirements.txt  rồi  python tools/map/build_map.py
Lần đầu sẽ tải dữ liệu Natural Earth (khoảng 20 MB) vào tools/map/input/.
Muốn thêm hoặc dời tỉnh: sửa seeds.txt (tên|kinh độ|vĩ độ|vùng ép|chủ theo sử|căn cứ lược đồ|căn cứ sử|nay thuộc). mtn.txt là các tỉnh có núi.
regions.npz là vùng sứ quân tách từ lược đồ, M.npy là phép căn lược đồ vào kinh vĩ độ (xem README trong thư mục này)."""
from pathlib import Path
import urllib.request
HERE=Path(__file__).resolve().parent
def ne(n):
    p=HERE/'input'/(n+'.json')
    if not p.exists():
        p.parent.mkdir(exist_ok=True);print('Đang tải',n);urllib.request.urlretrieve('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'+n+'.geojson',p)
    return p
import json,math,random,numpy as np,cv2
from shapely.geometry import shape,box,Point,Polygon,LineString
from shapely.ops import unary_union
import shapely
from scipy.interpolate import RBFInterpolator
from scipy import ndimage as nd
from rasterio.features import shapes,rasterize
from affine import Affine
K=math.cos(math.radians(20.7))*200
w=lambda lo,la:((lo-102)*K,(23.6-la)*200)
def proj(g): return shapely.transform(g,lambda a:np.c_[(a[:,0]-102)*K,(23.6-a[:,1])*200])
bb=box(98,7.5,113,25.5);BB=box(88,3,122,30)
F=json.load(open(ne('ne_10m_admin_0_countries')))['features'];C={}
for f in F:
    g=shape(f['geometry'])
    if g.intersects(BB): C[f['properties']['ADM0_A3']]=shapely.make_valid(g).intersection(BB)
W=proj(unary_union(list(C.values())));V=proj(C['VNM'])
HS=w(0,17.95)[1];north=V.intersection(box(-900,-900,3000,HS))
# ---- warp: corrected px -> image px
M=np.load(HERE/'M.npy');Mi=np.linalg.inv(np.c_[M,[0,0,1]])
_z=np.load(HERE/'regions.npz');full=_z['full'].astype(int);L=_z['L'].astype(int)
co=max(cv2.findContours((full==5).astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0]
co=[p for p in co[::70] if 5<p[0]<938 and 370<p[1]<1190]
pairs=[((350,537),(370,548)),((372,440),(388,440)),((345,470),(370,480)),((468,453),(488,480)),((505,545),(507,548)),((541,446),(523,475)),((538,517),(512,519)),((362,410),(385,432)),((570,640),(575,652)),((240,425),(262,440)),((200,285),(205,285)),((507,678),(500,672)),((640,500),(630,510)),((400,100),(400,100)),((640,260),(640,260)),((400,850),(400,850)),((60,370),(60,370)),((340,1050),(340,1050)),((300,760),(300,760)),((482,334),(482,334)),((640,360),(650,360)),((475,540),(492,545))]
a=np.array([p for p,_ in pairs]+[tuple(p) for p in co],float);b=np.array([q for _,q in pairs]+[tuple(p) for p in co],float)
rbf=RBFInterpolator(b,a,kernel='thin_plate_spline',smoothing=5)
X0,Y0,NX,NY=0,0,1330,1140
gx,gy=np.meshgrid(np.arange(NX)+.5,np.arange(NY)+.5);lon=gx/K+102;lat=23.6-gy/200
px=np.c_[lon.ravel(),lat.ravel(),np.ones(gx.size)]@Mi
cs=rbf(px[::1][:, :2]) if 0 else None
# coarse eval then upsample
s=10;gx2,gy2=np.meshgrid(np.arange(0,NX+s,s),np.arange(0,NY+s,s));p2=np.c_[(gx2.ravel())/K+102,23.6-gy2.ravel()/200,np.ones(gx2.size)]@Mi
q=rbf(p2[:,:2]).reshape(*gx2.shape,2)
ix=np.stack([nd.map_coordinates(q[...,i],[gy/s,gx/s],order=1) for i in(0,1)],-1)
u=np.round(ix).astype(int);ok=(u[...,0]>=0)&(u[...,0]<945)&(u[...,1]>=0)&(u[...,1]<1222)
R=np.zeros(gx.shape,int);R[ok]=L[u[...,1][ok],u[...,0][ok]]
T=Affine.identity();vn=rasterize([north.buffer(1.5)],out_shape=R.shape,transform=T)>0
keys='kch kt nk ntt lk pbh ld ns tl dct dbl nxx nnk n1 n3 n4 n5 n6 n7'.split()
# NW outside -> Dai Ly ; west Nghe An outside -> dropped
out=vn&(R==0);lab,n=nd.label(out);drop=np.zeros_like(out)
for i in range(1,n+1):
    m=lab==i;cy,cx=nd.center_of_mass(m)
    lo,la=cx/K+102,23.6-cy/200
    if m.sum()>1500 and lo<105.2: drop|=m;print('drop',round(lo,2),round(la,2),m.sum())
drop&=~((lon>105.35))
R[vn&~drop&(R==0)]=0
idx=nd.distance_transform_edt(R==0,return_distances=False,return_indices=True);R=R[idx[0],idx[1]]
S=[l.split('|') for l in open(HERE/'seeds.txt',encoding='utf-8').read().strip().split('\n')]
sd=[]
for n,lo,la,force,o2,s1,s2,nay in S:
    x,y=w(float(lo),float(la));xi,yi=int(x),int(y);r=keys[R[yi,xi]-1]
    if force!='.' and r!=force:
        print('?',n,r,force,np.bincount(R.ravel()));own=R==keys.index(force)+1;yy,xx=np.nonzero(own);j=((yy-y)**2+(xx-x)**2).argmin();t=R.astype(np.int32)
        d=math.hypot(xx[j]-x,yy[j]-y);print('fix',n,r,'->',force,round(d))
        cv2.circle(t,(xi,yi),8,keys.index(force)+1,-1);cv2.line(t,(xi,yi),(int(xx[j]),int(yy[j])),keys.index(force)+1,13);R=t
    sd.append(dict(n=n,x=x,y=y,o2=o2,s1=int(s1),s2=int(s2),nay=nay))
P=np.zeros(R.shape,np.int32);bd=np.full(R.shape,1e9)
jx=2.6*np.sin(gy*.21+1.3)+1.5*np.sin(gx*.37+gy*.29);jy=2.6*np.sin(gx*.19+.4)+1.5*np.sin(gy*.33-gx*.31)
reg=[R[int(d['y']),int(d['x'])] for d in sd]
have=set(reg)
for i,d in enumerate(sd):
    D=(gx+jx-d['x'])**2+(gy+jy-d['y'])**2+np.where(R==reg[i],0,1e7);m=D<bd;P[m]=i+1;bd[m]=D[m]
print('regions w/o seed',[keys[k-1] for k in np.unique(R[vn&~drop]) if k not in have])
P[~vn|drop]=0
# remove small fragments
for i in range(1,len(sd)+1):
    l,n=nd.label(P==i)
    if n>1:
        z=nd.sum(P==i,l,range(1,n+1));k=z.argmax()+1
        for j in range(1,n+1):
            if j!=k and z[j-1]<260:P[l==j]=-1
bad=P==-1;Q=np.where(bad|(P==0),0,P);idx=nd.distance_transform_edt(Q==0,return_distances=False,return_indices=True);P=np.where(bad,Q[idx[0],idx[1]],P)
G={}
for g,v in shapes(P.astype(np.int32),transform=T):
    if v>0:G.setdefault(int(v),[]).append(shape(g))
ks=sorted(G);cov=shapely.coverage_simplify([unary_union(G[k]) for k in ks],1.6)
def polys(g): return [p for p in (g.geoms if hasattr(g,'geoms') else [g]) if p.geom_type=='Polygon']
def path(g,t=0,mina=3):
    o=''
    for p in polys(g.simplify(t) if t else g):
        if p.area<mina: continue
        for r in [p.exterior,*p.interiors]: o+='M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in list(r.coords)[:-1])+'Z'
    return o
random.seed(4);mt=[];prov=[];allp=[]
for k,g in zip(ks,cov):
    d=sd[k-1];g=shapely.make_valid(g.buffer(.02)).intersection(north);allp.append(g)
    o=keys[reg[k-1]-1];o='-' if o[0]=='n' and o[1].isdigit() else o
    x,y=d['x'],d['y'];seat=d['s1'] or d['s2']
    big=max(polys(g),key=lambda a:a.area)
    if not seat: c=big.centroid if big.contains(big.centroid) else big.representative_point();x,y=c.x,c.y
    prov.append(dict(n=d['n'],o=o,o2=o if d['o2']=='.' else d['o2'],s1=d['s1'],s2=d['s2'],nay=d['nay'],x=round(x,1),y=round(y,1),d=path(g)))
    ew=x/K+102;nl=23.6-y/200
    if d['n'] in open(HERE/'mtn.txt',encoding='utf-8').read().split('|'):
        x0,y0,x1,y1=g.bounds
        for _ in range(int(g.area/150)):
            m=Point(random.uniform(x0,x1),random.uniform(y0,y1))
            if g.buffer(-6).contains(m) and math.hypot(m.x-x,m.y-y)>14 and all((m.x-a)**2+((m.y-b)*1.4)**2>150 for a,b,_ in mt): mt.append((round(m.x),round(m.y),random.choice([0,1,2])))
    print(d['n'],o,round(g.area),end='; ')
mt.sort(key=lambda a:a[1])
core=unary_union(allp).buffer(.3)
def org(q):
    c=np.array(q,float)
    g=shapely.segmentize(proj(Polygon(c)),6)
    return shapely.make_valid(shapely.transform(g,lambda a:np.c_[a[:,0]+7*np.sin(a[:,1]*.055+a[:,0]*.03)+3*np.sin(a[:,1]*.19)+1.5*np.sin(a[:,0]*.5),a[:,1]+7*np.sin(a[:,0]*.05+1)+3*np.sin(a[:,0]*.21+a[:,1]*.1)+1.5*np.sin(a[:,1]*.47)]))
dl=org(([(97,29),(97,23.6),(100,23.1),(100.9,22.2),(101.5,21.55),(102.4,21.25),(103.1,20.5),(103.9,20.6),(104.3,20.85),(105.6,21),(105.6,23.4),(106.3,24.5),(106.3,29)]))
nh=org(([(105.6,23.4),(106.3,24.5),(106.3,29),(117,29),(117,18),(108.2,18),(108.2,20.7),(105.6,21)]))
ct=org(([(105.75,18.3),(107.2,18.3),(110,16),(110,11),(107.3,10.4),(107.1,11.6),(107.4,14.6),(106.6,16.6),(105.9,17.4)]))
Wl=W.simplify(.5)
out=dict(land=path(W,1.3,40),core=path(core,.4,8),dl=path(Wl.intersection(dl).difference(core),.6,6),nh=path(Wl.intersection(nh).difference(core),.6,6),ct=path(Wl.intersection(ct).difference(core),.6,6),vn=path(V,.5,2),prov=prov,mt=mt)
riv=[]
for f in json.load(open(ne('ne_10m_rivers_lake_centerlines')))['features']:
    if not f['geometry']: continue
    g=shape(f['geometry'])
    if g.intersects(bb):
        g=proj(g.intersection(bb)).simplify(.4);ls=[l for l in (g.geoms if hasattr(g,'geoms') else [g]) if l.geom_type=='LineString']
        d=''.join('M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in l.coords) for l in ls)
        if d: riv.append(dict(n=f['properties'].get('name'),d=d))
out['riv']=riv
adj=[]
from shapely.ops import linemerge
clip=north.buffer(2)
for i in range(len(cov)):
    for j in range(i+1,len(cov)):
        if not cov[i].intersects(cov[j]): continue
        g=cov[i].boundary.intersection(cov[j].boundary).intersection(clip)
        ls=[l for l in getattr(g,'geoms',[g]) if l.geom_type=='LineString']
        if not ls: continue
        m=linemerge(ls) if len(ls)>1 else ls[0]
        l=max(getattr(m,'geoms',[m]),key=lambda a:a.length)
        if l.length<5: continue
        adj.append([i,j,[[round(x,1),round(y,1)] for x,y in l.simplify(1).coords]])
out['adj']=adj;print('adj',len(adj))
s=json.dumps(out,ensure_ascii=False,separators=(',',':'));(HERE/'../../data/map.js').write_text('// Sinh tự động bởi tools/map/build_map.py. Đừng sửa tay.\nconst G='+s+';\n',encoding='utf-8');print('\n',len(s),len(prov),len(mt))
