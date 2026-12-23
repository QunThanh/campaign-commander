// Mũi tên, ký hiệu trận địa, công sự, công trình
/* ---------- 3. Mũi tên và ký hiệu chiến dịch ---------- */
function curve(p,n=48){if(p.length<3){const[a,b]=[p[0],p[p.length-1]];return Array.from({length:n+1},(_,i)=>[a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n])}
 const o=[],q=[p[0],...p,p[p.length-1]],m=Math.ceil(n/(p.length-1));for(let i=1;i<q.length-2;i++)for(let j=0;j<m;j++){const t=j/m,f=k=>.5*(2*q[i][k]+(q[i+1][k]-q[i-1][k])*t+(2*q[i-1][k]-5*q[i][k]+4*q[i+1][k]-q[i+2][k])*t*t+(3*q[i][k]-q[i-1][k]-3*q[i+1][k]+q[i+2][k])*t*t*t);o.push([f(0),f(1)])}
 o.push(p[p.length-1]);return o}
function walk(c){const L=[0];for(let i=1;i<c.length;i++)L.push(L[i-1]+Math.hypot(c[i][0]-c[i-1][0],c[i][1]-c[i-1][1]));const T=L[L.length-1]||1;
 return{T,at(s){s=Math.max(0,Math.min(T,s));let i=1;while(i<L.length-1&&L[i]<s)i++;const u=(s-L[i-1])/((L[i]-L[i-1])||1),a=c[i-1],b=c[i],g=Math.atan2(b[1]-a[1],b[0]-a[0]);return[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,g]}}}
const poly=(x,p)=>{x.beginPath();p.forEach((a,i)=>i?x.lineTo(a[0],a[1]):x.moveTo(a[0],a[1]))};
function arrow(x,pts,w,o={}){const W=walk(curve(pts)),c=o.c||BLUE,T=W.T*(o.g??1);if(T<2)return;const hl=Math.min(w*1.05,T*.4),b=T-hl,l=[],r=[];
 for(let i=0;i<=30;i++){const s=b*i/30,[a,d,g]=W.at(s),h=w*(.62-.4*Math.pow(i/30,.7));l.push([a+Math.sin(g)*h,d-Math.cos(g)*h]);r.push([a-Math.sin(g)*h,d+Math.cos(g)*h])}
 const s=W.at(0),e=W.at(T),k=W.at(b);x.save();x.lineJoin='round';
 const gr=x.createLinearGradient(s[0],s[1],e[0],e[1]);const rgb=[1,3,5].map(i=>Math.min(255,parseInt(c.substr(i,2),16)*.75+64|0)).join();gr.addColorStop(0,`rgba(${rgb},.12)`);gr.addColorStop(1,`rgba(${rgb},.72)`);
 poly(x,[...l,...r.slice().reverse()]);x.fillStyle=o.hollow?'#fff9':gr;x.fill();
 x.strokeStyle=c;x.lineWidth=w*.075;if(o.dash)x.setLineDash([w*.28,w*.2]);poly(x,l);x.stroke();poly(x,r);x.stroke();x.setLineDash([]);
 const n=w*.52;poly(x,[[e[0],e[1]],[k[0]+Math.sin(k[2])*n,k[1]-Math.cos(k[2])*n],[k[0]+Math.cos(k[2])*hl*.22,k[1]+Math.sin(k[2])*hl*.22],[k[0]-Math.sin(k[2])*n,k[1]+Math.cos(k[2])*n]]);x.closePath();x.fillStyle=o.hollow?'#fff':c;x.fill();x.stroke();
 if(o.d!==0){const m=W.at(T*.42),q=w*.2;x.translate(m[0],m[1]);x.rotate(m[2]);poly(x,[[-q*1.5,0],[0,-q],[q*1.5,0],[0,q]]);x.closePath();x.fillStyle='#fff';x.fill();x.lineWidth*=.8;x.stroke()}x.restore()}
