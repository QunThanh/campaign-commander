// Màn hình Trận địa
/* ---------- 6. Trận địa ---------- */
let scene=0;
const blob=(x,cx,cy,r,q,ph)=>{x.beginPath();for(let i=0;i<=60;i++){const t=i/60*6.2832,R=r*(1+.13*Math.sin(t*3+ph)+.07*Math.sin(t*5+ph*2));x.lineTo(cx+Math.cos(t)*R*q,cy+Math.sin(t)*R)}x.stroke()};
const contour=(x,L)=>{x.strokeStyle='#c9a77c';x.lineWidth=1.1;for(const[a,b,r,q,n,p]of L)for(let i=1;i<=n;i++)blob(x,a,b,r*i/n,q,p+i*.12)};
const water=(x,p,w)=>{x.lineCap='round';x.lineJoin='round';poly(x,curve(p,80));x.strokeStyle='#4aa3cd';x.lineWidth=w+3;x.stroke();x.strokeStyle='#bfe1ef';x.lineWidth=w;x.stroke()};
const road=(x,p)=>{x.lineCap='butt';poly(x,curve(p,60));x.strokeStyle='#77736a';x.lineWidth=7;x.stroke();x.strokeStyle='#fff';x.lineWidth=4.4;x.stroke()};
const U=(x,r,e,a,b,w,c=BLUE)=>{const u=ROWS[r][1][e];if(u)put(x,'u'+r+'-'+e,u[1],c,a,b,w)};
/* Trận do lệnh của bạn sinh ra: hướng mũi tên lấy đúng hướng trên bản đồ */
const fightsNow=()=>[...new Set(g.corps.filter(c=>mine(c)&&c.ord?.t=='atk').map(c=>c.ord.to))].map(i=>({i,A:raid(i)}));
function auto(x,f){const L=g.built[f.i],o=g.own[f.i],D=guard(f.i),cx=500,cy=318,s=f.i,foeC=o=='-'?INK:RED,rx=212,ry=150;
 contour(x,[[150+s*37%120,120,140,1.3,5,s],[860,540-s*23%80,150,1.3,5,s*2],[880,110,110,1.2,4,s*3]]);
 const ringP=Array.from({length:40},(_,i)=>{const t=i/40*6.2832,q=1+.07*Math.sin(t*3+s)+.04*Math.sin(t*5+s*2);return[cx+Math.cos(t)*rx*q,cy+Math.sin(t)*ry*q]});
 poly(x,ringP);x.closePath();x.fillStyle=(LORD[o]?.[1]||'#eceae3')+'88';x.fill();x.strokeStyle=foeC;x.lineWidth=2;x.stroke();
 const op={hao:L.includes('hao'),def:D.length>0};if(op.hao||op.def)drawWall(x,wall(ringP,15,op),15,foeC);
 if(L.includes('thanh')){const h=wallHP(f.i);x.globalAlpha=h?1:.4;SY.fort(x,[cx,cy+18],38,era,foeC);x.globalAlpha=1;x.fillStyle='#fff';x.fillRect(cx-47,cy+61,94,11);x.fillStyle='#c9c6bc';x.fillRect(cx-45,cy+63,90,7);x.fillStyle=foeC;x.fillRect(cx-45,cy+63,h*.9,7)}
 const ang=[];f.A.slice().sort((a,b)=>N(b)-N(a)).forEach((c,i)=>{const a=C(lastStop(c,f.i)),b=C(f.i),col=rc(c.o);let t=Math.atan2(a[1]-b[1],a[0]-b[0]);while(ang.some(q=>Math.abs(Math.atan2(Math.sin(q-t),Math.cos(q-t)))<.62))t+=.65;ang.push(t);
  const P=(q,d=0)=>[cx+Math.cos(t+d)*q*1.38,cy+Math.sin(t+d)*q],far=296,near=128,w=(i?26:38)+N(c)/300;arrow(x,[P(far,.1),P((far+near)/2,.05),P(near)],w,{d:i?0:1,c:col});
  const e=P(far+4,.1),n=[-Math.sin(t)*46,Math.cos(t)*46];SY.start(x,[[e[0]-n[0],e[1]-n[1]],[e[0]+n[0],e[1]+n[1]]],13,col);
  const q=P(far*.88,.36);card(x,q[0],q[1]+10,44,c);text(x,(i?'Mũi thứ yếu':'Mũi chủ yếu')+(mine(c)?'':', '+nm(c.o)),q[0],q[1]+28,16)});
 D.forEach((c,i)=>card(x,cx+(i-(D.length-1)/2)*112,cy-30,40,c));text(x,PR[f.i].n.toLocaleUpperCase('vi'),cx,cy+88,24,{w:700})}
