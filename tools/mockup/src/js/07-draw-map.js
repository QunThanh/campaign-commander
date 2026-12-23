// Vẽ bản đồ: biên giới, lệnh, thẻ quân đoàn, khung nhìn bản đồ
/* --- Biên giới tỉnh vẽ thẳng bằng ký hiệu phòng thủ --- */
const area=q=>{let s=0;q.forEach((a,i)=>{const b=q[(i+1)%q.length];s+=a[0]*b[1]-b[0]*a[1]});return s/2};
const RING=PR.map(p=>{const R=p.d.split(/[MZ]+/).filter(Boolean).map(r=>r.split('L').map(q=>q.split(' ').map(Number))).sort((a,b)=>Math.abs(area(b))-Math.abs(area(a)));return R.filter(r=>Math.abs(area(r))>Math.abs(area(R[0]))*.25)});
const ASZ=RING.map(r=>Math.sqrt(Math.abs(area(r[0]))));
/* Trả về các nét: a = đường và răng, z = hào chữ chi, k = chông hoặc thép gai */
function wall(ring,s,o){const q=[...ring,ring[0]],W=walk(q),sg=area(ring)>0?1:-1,n=Math.max(8,Math.round(W.T/(s*.55)));let p=Array.from({length:n},(_,i)=>W.at(i*W.T/n).slice(0,2));
 for(let t=0;t<3;t++)p=p.map((a,i)=>{const b=p[(i+n-1)%n],c=p[(i+1)%n];return[(a[0]*2+b[0]+c[0])/4,(a[1]*2+b[1]+c[1])/4]});
 const nor=p.map((a,i)=>{const b=p[(i+n-2)%n],c=p[(i+2)%n],x=c[0]-b[0],y=c[1]-b[1],l=Math.hypot(x,y)||1;return[y/l*sg,-x/l*sg]}),at=(i,d)=>{i=(i+n)%n;return[p[i][0]+nor[i][0]*d,p[i][1]+nor[i][1]*d]};
 const A=new Path2D,Z=new Path2D,K=new Path2D,B=new Path2D,seg=(P,...v)=>v.forEach((a,i)=>i?P.lineTo(...a):P.moveTo(...a)),inn=-.45*s;
 if(o.hao){for(let i=0;i<=n;i+=2){const a=at(i,inn+(i/2%2?.3:-.3)*s);i?Z.lineTo(...a):Z.moveTo(...a)}Z.closePath()}
 if(o.def){if(!o.hao){for(let i=0;i<n;i++){const a=at(i,inn);i?A.lineTo(...a):A.moveTo(...a)}A.closePath()}
  for(let i=0;i<n;i+=2)seg(A,at(i,inn),at(i,inn+.5*s));
  const m=Math.max(3,Math.round(n/9));for(let j=0;j<m;j++){const i=Math.round(j*n/m)%n,c=at(i,inn-.75*s),t=Math.atan2(nor[i][1],nor[i][0]);B.moveTo(c[0]+Math.cos(t+1.35)*s*.72,c[1]+Math.sin(t+1.35)*s*.72);B.arc(c[0],c[1],s*.72,t+1.35,t-1.35,true)}}
 return{A,Z,K,B}}
function drawWall(x,w,s,c){x.save();x.lineJoin=x.lineCap='round';x.strokeStyle='#ffffffd0';x.lineWidth=s*.42;x.stroke(w.A);x.stroke(w.K);x.lineWidth=s*.62;x.stroke(w.Z);x.strokeStyle=c;x.lineWidth=s*.17;x.stroke(w.A);x.stroke(w.K);x.lineWidth=s*.36;x.stroke(w.Z);x.strokeStyle='#fff';x.lineWidth=s*.11;x.stroke(w.Z);x.strokeStyle=c;x.lineWidth=s*.24;x.stroke(w.B);x.restore()}
const WC=new Map;
function border(x,i,k){const L=has(i),o=own(i),hao=L.includes('hao'),def=mode=='play'&&(ours(o)||foe(o))&&guard(i).some(c=>c.ord?.t=='def'||c.ord?.t=='merge');if(!hao&&!def)return;
 const s0=Math.max(2,Math.min(5.4,8.5/k,ASZ[i]*.085)),s=Math.pow(1.18,Math.round(Math.log(s0)/Math.log(1.18))),key=[i,s.toFixed(2),hao,def].join();let w=WC.get(key);if(!w){if(WC.size>400)WC.clear();WC.set(key,w=RING[i].map(r=>wall(r,s,{hao,def})))}w.forEach(q=>drawWall(x,q,s,rc(o)))}