/* Đường hành quân: nét đứt đậm viền trắng, mũi nhỏ ở cuối */
function march(x,pts,w,c,g=1){const W=walk(curve(pts)),T=W.T*g;if(T<w)return;const q=Array.from({length:50},(_,i)=>W.at((T-w)*i/49));x.save();x.lineCap=x.lineJoin='round';poly(x,q);x.strokeStyle='#fff';x.lineWidth=w*.95;x.stroke();x.strokeStyle=c;x.lineWidth=w*.5;x.setLineDash([w*1.3,w*1.05]);x.stroke();x.setLineDash([]);const e=W.at(T);x.translate(e[0],e[1]);x.rotate(e[2]);poly(x,[[0,0],[-w*2,-w*1.15],[-w*1.5,0],[-w*2,w*1.15]]);x.closePath();x.fillStyle=c;x.fill();x.strokeStyle='#fff';x.lineWidth=w*.25;x.stroke();x.restore()}
function along(x,pts,step,f){const W=walk(curve(pts)),n=Math.max(1,Math.round(W.T/step));for(let i=0;i<n;i++){const[a,b,g]=W.at((i+.5)*W.T/n);x.save();x.translate(a,b);x.rotate(g);f(i,W.T/n);x.restore()}}
const pen=(x,c,w)=>{x.strokeStyle=c;x.fillStyle=c;x.lineWidth=w;x.lineCap='round';x.lineJoin='round'};
const SY={
 def(x,p,s,c=RED){x.save();pen(x,c,s*.16);poly(x,curve(p));x.stroke();along(x,p,s*1.15,()=>{x.beginPath();x.moveTo(0,0);x.lineTo(0,-s*.55);x.stroke()});along(x,p,s*4.6,()=>{x.beginPath();x.arc(0,-s*.1,s*.95,Math.PI*1.08,Math.PI*1.92);x.lineWidth=s*.24;x.stroke()});x.restore()},
 trench(x,p,s,c=BLUE){const W=walk(curve(p)),n=Math.max(2,Math.round(W.T/(s*1.1))),q=[];for(let i=0;i<=n;i++){const[a,b,g]=W.at(W.T*i/n),h=(i%2?1:-1)*s*.34*(i&&i<n?1:0);q.push([a+Math.sin(g)*h,b-Math.cos(g)*h])}x.save();pen(x,c,s*.3);poly(x,q);x.stroke();pen(x,'#fff',s*.1);x.stroke();x.restore()},
 wire(x,p,s,c=RED){x.save();pen(x,c,s*.1);poly(x,curve(p));x.stroke();along(x,p,s*.9,()=>{const q=s*.26;x.beginPath();x.moveTo(-q,-q);x.lineTo(q,q);x.moveTo(-q,q);x.lineTo(q,-q);x.stroke()});x.restore()},
 mine(x,p,s,c=RED){x.save();pen(x,c,s*.1);along(x,p,s*1.1,i=>{const y=(i%2?1:-1)*s*.42;x.beginPath();x.arc(0,y,s*.3,0,7);x.stroke();x.beginPath();x.arc(0,y,s*.1,0,7);x.fill()});x.restore()},
 supply(x,p,s,c=BLUE){x.save();pen(x,c,s*.2);x.setLineDash([s*.7,s*.5]);poly(x,curve(p));x.stroke();x.setLineDash([]);along(x,p,s*4,()=>{poly(x,[[s*.5,0],[-s*.4,-s*.45],[-s*.4,s*.45]]);x.closePath();x.fill()});x.restore()},
 start(x,p,s,c=BLUE){const W=walk(curve(p));x.save();pen(x,c,s*.22);poly(x,curve(p));x.stroke();for(const t of[0,W.T]){const[a,b,g]=W.at(t);x.save();x.translate(a,b);x.rotate(g+(t?0:Math.PI));x.beginPath();x.moveTo(0,0);x.lineTo(s*.7,-s*.6);x.moveTo(0,0);x.lineTo(s*.7,s*.6);x.stroke();x.restore()}x.restore()},
 oval(x,[a,b],s,rx=1.6,ry=1){x.save();pen(x,INK,s*.09);x.setLineDash([s*.42,s*.26]);x.beginPath();x.ellipse(a,b,s*rx,s*ry,0,0,7);x.stroke();x.restore()},
 flag(x,[a,b],s,t,c=INK){x.save();x.font=`700 ${s}px ${FT}`;const w=x.measureText(t).width+s*.9;x.strokeStyle=c;x.lineWidth=s*.11;x.beginPath();x.moveTo(a,b);x.lineTo(a,b-s*2.5);x.stroke();x.fillStyle=c;poly(x,[[a,b-s*2.5],[a+w,b-s*2.5],[a+w-s*.4,b-s*1.88],[a+w,b-s*1.26],[a,b-s*1.26]]);x.closePath();x.fill();x.fillStyle='#fff';x.textBaseline='middle';x.textAlign='left';x.fillText(t,a+s*.25,b-s*1.84);x.restore()},
 hill(x,[a,b],s,t){x.save();x.fillStyle=INK;poly(x,[[a,b-s*.6],[a+s*.55,b+s*.4],[a-s*.55,b+s*.4]]);x.closePath();x.fill();x.font=`600 ${s*1.05}px ${FT}`;x.textBaseline='middle';x.textAlign='left';x.fillText(t,a+s*.75,b);x.restore()},
 ring(x,[a,b],s,rx=2.2,ry=1.5,rot=0,c0=RED){x.save();x.translate(a,b);x.rotate(rot);pen(x,c0,s*.11);for(const k of[1,.82]){x.beginPath();x.ellipse(0,0,rx*s*k,ry*s*k,0,0,7);if(k==1){x.fillStyle='#fffb';x.fill()}x.stroke()}
  const n=Math.round((rx+ry)*8);for(let i=0;i<n;i++){const t=i/n*6.283,c=Math.cos(t),d=Math.sin(t);x.beginPath();x.moveTo(c*rx*s,d*ry*s);x.lineTo(c*(rx*s+s*.3),d*(ry*s+s*.3));x.stroke()}
  for(let i=0;i<8;i++){const t=i/8*6.283+.3;x.beginPath();x.arc(Math.cos(t)*rx*s*.62,Math.sin(t)*ry*s*.62,s*.14,0,7);x.stroke()}x.restore()},
 bunker(x,[a,b],s,c=RED){x.save();x.translate(a,b);pen(x,c,s*.12);x.fillStyle='#fff';x.beginPath();x.arc(0,0,s*.8,Math.PI,0);x.lineTo(s*.8,s*.45);x.lineTo(-s*.8,s*.45);x.closePath();x.fill();x.stroke();x.fillStyle=c;x.fillRect(-s*.45,-s*.18,s*.9,s*.24);x.restore()},
 badge(x,[a,b],s,k,c=BLUE){x.save();x.translate(a,b);pen(x,c,s*.12);x.beginPath();x.arc(0,0,s,0,7);x.fillStyle='#fff';x.fill();x.stroke();x.beginPath();x.arc(0,0,s*.8,0,7);x.lineWidth=s*.05;x.stroke();x.lineWidth=s*.13;x.beginPath();
  if(k=='gun'){x.moveTo(0,s*.5);x.lineTo(0,-s*.55);x.moveTo(-s*.3,-s*.1);x.lineTo(-s*.3,s*.4);x.moveTo(s*.3,-s*.1);x.lineTo(s*.3,s*.4);x.stroke()}
  if(k=='aa'){x.moveTo(-s*.45,s*.35);x.lineTo(s*.45,s*.35);x.moveTo(0,s*.35);x.lineTo(0,-s*.5);x.moveTo(-s*.28,-s*.2);x.lineTo(0,-s*.52);x.lineTo(s*.28,-s*.2);x.stroke()}
  if(k=='mortar'){x.arc(0,s*.2,s*.2,0,7);x.moveTo(0,0);x.lineTo(0,-s*.55);x.moveTo(-s*.22,-s*.32);x.lineTo(0,-s*.55);x.lineTo(s*.22,-s*.32);x.stroke()}
  if(k=='med'){x.moveTo(0,-s*.45);x.lineTo(0,s*.45);x.moveTo(-s*.45,0);x.lineTo(s*.45,0);x.lineWidth=s*.26;x.stroke()}x.restore()},
 hq(x,[a,b],s){x.save();x.strokeStyle=INK;x.lineWidth=s*.14;x.beginPath();x.moveTo(a,b+s);x.lineTo(a,b-s*1.1);x.stroke();x.fillStyle=BLUE;x.fillRect(a,b-s*1.1,s*1.7,s*1.1);x.fillStyle='#fff';x.beginPath();for(let i=0;i<10;i++){const t=i*Math.PI/5-Math.PI/2,r=i%2?s*.16:s*.4;x.lineTo(a+s*.85+Math.cos(t)*r,b-s*.55+Math.sin(t)*r)}x.fill();x.restore()},
 plane(x,[a,b],s,g=0,c=INK){x.save();x.translate(a,b);x.rotate(g);x.scale(s/32,s/32);x.translate(-32,-30);x.fillStyle=c;x.fill(PL);x.restore()},
 air(x,p,s,c=RED){const W=walk(curve(p));x.save();pen(x,c,s*.09);x.setLineDash([s*.6,s*.35]);poly(x,curve(p));x.stroke();x.restore();const m=W.at(W.T*.55);SY.plane(x,m,s*1.2,m[2]+Math.PI/2,c)},
 strip(x,[a,b],s){x.save();x.translate(a,b);x.rotate(-.2);x.fillStyle='#fff';pen(x,INK,s*.1);x.fillStyle='#fff';x.fillRect(-s*2.4,-s*.4,s*4.8,s*.8);x.strokeRect(-s*2.4,-s*.4,s*4.8,s*.8);x.setLineDash([s*.45,s*.35]);x.beginPath();x.moveTo(-s*2,0);x.lineTo(s*2,0);x.stroke();x.restore()}
};
const PL=new Path2D(PLANE);
function text(x,t,a,b,s,o={}){x.font=`${o.w||600} ${s}px ${FT}`;x.textAlign=o.al||'center';x.textBaseline='middle';x.lineJoin='round';if(o.halo!==0){x.strokeStyle=o.halo||'#fffd';x.lineWidth=s*.28;x.strokeText(t,a,b)}x.fillStyle=o.c||INK;x.fillText(t,a,b)}