const SCN=[['Vây thành Đỗ Động','Bên tiến công đánh nghi binh ở cửa đông, dồn quân chính vào cửa nam, kỵ binh vòng phía tây chặn đường lui. Bên giữ dựa vào hào nước và lũy ngoài.',x=>{
  contour(x,[[120,110,150,1.4,5,1],[900,560,150,1.3,5,3]]);water(x,[[860,-400],[800,120],[850,260],[800,400],[700,520],[760,1000]],24);road(x,[[-400,470],[200,400],[380,330],[500,320]]);road(x,[[500,360],[520,480],[430,900]]);
  x.lineJoin='round';const R=(m,c,f,w)=>{x.beginPath();x.roundRect(500-m*1.25,300-m,m*2.5,m*2,m*.32);if(f){x.fillStyle=f;x.fill()}x.strokeStyle=c;x.lineWidth=w;x.stroke()};
  R(118,'#4aa3cd','#bfe1ef',2);R(102,RED,'#f3ead2',4);R(66,RED,'#ecdcb4',3);
  for(let i=0;i<22;i++){x.strokeStyle=RED;x.lineWidth=2.4;const a=380+i*11.4;x.beginPath();x.moveTo(a,198);x.lineTo(a,190);x.moveTo(a,402);x.lineTo(a,410);x.stroke()}
  SY.fort(x,[500,298],40,3,RED);U(x,0,3,424,300,40,RED);U(x,1,2,582,280,40,RED);U(x,0,3,455,374,40,RED);U(x,1,2,560,374,40,RED);
  SY.def(x,[[350,450],[430,462],[520,458]],13);SY.def(x,[[330,180],[318,250],[322,330]].reverse(),13);
  arrow(x,[[470,640],[490,560],[500,425]],64);arrow(x,[[300,620],[330,540],[415,425]],38);arrow(x,[[770,420],[730,340],[650,300]],40,{dash:1});arrow(x,[[60,560],[90,300],[210,130],[400,130],[470,178]],36);
  SY.start(x,[[400,612],[560,612]],15);U(x,0,3,560,580,54);U(x,0,3,596,592,54);U(x,2,3,56,470,64);U(x,2,2,120,520,58);U(x,3,3,640,560,66);U(x,3,3,250,540,60);U(x,4,3,790,470,66);U(x,1,3,350,585,50);
  x.save();pen(x,INK,1.6);x.setLineDash([7,6]);x.beginPath();x.moveTo(650,530);x.quadraticCurveTo(640,380,560,330);x.moveTo(262,512);x.quadraticCurveTo(290,360,400,320);x.stroke();x.restore();
  SY.oval(x,[130,560],34,2.4,1.5);SY.oval(x,[620,590],34,2.6,1.3);SY.flag(x,[186,540],15,'Kỵ 800',BLUE);SY.flag(x,[676,570],15,'Bộ 4.000',BLUE);SY.flag(x,[812,500],15,'Thủy 600',BLUE);SY.flag(x,[392,264],15,'Đỗ 5.000',RED);SY.supply(x,[[690,640],[800,600],[960,620]],9);
  text(x,'THÀNH ĐỖ ĐỘNG',592,162,24,{w:700});text(x,'Sông Nhuệ',878,190,20,{w:500,c:'#3a86ab'});text(x,'Mũi chính',430,540,17);text(x,'Nghi binh',752,392,17);text(x,'Vu hồi',228,112,17);text(x,'Hào nước',500,425,15,{c:'#3a86ab'});SY.hill(x,[120,100],16,'48');SY.hill(x,[905,560],16,'36')}],
 ['Cứ điểm trên đồi','Màn chơi thời cận đại. Bên tiến công đào giao thông hào lấn dần rồi đánh từ hướng đông. Bên giữ có lô cốt, dây thép gai, bãi mìn và máy bay tiếp tế.',x=>{
  contour(x,[[330,250,190,1.25,7,1],[230,450,130,1.2,5,2],[820,130,150,1.3,5,4],[860,540,140,1.3,5,.5]]);water(x,[[1500,300],[900,360],[760,330],[640,440],[560,520],[480,1000]],13);road(x,[[30,-400],[80,200],[60,420],[130,1000]]);
  SY.wire(x,[[330,92],[480,150],[530,270],[470,390],[340,430]],17);SY.ring(x,[330,250],52,2.6,1.9,-.25);SY.ring(x,[215,470],42,2.1,1.5,-.3);
  SY.bunker(x,[330,255],30);SY.bunker(x,[415,205],20);SY.bunker(x,[268,316],20);SY.bunker(x,[412,295],20);SY.bunker(x,[205,462],20);U(x,1,5,372,175,46);U(x,3,5,250,205,54);U(x,0,5,240,492,42);
  SY.trench(x,[[430,260],[470,300],[450,350]],14,RED);SY.trench(x,[[270,340],[245,385],[238,415]],14,RED);SY.mine(x,[[500,120],[560,200],[572,290]],17);SY.def(x,[[150,190],[180,130],[250,95]],15);
  SY.trench(x,[[960,250],[860,230],[760,250],[690,210],[610,240]],15);SY.trench(x,[[960,250],[880,320],[790,300],[700,360],[610,330]],15);SY.trench(x,[[690,210],[670,280],[700,360]],15);SY.trench(x,[[700,360],[680,450],[600,500],[500,500]],15);
  arrow(x,[[640,225],[560,215],[462,235]],50);arrow(x,[[640,335],[560,340],[440,315]],34);arrow(x,[[500,505],[420,520],[315,485]],36);arrow(x,[[690,60],[580,40],[460,60],[400,125]],30,{dash:1});SY.start(x,[[642,190],[642,360]],15);
  SY.badge(x,[790,170],21,'gun');SY.badge(x,[850,170],21,'mortar');SY.badge(x,[780,405],21,'aa');SY.badge(x,[930,430],21,'med');SY.hq(x,[900,90],22);U(x,3,5,735,130,60);U(x,0,5,668,300,50);U(x,0,5,625,420,46);U(x,2,5,590,560,66);SY.supply(x,[[985,560],[940,480],[960,400],[960,260]],9);
  SY.air(x,[[-30,560],[140,610],[330,600],[480,650]],22);SY.strip(x,[150,575],19);
  text(x,'ĐỒI A',330,122,26,{w:700});text(x,'ĐỒI B',215,382,22,{w:700});SY.hill(x,[820,130],16,'516');SY.hill(x,[862,545],16,'491');SY.flag(x,[650,190],15,'Tiểu đoàn 1',BLUE);SY.flag(x,[520,480],15,'Tiểu đoàn 2',BLUE);text(x,'Giao thông hào',850,282,16,{c:BLUE});text(x,'Bãi mìn',602,150,16);text(x,'Pháo binh',820,205,15);text(x,'Phòng không',780,440,15);text(x,'Quân y',930,465,15);text(x,'Sở chỉ huy',925,128,15);text(x,'Sân bay',230,565,15)}]];