/* --- Máy tự vẽ lệnh --- */
const C=i=>[PR[i].x,PR[i].y];
const bmid=(i,j)=>{const W=walk(E[i][j]);return W.at(W.T/2)};
function flight(x,i,j,k,gr,col,hit){const a=C(i),b=C(j),m=[(a[0]+b[0])/2+(b[1]-a[1])*.18,(a[1]+b[1])/2-(b[0]-a[0])*.18],W=walk(curve([a,m,b])),s=Math.max(3,17/k),R=s*1.25;
 x.save();x.lineCap='round';for(const[h,w]of[['#fff',4.5],[col,2.2]]){x.strokeStyle=h;x.lineWidth=w/k;x.setLineDash([8/k,6/k]);poly(x,curve([a,m,b]));x.stroke()}x.setLineDash([]);
 if(hit){x.beginPath();for(let i=0;i<16;i++){const t=i*Math.PI/8,q=i%2?R*.5:R;x.lineTo(b[0]+Math.cos(t)*q,b[1]+Math.sin(t)*q)}x.closePath();x.fillStyle=col;x.fill();x.strokeStyle='#fff';x.lineWidth=1.6/k;x.stroke()}
 x.restore();const p=W.at(W.T*(hit?.62:.55)*gr);if(era>4)SY.plane(x,p,s,p[2]+Math.PI/2,col);else{const q=ROWS[5][1][4];put(x,'u5-4',q[1],col,p[0],p[1],s*2)}}
function order(x,c,k,gr){const o=c.ord;if(!o||!live(c))return;const col=rc(c.o);if(c.air){if(o.t=='strike')flight(x,c.at,o.to,k,gr,col,1);return}
 if(o.t=='def'||o.t=='merge'){if(!kin(own(c.at),c.o)){x.save();x.strokeStyle=col;x.lineWidth=2.4/k;x.setLineDash([7/k,5/k]);x.beginPath();x.ellipse(...C(c.at),30/k,19/k,0,0,7);x.stroke();x.restore()}return}
 const p=path(c,o.to);if(!p||p.length<2)return;const at=o.t=='atk',m=at?p.slice(0,-1):p,via=q=>q.flatMap((i,n)=>n?[bmid(q[n-1],i).slice(0,2),C(i)]:[C(i)]);
 if(m.length>1)march(x,via(m),Math.max(1.6,6.5/k),col,at?Math.min(1,gr*2):gr);
 if(at){const A=g.corps.filter(b=>b.ord?.t=='atk'&&b.ord.to==o.to&&ours(b.o)==ours(c.o)),main=A.every(b=>N(b)<=N(c)),u=p[p.length-2],a=C(u),e=bmid(u,o.to),b=C(o.to),f=.86,q=[a,e.slice(0,2),[e[0]+(b[0]-e[0])*f,e[1]+(b[1]-e[1])*f]],l=walk(q).T;
  arrow(x,q,Math.min(Math.max((5+N(c)/1000)*(main?1.25:.8),(main?22:15)/k),l*(main?.44:.3)),{c:col,g:m.length>1?Math.max(0,gr*2-1):gr,d:main?1:0})}}