/* Công sự và công trình: ký hiệu phẳng */
const FORT=[['Rào cọc','Cọc gỗ vót nhọn quanh làng'],['Lũy đất, hào nước','Lũy đắp nhiều vòng, hào ở ngoài'],['Thành đất, chòi canh','Bốn chòi ở bốn góc'],['Thành sứ quân','Tường có răng, cổng nam, hào ngoài'],['Thành góc nhọn','Hình sao chống đại bác'],['Cụm lô cốt','Vòng công sự, lô cốt, hào nối']];
SY.fort=(x,[a,b],s,e,c=INK)=>{if(e==5&&s<16){SY.bunker(x,[a,b+s*.15],s*1.05,c);return}x.save();x.translate(a,b);pen(x,c,s*.1);const sq=(r,f,col=c,w=s*.1)=>{x.beginPath();x.rect(-r,-r,2*r,2*r);if(f){x.fillStyle=f;x.fill()}x.strokeStyle=col;x.lineWidth=w;x.stroke()},ci=(r,f,col=c,w=s*.1)=>{x.beginPath();x.arc(0,0,r,0,7);if(f){x.fillStyle=f;x.fill()}x.strokeStyle=col;x.lineWidth=w;x.stroke()};
 if(e==0){ci(s*.78,'#fff');for(let i=0;i<16;i++){const t=i*Math.PI/8;x.beginPath();x.moveTo(Math.cos(t)*s*.78,Math.sin(t)*s*.78);x.lineTo(Math.cos(t)*s*1.05,Math.sin(t)*s*1.05);x.stroke()}}
 if(e==1){ci(s,'#e4e2da');ci(s*.76,'#fff');ci(s*.45)}
 if(e==2){sq(s*.76,'#fff');for(const p of[-1,1])for(const q of[-1,1]){x.fillStyle=c;x.fillRect(p*s*.76-s*.2,q*s*.76-s*.2,s*.4,s*.4)}}
 if(e==3){sq(s,'#e4e2da',c,s*.07);sq(s*.74,'#fff',c,s*.13);for(let i=-3;i<=3;i++)for(const[u,v,m,n]of[[i*s*.22,-s*.74,0,-1],[i*s*.22,s*.74,0,1],[-s*.74,i*s*.22,-1,0],[s*.74,i*s*.22,1,0]]){x.lineWidth=s*.07;x.beginPath();x.moveTo(u,v);x.lineTo(u+m*s*.14,v+n*s*.14);x.stroke()}x.fillStyle=c;x.fillRect(-s*.16,s*.58,s*.32,s*.32);sq(s*.28,0,c,s*.08)}
 if(e==4){x.beginPath();for(let i=0;i<10;i++){const t=i*Math.PI/5-Math.PI/2,r=i%2?s*.6:s*1.1;x.lineTo(Math.cos(t)*r,Math.sin(t)*r)}x.closePath();x.fillStyle='#fff';x.fill();x.stroke();ci(s*.26)}
 if(e==5){ci(s*.95,'#fff');for(let i=0;i<20;i++){const t=i*Math.PI/10;x.lineWidth=s*.07;x.beginPath();x.moveTo(Math.cos(t)*s*.95,Math.sin(t)*s*.95);x.lineTo(Math.cos(t)*s*1.12,Math.sin(t)*s*1.12);x.stroke()}for(const[u,v]of[[-.42,-.18],[.42,-.18],[0,.5]])SY.bunker(x,[u*s,v*s],s*.3,c)}
 x.restore()};