const BB=[0,0,1000,640];
const batV=View($('cBat'),{max:5,box:BB,min:v=>Math.min(v.w/1000,v.h/640)*.7,home:v=>v.fit(...BB),
 world(x,v){x.fillStyle='#fbf8ef';x.fillRect(v.x,v.y,v.w/v.k,v.h/v.k);const F=fightsNow();if(scene<F.length)auto(x,F[scene]);else SCN[Math.min(1,scene-F.length)][2](x)}});
function puts(){const F=fightsNow(),n=F.length;if(scene>n+1)scene=0;const f=F[scene];
 $('scT').textContent=f?'Đánh '+PR[f.i].n:SCN[scene-n][0];
 $('scP').textContent=f?`${nm(g.own[f.i])} giữ. ${f.A.length} quân đoàn đánh vào${(j=>j.b?`, hiệp đồng +${Math.round(j.b*100)}% (quân từ ${j.p} tỉnh${j.a?', có máy bay':''})`:'')(joint(f.A,f.i))}. ${(q=>q[0].toLocaleUpperCase('vi')+q.slice(1))(rt(f.i))}.`:SCN[scene-n][1];
 $('scs').innerHTML=[...F.map(f=>'Trận '+PR[f.i].n),'Mẫu: thế kỷ X','Mẫu: cận đại'].map((t,i)=>`<button data-s="${i}" aria-pressed="${i==scene}">${t}</button>`).join('');batV.draw()}
$('scs').onclick=e=>{const s=e.target.dataset.s;if(s==null)return;scene=+s;puts();batV.fit(...BB)};
$('bFit').onclick=()=>batV.fit(...BB,1);$('bp').onclick=()=>batV.zoom(1.4);$('bm').onclick=()=>batV.zoom(1/1.4);
