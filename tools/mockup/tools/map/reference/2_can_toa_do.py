# Mã tham khảo, không cần chạy lại. Kết quả đã lưu ở ../regions.npz và ../M.npy.
# Muốn chạy: đặt ảnh lược đồ vào cùng thư mục với tên luoc-do.png, chạy trong thư mục này.
import json,numpy as np,cv2
from shapely.geometry import shape,box
from shapely.ops import unary_union
from scipy.spatial import cKDTree
im=cv2.imread('luoc-do.png')
CP=np.array([[632,1205,106.50,17.94],[500,787,105.93,19.78],[640,670,106.60,20.25],[530,740,106.10,19.93],[945,378,108.05,21.52],[468,453,105.87,21.11],[507,678,105.91,20.28],[365,427,105.44,21.30],[350,535,105.33,20.82],[276,334,104.88,21.71],[400,12,105.32,23.39],[482,334,105.84,21.59],[665,72,106.72,22.90]],float)
A=np.c_[CP[:,:2],np.ones(len(CP))];M,_,_,_=np.linalg.lstsq(A,CP[:,2:],rcond=None);print(M.T);print((A@M-CP[:,2:]).round(2))
full=np.load('full.npy');sea=(full==5).astype(np.uint8)
n,l,s,c=cv2.connectedComponentsWithStats(sea);sea=(l==(1+s[1:,4].argmax())).astype(np.uint8)
co=max(cv2.findContours(sea,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0]
co=np.array([p for p in co if p[0]<940 and 365<p[1]<1190 and p[0]<935])
c=json.load(open('../input/ne_10m_admin_0_countries.json'));vn=[shape(f['geometry']) for f in c['features'] if f['properties']['ADM0_A3']=='VNM'][0]
main=max(vn.geoms,key=lambda a:a.area)
land=unary_union([shape(f['geometry']) for f in c['features'] if f['properties']['ADM0_A3'] in('VNM','CHN','LAO')])
lm=max(land.geoms,key=lambda a:a.area);bc=np.array(lm.exterior.coords);bc=np.array([p for p in bc if 104.5<p[0]<108.3 and 17.7<p[1]<21.8])
from shapely import segmentize
cl=np.array(segmentize(lm.exterior,.01).coords);cl=cl[(cl[:,0]>104.5)&(cl[:,0]<108.3)&(cl[:,1]>17.7)&(cl[:,1]<21.8)]
T=cKDTree(cl);S=np.c_[co,np.ones(len(co))].astype(float)
for it in range(60):
    q=S@M;d,i=T.query(q);k=d<np.quantile(d,.85);X=np.r_[S[k],np.repeat(A,12,0)];Y=np.r_[cl[i[k]],np.repeat(CP[:,2:],12,0)]
    M=np.linalg.lstsq(X,Y,rcond=None)[0]
print(np.quantile(d,[.5,.8,.95]));print((A@M-CP[:,2:]).round(2));print(M)
# overlay
Mi=np.linalg.inv(np.c_[M,[0,0,1]])
o=im.copy()
for g in [main,*[f for f in vn.geoms if f.area>.005]]:
    p=np.c_[np.array(g.exterior.coords)[:,:2],np.ones(len(g.exterior.coords))]@Mi;cv2.polylines(o,[p[:,:2].astype(np.int32)],1,(0,0,0),2)
R=json.load(open('../input/ne_10m_rivers_lake_centerlines.json'))
for f in R['features']:
    if f['properties'].get('name') in('Hong','Da','Ca'):
        G=shape(f['geometry'])
        for g in getattr(G,'geoms',[G]):
            p=np.c_[np.array(g.coords)[:,:2],np.ones(len(g.coords))]@Mi;cv2.polylines(o,[p[:,:2].astype(np.int32)],0,(200,0,0),2)
for n,a,b in [('HoaLu',105.91,20.28),('TienDu',106.03,21.13),('SieuLoai',106.09,21.02),('DoDong',105.76,20.85),('DuongLam',105.47,21.15),('TayPL',105.86,20.93),('TeGiang',105.95,20.94),('BoHK',106.35,20.45),('DangChau',106.06,20.65),('PhongChau',105.42,21.28),('HoiHo',105.12,21.42),('TamDai',105.59,21.23),('CoLoa',105.87,21.11),('BinhKieu',105.6,19.82),('Vinh',105.68,18.68)]:
    p=(np.array([a,b,1])@Mi)[:2].astype(int);cv2.circle(o,tuple(map(int,p)),4,(0,0,255),-1);cv2.putText(o,n,(int(p[0])+5,int(p[1])),0,.42,(0,0,200),1)
cv2.imwrite('reg.png',o);np.save('M.npy',M)