/* Thẻ quân đoàn: hình lính cấp cao nhất, số hiệu và quân số */
function card(x,a,b,h,c,on){const col=rc(c.o),vis=sees(c),R=vis?rep(c):null,t=vis?fmt(N(c)):'? quân',f=h*.4;x.save();x.font=`700 ${f}px ${FT}`;const w=h+Math.max(x.measureText(t).width,h*.7)+h*.28,l=a-w/2,y=b-h;x.lineJoin='round';
 poly(x,[[a-5,b-1],[a,b+5],[a+5,b-1]]);x.fillStyle=col;x.fill();x.beginPath();x.roundRect(l,y,w,h,4);x.fillStyle=col;x.fill();x.strokeStyle=on?'#ffd84a':'#fff';x.lineWidth=on?4:1.6;x.stroke();if(on){x.strokeStyle=INK;x.lineWidth=1;x.strokeRect(l-2.5,y-2.5,w+5,h+5)}
 x.fillStyle='#fff';x.beginPath();x.roundRect(l+2,y+2,h-4,h-4,3);x.fill();if(R)put(x,'u'+R.r+'-'+R.e,R.svg,col,l+h/2,y+h*.59,h*.94);else{x.fillStyle=col;x.font=`700 ${h*.8}px ${FT}`;x.textAlign='center';x.textBaseline='middle';x.fillText('?',l+h/2,y+h*.54);x.font=`700 ${f}px ${FT}`}
 x.fillStyle='#fff';x.textAlign='left';x.textBaseline='middle';x.fillText((c.air?'PĐ':'QĐ')+c.no,l+h+h*.1,y+h*.29);x.fillText(t,l+h+h*.1,y+h*.73);x.restore();return{x:l,y,w,h}}

