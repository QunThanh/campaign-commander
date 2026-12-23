# Mã tham khảo, không cần chạy lại. Kết quả đã lưu ở ../regions.npz và ../M.npy.
# Muốn chạy: đặt ảnh lược đồ vào cùng thư mục với tên luoc-do.png, chạy trong thư mục này.
import cv2,numpy as np
from skimage.segmentation import watershed
from scipy import ndimage as nd
im=cv2.imread('luoc-do.png')[:,:,:3];print(im.shape)
b,g,r=[im[:,:,i].astype(int) for i in range(3)]
red=(r>110)&(g<95)&(b<95)&(r-g>60)
red=nd.binary_opening(red,np.ones((1,1)))
for p in [(300,900),(20,900),(60,60),(600,700),(450,700),(1100,100)]: print(p,im[p])
yel=(abs(r-255)<8)&(abs(g-232)<10)&(abs(b-160)<20)
# fill text/lines: majority filter
col=np.zeros(r.shape,int)
for i,(R,G,B) in enumerate([(255,232,160),(253,238,214),(255,199,232),(255,199,199),(100,180,255),(200,255,220)],1):
    col[(abs(r-R)<9)&(abs(g-G)<9)&(abs(b-B)<12)]=i
print(np.bincount(col.ravel()))
idx=nd.distance_transform_edt(col==0,return_distances=False,return_indices=True);full=col[idx[0],idx[1]]
full=nd.median_filter(full,9)
land=full==1
M=dict(kch=(300,300),kt=(190,420),nk=(450,290),ntt=(600,340),lk=(630,432),pbh=(775,455),ld=(580,560),ns=(505,505),tl=(610,640),dct=(310,600),dbl=(440,680),nxx=(440,820),nnk=(400,1010),n1=(400,90),n3=(480,1110),n4=(490,460),n5=(270,860),n6=(720,400),n7=(90,268))
mk=np.zeros(r.shape,int)
for i,(k,(x,y)) in enumerate(M.items(),1): cv2.circle(tmp:=np.zeros(r.shape,np.uint8),(x,y),7,1,-1); mk[tmp>0]=i
d=nd.distance_transform_edt(~red);h=-np.minimum(d,40)
L=watershed(h,mk,mask=land)
rng=np.random.RandomState(3);pal=np.vstack([[255,255,255],rng.randint(90,245,(30,3))]).astype(np.uint8)
o=pal[L];o[red]=0;o=(o*.6+im*.4).astype(np.uint8);cv2.imwrite('seg.png',o)
np.save('L.npy',L);np.save('full.npy',full)
