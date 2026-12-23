// Khung nhìn canvas: zoom, kéo, bấm
/* ---------- 4. Khung nhìn zoom và kéo (dùng chung) ---------- */
let era=store.get('era',3);
function View(cv,o){const x=cv.getContext('2d'),v={k:1,x:0,y:0,w:0,h:0};let q=0;const pt=new Map;let moved=0,pinch=0;
 v.draw=()=>{if(!q){q=1;requestAnimationFrame(()=>{q=0;paint()})}};
 function paint(){if(!v.w)return;const r=devicePixelRatio||1;x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,v.w,v.h);x.setTransform(r*v.k,0,0,r*v.k,-v.x*v.k*r,-v.y*v.k*r);o.world(x,v);x.setTransform(r,0,0,r,0,0);o.over&&o.over(x,v)}
 v.sc=(a,b)=>[(a-v.x)*v.k,(b-v.y)*v.k];v.wd=(a,b)=>[a/v.k+v.x,b/v.k+v.y];
 v.zoom=(f,a=v.w/2,b=v.h/2)=>{const[p,q]=v.wd(a,b);v.k=Math.max(o.min(v),Math.min(o.max,v.k*f));v.x=p-a/v.k;v.y=q-b/v.k;lim();v.draw()};
 const lim=()=>{const[a,b,c,d]=o.box;v.x=Math.max(a-v.w/v.k/2,Math.min(c-v.w/v.k/2,v.x));v.y=Math.max(b-v.h/v.k/2,Math.min(d-v.h/v.k/2,v.y))};
 v.fit=(a,b,c,d,ani)=>{const k=Math.max(o.min(v),Math.min(o.max,Math.min(v.w/(c-a),v.h/(d-b)))),nx=(a+c)/2-v.w/k/2,ny=(b+d)/2-v.h/k/2;if(!ani||calm){v.k=k;v.x=nx;v.y=ny;v.draw();return}
  const k0=v.k,cx0=v.x+v.w/v.k/2,cy0=v.y+v.h/v.k/2,cx=(a+c)/2,cy=(b+d)/2,t0=performance.now();const st=t=>{let u=Math.max(0,Math.min(1,(t-t0)/650));u=u*u*(3-2*u);v.k=k0*Math.pow(k/k0,u);const f=Math.abs(k-k0)<1e-3?u:(1/k0-1/v.k)/(1/k0-1/k);v.x=cx0+(cx-cx0)*f-v.w/v.k/2;v.y=cy0+(cy-cy0)*f-v.h/v.k/2;v.draw();if(u<1)requestAnimationFrame(st)};requestAnimationFrame(st)};
 const pos=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
 cv.addEventListener('wheel',e=>{e.preventDefault();v.zoom(Math.exp(-e.deltaY*(e.deltaMode?.05:.0016)),...pos(e))},{passive:false});
 cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);pt.set(e.pointerId,pos(e));moved=0;if(pt.size==2){pinch=0;moved=99}});
 cv.addEventListener('pointermove',e=>{if(!pt.has(e.pointerId))return;const a=pt.get(e.pointerId),b=pos(e);pt.set(e.pointerId,b);moved+=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(pt.size==2){const[p,q]=[...pt.values()],d=Math.hypot(p[0]-q[0],p[1]-q[1]);if(pinch)v.zoom(d/pinch,(p[0]+q[0])/2,(p[1]+q[1])/2);pinch=d;return}
  if(moved>6){v.x-=(b[0]-a[0])/v.k;v.y-=(b[1]-a[1])/v.k;lim();v.draw()}});
 const up=e=>{if(pt.delete(e.pointerId)&&moved<7&&e.type=='pointerup'&&o.tap)o.tap(pos(e),v)};
 cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
 const ro=new ResizeObserver(()=>{const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;const first=!v.w,cx=v.x+v.w/v.k/2,cy=v.y+v.h/v.k/2;v.w=w;v.h=h;const r=devicePixelRatio||1;cv.width=w*r;cv.height=h*r;if(first)o.home(v);else{v.x=cx-w/v.k/2;v.y=cy-h/v.k/2}paint()});ro.observe(cv);
 return v}