const mapV=View($('cMap'),{max:26,box:[-500,-150,1650,3150],min:v=>v.h/3520,home:v=>v.fit(...(v.w<600?[...LL(105.0,21.35),...LL(106.7,19.8)]:HOME)),
 tap([sx,sy],v){const w=v.wd(sx,sy),x=$('cMap').getContext('2d');x.save();x.setTransform(1,0,0,1,0,0);const p=PR.find(p=>x.isPointInPath(p.path,...w));x.restore();if(busy)return;
  if(mode=='play'){const h=hits.slice().reverse().find(h=>sx>h.x-3&&sx<h.x+h.w+3&&sy>h.y-3&&sy<h.y+h.h+6),hc=h&&g.corps.find(c=>c.id==h.id),c=P0();
   if(act=='merge'){const M=mates(c),b=hc&&M.includes(hc)?hc:p&&M.find(b=>b.at==p.i);if(b)join(c,b);return}
   const T=hc?PR[hc.at]:p;
   if(act&&T){if(targets(c,act).includes(T.i)){sel=T.i;const o=g.own[T.i];if(act=='atk'&&o!='-'&&!foe(o))ask=T.i;else if(act=='fly'||act=='rebase')fly(c,T.i,act=='rebase');else give(c,{t:act,to:T.i});ui();return}return}
   if(hc){sel=hc.at;pick=hc.id;act=ask=null;ui();return}
   if(p)pick=g.corps.filter(c=>mine(c)&&c.at==p.i&&live(c)).sort((a,b)=>!!a.air-!!b.air)[0]?.id??null}
  if(p){sel=p.i;ui()}},
 world(x,v){const k=v.k;
  x.fillStyle='#d7ebf3';x.fillRect(v.x,v.y,v.w/k,v.h/k);x.strokeStyle='#8fc3da';x.lineWidth=5/k;x.lineJoin='round';x.stroke(LAND);x.fillStyle='#eceae3';x.fill(LAND);for(const[a,c]of[[DLY,'#d9b0ac'],[NHAN,'#d0d09c'],[CHAM,'#efbdb0']]){x.fillStyle=c;x.fill(a);x.strokeStyle='#1b1a1866';x.lineWidth=1/k;x.stroke(a)}
  const by={};PR.forEach(p=>(by[own(p.i)]??=[]).push(p));
  for(const o in by){x.strokeStyle=INK;x.lineWidth=(o=='-'?1.2:3.4)/k;by[o].forEach(p=>x.stroke(p.path));x.fillStyle=o=='-'?'#f8f7f1':LORD[o][1];by[o].forEach(p=>x.fill(p.path))}
  x.strokeStyle='#1b1a1855';x.lineWidth=.8/k;x.setLineDash([4/k,3/k]);PR.forEach(p=>x.stroke(p.path));x.setLineDash([]);
  if(act){const c=P0(),T=c?targets(c,act):[],h=act=='atk'||act=='strike'?RED:BLUE;x.fillStyle=h+'50';T.forEach(i=>x.fill(PR[i].path));x.strokeStyle=h;x.lineWidth=2.6/k;T.forEach(i=>x.stroke(PR[i].path))}
  x.lineCap='round';for(const[r,w]of RIV){x.strokeStyle='#74b9d8';x.lineWidth=Math.max(w*Math.min(1.6,.5+k*.3)/k,w*.22);x.stroke(r)}
  x.strokeStyle='#6b675c';x.lineWidth=Math.min(.7,1.3/k);if(k>.9)for(const[a,b,t]of G.mt){const s=5+t;x.beginPath();x.moveTo(a-s,b+s*.45);x.lineTo(a-s*.1,b-s*.6);x.lineTo(a+s,b+s*.45);x.moveTo(a-s*.1,b-s*.6);x.lineTo(a+s*.2,b+s*.3);x.moveTo(a+s*.2,b-s*.35);x.lineTo(a+s*.5,b+s*.35);x.stroke()}
  if(cmp){x.lineJoin='round';x.strokeStyle='#fff';x.lineWidth=6/k;x.stroke(VNN);x.strokeStyle=VIO;x.lineWidth=2.8/k;x.setLineDash([9/k,5/k]);x.stroke(VNN);x.setLineDash([]);x.fillStyle='#5a2bb81c';x.fill(VNN)}
  x.fillStyle='#ffffff66';x.fill(PR[sel].path);x.strokeStyle=INK;x.lineWidth=2/k;x.stroke(PR[sel].path);
  if(k>.95)PR.forEach(p=>border(x,p.i,k));
  {const c=P0();if(mode=='play'&&c?.air&&live(c)){x.strokeStyle=BLUE;x.lineWidth=2/k;for(const j of nb(c.at).concat(c.at)){x.fillStyle='#ffffff55';x.fill(PR[j].path);x.stroke(PR[j].path)}const q=C(c.base),R=RANGE()/KM;x.beginPath();x.arc(q[0],q[1],R,0,7);x.fillStyle='#1261b514';x.fill();x.strokeStyle=BLUE;x.lineWidth=2.4/k;x.setLineDash([10/k,7/k]);x.stroke();x.setLineDash([])}}
  if(mode=='play'&&flies())for(const c of g.corps)if(c.air&&c.at!=c.base&&sees(c))flight(x,c.base,c.at,k,c.id==fresh&&!c.ord?grow:1,rc(c.o));
  if(mode=='play'){for(const c of g.corps)if(c.ord&&(mine(c)||pal(c.o)||busy&&sees(c)))order(x,c,k,busy||c.id==fresh?grow:1)}
  else for(const[pp,w,m]of arrows()){const q=pp.map(a=>typeof a=='string'?C(ix(a)):LL(...a)),e=q[q.length-1],d=q[q.length-2],l=Math.hypot(e[0]-d[0],e[1]-d[1]),f=Math.max(.5,1-5/l);q[q.length-1]=[d[0]+(e[0]-d[0])*f,d[1]+(e[1]-d[1])*f];arrow(x,q,w,{dash:m=='dash',g:grow})}},
 over(x,v){const k=v.k,box=[],near=k>3.4,ok=(a,b,w,h)=>{if(box.some(q=>Math.abs(q[0]-a)<(q[2]+w)/2&&Math.abs(q[1]-b)<(q[3]+h)/2))return 0;box.push([a,b,w,h]);return 1};
  const lab=(t,a,b,s,o)=>{x.font=`${o?.w||600} ${s}px ${FT}`;const w=x.measureText(t).width+4;if(ok(a,b,w,s*1.05))text(x,t,a,b,s,o)};
  hits=[];
  if(cmp)NOW.forEach(([n,a,b])=>{const[c,d]=v.sc(...LL(a,b));x.fillStyle=VIO;x.fillRect(c-4,d-4,8,8);x.strokeStyle='#fff';x.lineWidth=1.4;x.strokeRect(c-4,d-4,8,8);box.push([c,d,10,10]);const s=15;x.font=`700 ${s}px ${FT}`;const w=x.measureText(n).width+4;for(const[e,f]of[[w/2+8,0],[-w/2-8,0],[0,15],[0,-15]])if(ok(c+e,d+f,w,s)){text(x,n,c+e,d+f,s,{w:700,c:VIO});break}});
  PR.forEach(p=>{const[a,b]=v.sc(p.x,p.y),c=rc(own(p.i));if(k>1.1&&has(p.i).includes('thanh')){const s=r2(k),h=mode=='play'?wallHP(p.i):100;x.globalAlpha=h?1:.4;SY.fort(x,[a,b],s,era,c);x.globalAlpha=1;if(h<100){const w=Math.max(26,s*2.2),y=b+s*1.12+4;x.fillStyle='#fff';x.fillRect(a-w/2-1.5,y-1.5,w+3,8);x.fillStyle='#c9c6bc';x.fillRect(a-w/2,y,w,5);x.fillStyle=c;x.fillRect(a-w/2,y,w*h/100,5);if(!h)SY.fight(x,[a,b],s*.55,c);box.push([a,y+2,w+4,9])}box.push([a,b,s*2.2,s*2.2])}else if(S(p)){x.beginPath();x.arc(a,b,k<1.3?2.5:4,0,7);x.fillStyle=c;x.fill();x.strokeStyle='#fff';x.lineWidth=1.2;x.stroke();box.push([a,b,8,8])}
   if(near){const L=has(p.i).filter(q=>GL[q]&&(!sky(q)||flies())),s=Math.min(38,k*4.6);L.forEach((q,i)=>icon(x,q,a+(i-(L.length-1)/2)*(s+5),b+r2(k)*1.15+48+s/2,s))}});
  if(flies()&&k>1.3&&!near)PR.forEach(p=>{const L=has(p.i),[a,b]=v.sc(p.x,p.y),q=L.filter(sky),c=rc(own(p.i)),r=k>1.1&&L.includes('thanh')?r2(k):4;q.forEach((n,i)=>{const X=a+r+13+i*21,Y=b;if(n=='phao')SY.badge(x,[X,Y],9,'aa',c);else{x.save();x.translate(X,Y);x.rotate(-.5);x.fillStyle=c;x.fillRect(-9,-4.5,18,9);x.strokeStyle='#fff';x.lineWidth=1.6;x.strokeRect(-9,-4.5,18,9);x.setLineDash([4,3]);x.beginPath();x.moveTo(-7,0);x.lineTo(7,0);x.stroke();x.restore()}box.push([X,Y,20,20])})});
  if(mode=='play'){const at={},late=[];if(k>.75)for(const c of g.corps){if(!live(c))continue;const vis=rc(c.o)!=INK;if(!vis&&k<2.4&&c.id!=pick)continue;const n=at[c.at]=(at[c.at]??-1)+1,[a,b]=v.sc(...C(c.at)),on=c.id==pick,h=k<1.1?22:near?46:vis?33:27,up=(k>1.1&&has(c.at).includes('thanh')?r2(k)*1.1:2)+6;
     const q=card(x,a,b-up-n*(h+6),h,c,on);hits.push({id:c.id,...q});if(vis&&sees(c)){const s=strain(c);if(s){if(s.sg){x.strokeStyle=ours(c.o)?RED:BLUE;x.lineWidth=2.6;x.setLineDash([9,5]);x.beginPath();x.ellipse(a,b-up,q.w*.78,h*1.25,0,0,7);x.stroke();x.setLineDash([])}const T='−'+Math.round(s.p*100)+'%';x.font=`700 13px ${FT}`;const w=x.measureText(T).width+10,X=q.x+q.w-w/2+4,Y=q.y-8;x.beginPath();x.roundRect(X-w/2,Y-9,w,18,9);x.fillStyle='#fff';x.fill();x.strokeStyle=INK;x.lineWidth=1.8;if(s.iso)x.setLineDash([3,2]);x.stroke();x.setLineDash([]);text(x,T,X,Y+.5,13,{halo:0,w:700});}}box.push([a,q.y+h/2,q.w,h+6])}
   for(const c of g.corps)if(c.ord&&!c.air&&(c.ord.t=='atk'||c.ord.t=='move')&&(mine(c)||pal(c.o))){const q=plan(c);if(q&&(q.t>1||q.f))for(const s of q.stops){const[a,b]=v.sc(...C(s.i)),X=a-r2(k)-15,Y=b+3,o=rc(c.o);x.beginPath();x.arc(X,Y,10.5,0,7);x.fillStyle=s.hit?o:'#fff';x.fill();x.strokeStyle=s.hit?'#fff':o;x.lineWidth=2.4;x.stroke();text(x,s.t,X,Y+.8,15,{halo:0,c:s.hit?'#fff':o,w:700});if(s.hit)SY.fight(x,[X-19,Y],6,o);box.push([X,Y,22,22])}}
   for(const f of g.fights){const[a,b]=v.sc(...C(f.i));SY.fight(x,[a-r2(k)-14,b+4],8,rc(f.o))}}
  if(k>1.05)PR.filter(S).sort((a,b)=>(own(b.i)==g.you)-(own(a.i)==g.you)).forEach(p=>{const[a,b]=v.sc(p.x,p.y),o=own(p.i);if(o!=p[ver]&&!near){lab(p.n,a,b+(mode=='play'&&has(p.i).includes('thanh')&&wallHP(p.i)<100?29:20),13,{w:600,c:'#4a4740'});return}
    const t=o==p[ver]?LORD[o][0]:p.n,s=near?20:k>2.6?16:k>1.5?14:13;x.font=`700 ${s}px ${FT}`;const w=x.measureText(t).width+4,r=k>1.1?r2(k):4;for(const[dx,dy]of[[0,r+s*.75],[0,r+s*.75+11],[w/2+r+5,0],[-w/2-r-5,0],[0,-r-s*.8],[0,r+s*1.8]])if(ok(a+dx,b+dy,w,s)){text(x,t,a+dx,b+dy,s,{w:700});break}});
  if(k>2.6||near)PR.forEach(p=>{const[a,b]=v.sc(p.x,p.y);lab(p.n,a,b+(S(p)?(near?r2(k)+38:34):near?r2(k)+14:12),near?17:14,{w:600,c:'#4a4740'})});
  else PR.filter(p=>own(p.i)=='-').forEach(p=>{const[a,b]=v.sc(p.x,p.y);if(k>1.1)lab(p.n,a,b,13,{w:500,c:'#6b675c'})});
  const big=(t,q,c)=>lab(t,...v.sc(...LL(...q)),Math.max(14,Math.min(34,13+k*9)),{w:700,c,halo:'#fff8'});
  big('Đại Lý',[103.1,22.75],'#7c3a35');big('Nam Hán',[107.6,22.7],'#5f5f1c');big('Chiêm Thành',[108.1,14.9],'#96402c');big('Chân Lạp',[104.6,12.6],'#6b675c');lab('Vịnh Bắc Bộ',...v.sc(...LL(107.15,19.5)),Math.min(28,14+k*4),{w:500,c:'#3a86ab',halo:0});if(k<.7)lab('Biển Đông',...v.sc(...LL(110.6,14)),18,{w:500,c:'#3a86ab',halo:0});
  $('lod').textContent=cmp?'Nét tím: Việt Nam ngày nay':k<.95?'Zoom xa: màu lãnh thổ':near?'Zoom gần: ký hiệu công trình':'Zoom vừa: quân đoàn, biên giới phòng thủ'}
});
const r2=k=>Math.max(7,Math.min(30,k*3.2));
let fresh=0;
const HOME=[...LL(105.0,21.5),...LL(107.05,19.75)];
const [dx0,dy0]=LL(104.95,21.5),[dx1,dy1]=LL(106.75,19.95),DELTA=[dx0,dy0,dx1,dy1];
const goto=(p,a)=>{const n=RING[p.i].flat(),X=n.map(q=>q[0]),Y=n.map(q=>q[1]),m=6;mapV.fit(Math.min(...X)-m,Math.min(...Y)-m-2,Math.max(...X)+m,Math.max(...Y)+m,a)};
$('zAll').onclick=()=>cmp?mapV.fit(-60,-90,1420,3420,1):mapV.fit(250,0,1230,1150,1);$('zDelta').onclick=()=>mapV.fit(...DELTA,1);$('zIn').onclick=()=>goto(PR[sel],1);$('zp').onclick=()=>mapV.zoom(1.5);$('zm').onclick=()=>mapV.zoom(1/1.5);
$('cmp').onclick=()=>{cmp=!cmp;$('cmp').setAttribute('aria-pressed',cmp);if(cmp)mapV.fit(-60,-90,1420,3420,1);else mapV.fit(...HOME,1)};
const play=(ms,end)=>{if(calm){grow=1;mapV.draw();end&&end();return}const t0=performance.now();grow=0;const f=t=>{grow=Math.max(0,Math.min(1,(t-t0)/ms));mapV.draw();if(grow<1)requestAnimationFrame(f);else end&&end()};requestAnimationFrame(f)};