SY.fight=(x,[a,b],s,c=INK)=>{x.save();x.lineCap='round';for(const[k,w]of[['#fff',.5],[c,.24]]){x.strokeStyle=k;x.lineWidth=s*w;x.beginPath();x.moveTo(a-s*.7,b-s*.7);x.lineTo(a+s*.7,b+s*.7);x.moveTo(a+s*.7,b-s*.7);x.lineTo(a-s*.7,b+s*.7);x.stroke()}x.restore()};
const BLD=[['thanh','Thành lũy','+35% phòng thủ khi còn đủ máu, sửa được'],['hao','Hào','+20% phòng thủ, biên giới thành hào'],['trai','Trại lính','Hồi quân nhanh, lập quân đoàn'],['ngua','Chuồng ngựa','+10% sức tiến công, lập quân đoàn cơ động'],['ren','Lò rèn','Lên thời kỳ mới'],['kho','Kho lương','Quân bị vây, cô lập chỉ hao một nửa'],['ruong','Ruộng lúa','Tăng lương thực'],['cho','Chợ','Tăng thuế'],['ben','Bến thuyền','Đóng thuyền'],['thap','Tháp canh','Thấy quân sau tường thành ở tỉnh giáp ranh'],['bay','Sân bay','Đóng phi đội, từ thời thuốc súng'],['phao','Pháo phòng không','Bắn máy bay, khí cầu địch vào tỉnh']];
const GL={trai:'M3 19L12 5l9 14zM12 19v-6',ren:'M6 4h10v5H6zM11 9v11',cho:'M12 4a8 8 0 100 16 8 8 0 000-16zM9.5 9.5h5v5h-5z',kho:'M4 10l8-6 8 6v10H4zM9 20v-6h6v6',ngua:'M7 19v-8a5 5 0 0110 0v8M5 19h4M15 19h4',ben:'M12 7v13M12 3a2 2 0 100 4 2 2 0 000-4zM5 13c0 4 3 7 7 7s7-3 7-7M8 10h8',thap:'M8 21l2-11h4l2 11M6 21h12M7 10h10M8 10V5h8v5M8 5l4-2.5L16 5',phao:'M4 20h16M7 20l3-6h4l3 6M11 14L6 4M15 14L10 4',bay:'M9 3L5 21M15 3l4 18M12 4v3M12 10v3M12 16v4',ruong:'M12 21V6M12 10c-3 0-5-2-5-5M12 10c3 0 5-2 5-5M12 16c-3 0-5-2-5-5M12 16c3 0 5-2 5-5'};
for(const g in GL)GL[g]=new Path2D(GL[g]);
function icon(x,k,a,b,s,e=era){const h=s*.42;if(k=='thanh')SY.fort(x,[a,b],s*.4,e);else if(k=='hao')SY.trench(x,[[a-h,b+h*.35],[a,b-h*.25],[a+h,b+h*.25]],s*.2,INK);
 else{x.save();x.translate(a-s/2,b-s/2);x.fillStyle='#fff';x.strokeStyle=INK;x.lineWidth=s*.05;x.beginPath();x.roundRect(s*.06,s*.06,s*.88,s*.88,s*.14);x.fill();x.stroke();x.translate(s*.14,s*.14);x.scale(s*.03,s*.03);x.lineWidth=2;x.lineJoin=x.lineCap='round';x.stroke(GL[k]);x.restore()}}
