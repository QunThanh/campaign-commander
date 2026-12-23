// Luật chơi, tính trận, máy nghĩ (AI), hết lượt
/* --- Luật chơi --- */
const E=PR.map(()=>({}));G.adj.forEach(([i,j,p])=>{E[i][j]=p;E[j][i]=p});
const nb=i=>Object.keys(E[i]).map(Number),ix=n=>PR.findIndex(p=>p.n==n),fmt=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'.');
let ver=store.get('ver','o'),cmp=false,mode='play',step=3,grow=1;
const S=p=>ver=='o'?p.s1:p.s2;
const DEF=p=>p.n=='Hoa Lư'?['thanh','hao','trai','ren','kho','ruong','ben']:S(p)?['thanh','trai','ruong','cho',...(p[ver]=='dct'?['hao']:[])]:p[ver]!='-'?['ruong']:[];

/* Quân đoàn: u = danh sách {r: binh chủng, d: kém thời kỳ hiện tại mấy bậc, n: số quân} */
const N=c=>c.u.reduce((s,u)=>s+u.n,0);
const kind=u=>{const e=Math.max(0,era-u.d),r=ROWS[u.r][1][e]?u.r:0;return{r,e,row:ROWS[r][0],name:ROWS[r][1][e][0],svg:ROWS[r][1][e][1]}};
const RANK=[0,1,4,3,2,5];
const rep=c=>c.u.map(kind).sort((a,b)=>b.e-a.e||RANK[b.r]-RANK[a.r])[0];
const ATK=[1,.9,1.35,.8,.9,1.3],DFN=[1.1,1.3,.9,.6,.8,1];
const MIX=[[[0,0,.55],[1,1,.23],[2,0,.14],[3,1,.08]],[[0,0,.62],[1,0,.24],[3,0,.14]],[[0,1,.72],[1,0,.28]],[[0,0,.6],[1,0,.25],[2,1,.15]]];
const mix=(n,k)=>MIX[k%4].map(([r,d,f])=>({r,d,n:Math.round(n*f/10)*10}));
const hit=(c,f)=>{c.u.forEach(u=>u.n=Math.round(u.n*f));c.u=c.u.filter(u=>u.n>0)};
const add=(c,u)=>{const q=c.u.find(v=>v.r==u.r&&v.d==u.d);q?q.n+=u.n:c.u.push({...u})};
const freeNo=(o,air,G=g)=>{const u=G.corps.filter(c=>c.o==o&&!c.air==!air).map(c=>c.no);let n=1;while(u.includes(n))n++;return n};

function newGame(you='dbl',demo){const g={you,turn:1,own:PR.map(p=>p[ver]),built:PR.map(DEF),war:[],ally:you=='dbl'?['tl']:[],asked:{},corps:[],fights:[],log:[],hp:{},fix:{},id:0};
 let q=0;for(const L in LORD){const m=PR.filter(p=>p[ver]==L);if(!m.length)continue;const st=m.find(S)||m[0],far=m.filter(p=>p!=st).sort((a,b)=>Math.hypot(b.x-st.x,b.y-st.y)-Math.hypot(a.x-st.x,a.y-st.y));
  const at=[st,...(L=='dbl'?['Chu Diên','Trường Yên'].map(n=>PR[ix(n)]):far)].slice(0,L==you?3:m.length>2?2:1);q++;
  at.forEach((p,i)=>g.corps.push({id:++g.id,o:L,no:i+1,at:p.i,u:mix(i?3000:5000,L==you?i:q+i*2),ord:null}))}
 if(demo){g.war=['dct'];g.corps.find(c=>c.o=='dct'&&c.no==1).u=mix(1800,3);const c=g.corps.find(c=>c.o=='dbl'&&c.no==2);c.u=mix(4200,1);c.ord={t:'atk',to:ix('Đỗ Động')};g.corps.find(c=>c.o=='dbl'&&c.no==1).ord={t:'def'}}
 think(g);return g}
const own=i=>mode=='play'?g.own[i]:(p=>step==7||p[ver]!='-'&&STEP.slice(0,step).some(s=>s[2].includes(p[ver]))?'dbl':p[ver])(PR[i]);
const has=i=>mode=='play'?g.built[i]:DEF(PR[i]);
const arrows=()=>STEP[step][ver=='o'?3:4]||STEP[step][3];
const nm=o=>o=='-'?'hào trưởng địa phương':LORD[o][0],mine=c=>c.o==g.you,foe=o=>g.war.includes(o),pal=o=>g.ally.includes(o);
/* Màu ký hiệu theo quan hệ: ta xanh dương, đồng minh xanh lá, kẻ thù đỏ, nước khác đen */
const rc=o=>mode!='play'?(o=='dbl'?BLUE:INK):o==g.you?BLUE:pal(o)?GRN:foe(o)?RED:INK;
const ours=(o,G=g)=>o==G.you||G.ally.includes(o);
const guard=(i,G=g)=>G.corps.filter(c=>c.at==i&&kin(c.o,G.own[i],G)&&!c.air);
/* Phi đội: đóng ở sân bay, chỉ hoạt động trong tầm bay tính từ sân bay */
const KM=.5545,RANGE=()=>era>4?150:60,flies=()=>era>3,live=c=>!c.air||flies();
const ttl=c=>c.air?(era>4?'Phi đội ':'Đội khí cầu ')+c.no:'Quân đoàn '+c.no,cnt=c=>fmt(N(c))+(c.air?' chiếc':' quân');
const km=(i,j)=>Math.hypot(PR[i].x-PR[j].x,PR[i].y-PR[j].y)*KM,inR=(c,j)=>km(c.base,j)<=RANGE(),sky=b=>b=='bay'||b=='phao';
const kin=(a,o,G=g)=>a==o||ours(a,G)&&ours(o,G),hostile=(a,o,G=g)=>a!='-'&&o!='-'&&ours(a,G)!=ours(o,G)&&(G.war.includes(a)||G.war.includes(o));
/* Hành quân: đi qua đất mình, đồng minh, kẻ thù; không qua đất người ngoài. Đường ít tỉnh nhất, nếu bằng nhau thì né quân địch đã thấy và ưu tiên đất mình */
const most=c=>c.u.map(u=>({u,k:kind(u)})).reduce((s,q)=>{(s[q.k.r]??={r:q.k.r,n:0,k:q.k}).n+=q.u.n;return s},[]).filter(Boolean).sort((a,b)=>b.n-a.n||PACE[a.r]-PACE[b.r])[0];
/* Tốc độ theo binh chủng đông nhất: cơ động và thủy quân 2 tỉnh mỗi lượt, còn lại 1 */
const PACE=[1,1,2,1,2,2],speed=c=>PACE[most(c)?.r??0],pass=(a,o,G=g)=>kin(a,o,G)||hostile(a,o,G);
function reach(c,G=g){const D={[c.at]:0},V={},Q=new Set([c.at]),done=new Set;while(Q.size){let u=null;for(const i of Q)if(u==null||D[i]<D[u])u=i;Q.delete(u);done.add(u);if(u!=c.at&&!pass(G.own[u],c.o,G))continue;
  for(const j of nb(u)){if(done.has(j))continue;const w=D[u]+1+km(u,j)*1e-4+(kin(G.own[j],c.o,G)?0:.01)+(G===g&&G.corps.some(b=>!b.air&&b.at==j&&hostile(b.o,c.o,G)&&(!mine(c)||sees(b)))?.03:0);if(D[j]==null||w<D[j]){D[j]=w;V[j]=u;Q.add(j)}}}return{D,V}}
function path(c,to,G=g){const{D,V}=reach(c,G);if(D[to]==null)return null;const p=[to];while(p[0]!=c.at)p.unshift(V[p[0]]);return p}
/* Kế hoạch đi: nơi dừng từng lượt. Gặp quân địch dọc đường thì dừng lại đánh, thắng thì nghỉ thêm 1 lượt */
const foeAt=(c,i,G=g)=>G.corps.some(b=>!b.air&&b.at==i&&hostile(b.o,c.o,G));
function plan(c,G=g){const p=c.ord?.to!=null&&path(c,c.ord.to,G);if(!p)return null;const sp=speed(c),end=p.length-1,stops=[];let t=c.rest?1:0,i=0,f=0;if(!end)return{p,stops,t:t+1,f};while(i<end){t++;let hit=0;for(let s=0;s<sp&&i<end&&!hit;s++){i++;if(i<end&&foeAt(c,p[i],G))hit=1}stops.push({i:p[i],t,hit});if(hit){t++;f++}}return{p,stops,t,f}}
const eta=(c,G=g)=>plan(c,G)?.t??1;
const lastStop=(c,i,G=g)=>{if(c.ord?.t!='atk'||c.ord.to!=i)return c.at;const p=path(c,i,G);return p?.length>1?p[p.length-2]:c.at};
/* Tiếp tế: vùng đất nối liền với căn cứ (tính cả đất đồng minh) */
function supply(o,G=g){const st=PR.find(p=>S(p)&&p[ver]==o&&G.own[p.i]==o)?.i,F=s=>{const q=new Set([s]);for(const u of q)for(const j of nb(u))if(kin(G.own[j],o,G))q.add(j);return q};if(st!=null)return F(st);let b=new Set;G.own.forEach((a,i)=>{if(a==o&&!b.has(i)){const f=F(i);if(f.size>b.size)b=f}});return b}
/* Hao quân: cô lập 4% lượt đầu, mỗi lượt thêm 2%, tối đa 12%; bị vây 3% cho mỗi tỉnh kề có quân địch, tối đa 12%; cộng lại tối đa 20%; có kho lương thì còn một nửa */
function strain(c,G=g){if(c.air||!(ours(c.o,G)||G.war.includes(c.o)))return null;const F=supply(c.o,G),iso=!F.has(c.at)&&(kin(G.own[c.at],c.o,G)||!nb(c.at).some(j=>F.has(j))),N1=nb(c.at),k=N1.filter(j=>G.corps.some(b=>!b.air&&b.at==j&&hostile(b.o,c.o,G))).length,sg=k>=2&&k*2>=N1.length;if(!iso&&!sg)return null;
 const n=(c.iso||0)+1;let p=Math.min(.2,(iso?Math.min(.12,.02+.02*n):0)+(sg?Math.min(.12,.03*k):0));const kho=kin(G.own[c.at],c.o,G)&&G.built[c.at].includes('kho');if(kho)p/=2;return{iso,sg,k,n,p,kho}}
/* Tầm nhìn: đồng minh thấy hết; nước khác chỉ thấy khi giáp ranh và không có tường thành (hoặc có tháp canh). Phi đội ở đâu thì thấy tỉnh đó và các tỉnh kề */
const next=i=>nb(i).some(j=>g.own[j]==g.you),tower=i=>nb(i).some(j=>g.own[j]==g.you&&g.built[j].includes('thap'));
const scout=i=>flies()&&g.corps.some(c=>c.air&&mine(c)&&(c.at==i||nb(c.at).includes(i)));
const seen=i=>ours(g.own[i])||scout(i)||next(i)&&(!wallHP(i)||tower(i)),sees=c=>ours(c.o)||seen(c.at);
/* Tường thành có máu: 100 là nguyên vẹn, 0 là đổ. Tường càng yếu thì càng ít cộng phòng thủ, đổ rồi thì không che được quân */
const wallHP=(i,G=g)=>G.built[i].includes('thanh')?Math.round(G.hp[i]??100):0,fortK=(i,G=g)=>1+.35*wallHP(i,G)/100+(G.built[i].includes('hao')?.2:0);
const ram=(A,i)=>Math.max(6,Math.min(60,A.reduce((s,c)=>s+c.u.reduce((s,u)=>s+u.n*(1-.12*u.d)*(u.r==3?.03:u.r==2&&era>4?.012:.0035),0),0)));
/* Hiệp đồng: chỉ tính số HƯỚNG đánh. Nhiều quân đoàn từ cùng một tỉnh chỉ là 1 hướng (cần từ 1.000 quân); không kích tính thêm 1 hướng cho mỗi sân bay */
const joint=(A,i,G=g)=>{const o=A[0]?.o,p=new Set(A.filter(c=>N(c)>=1000).map(c=>lastStop(c,i,G))).size,a=o&&flies()?new Set([...G.corps.filter(c=>c.air&&c.ord?.t=='strike'&&c.ord.to==i&&kin(c.o,o,G)).map(c=>c.base),...(G.sk||[]).filter(s=>s.i==i&&kin(s.o,o,G)).map(s=>s.b)]).size:0;return{p,a,b:p?[0,0,.05,.15,.25,.35][Math.min(p+a,5)]:0}};
const bombed=(i,G=g)=>(G.bomb||[]).includes(i)||flies()&&G.corps.some(c=>c.air&&c.ord?.t=='strike'&&c.ord.to==i);
const cAtk=(c,i,G=g)=>c.u.reduce((s,u)=>s+u.n*(1-.12*u.d)*(u.r==3&&wallHP(i,G)?1.6:ATK[u.r]),0)*(G.built[c.at].includes('ngua')?1.1:1);
const cDef=c=>c.u.reduce((s,u)=>s+u.n*(1-.12*u.d)*DFN[u.r],0)*(c.ord?.t=='def'||c.ord?.t=='merge'?1.25:c.ord?.t=='atk'?.7:1);
const defPow=(i,G=g)=>((G.own[i]=='-'?1500:S(PR[i])&&PR[i][ver]==G.own[i]?2500:1000)+guard(i,G).reduce((s,c)=>s+cDef(c),0))*fortK(i,G)*(bombed(i,G)?.85:1);
const atkPow=(A,i,G=g)=>A.reduce((s,c)=>s+cAtk(c,i,G),0)*(1+joint(A,i,G).b);
const raid=(i,G=g)=>G.corps.filter(c=>c.ord?.t=='atk'&&c.ord.to==i&&ours(c.o,G));

/* Máy nghĩ: kẻ thù giữ căn cứ và cho quân đoàn phụ đi đánh; đồng minh đánh cùng bạn */
/* Từ thời thuốc súng, kẻ thù và đồng minh tự có sân bay, pháo phòng không và phi đội ở căn cứ */
function arm(G){if(!flies())return;for(const o of[...G.war,...G.ally]){const p=PR.find(p=>S(p)&&p[ver]==o&&G.own[p.i]==o);if(!p)continue;for(const b of['bay','phao'])if(!G.built[p.i].includes(b))G.built[p.i].push(b);if(!G.corps.some(c=>c.air&&c.o==o))G.corps.push({id:++G.id,o,no:1,at:p.i,base:p.i,out:0,air:1,u:[{r:5,d:0,n:8}],ord:null})}}
function wings(G){if(!flies())return;const us=o=>ours(o,G);for(const c of G.corps)if(c.air&&c.o!=G.you){c.ord=null;const T=PR.map(p=>p.i).filter(j=>G.own[j]!='-'&&us(G.own[j])!=us(c.o)&&(G.war.includes(G.own[j])||G.war.includes(c.o))&&km(c.base,j)<=RANGE());if(!T.length||Math.random()>.5)continue;
  if(era>4){const V=T.filter(j=>G.corps.some(b=>!b.air&&b.at==j&&b.o==G.own[j]));if(V.length)c.ord={t:'strike',to:V[Math.random()*V.length|0]}}else if(c.at==c.base)c.at=T[Math.random()*T.length|0]}}
function think(G){arm(G);wings(G);for(const c of G.corps)if(!c.air&&!c.ord?.lock&&c.o!=G.you&&!G.ally.includes(c.o)){c.ord=null;if(!G.war.includes(c.o))continue;const x=c.no>1&&G.corps.find(b=>!b.air&&ours(b.o,G)&&G.own[b.at]==c.o&&(b.at==c.at||nb(c.at).includes(b.at))&&cDef(b)<N(c));if(x){c.ord=x.at==c.at?{t:'def'}:{t:'move',to:x.at};continue}const t=nb(c.at).filter(j=>ours(G.own[j],G)).sort((a,b)=>defPow(a,G)-defPow(b,G))[0];c.ord=t!=null&&c.no>1&&cAtk(c,t,G)>defPow(t,G)*1.1&&Math.random()<.4?{t:'atk',to:t}:{t:'def'}}
 friends(G)}
function friends(G){for(const c of G.corps)if(!c.air&&!c.ord?.lock&&G.ally.includes(c.o)){c.ord=null;const T=nb(c.at).filter(j=>G.war.includes(G.own[j]));if(!T.length)continue;
  const j=T.find(j=>{const A=raid(j,G).filter(b=>eta(b,G)==1);return A.some(b=>b.o==G.you)&&atkPow([...A,c],j,G)>defPow(j,G)*.9})??(c.no>1?T.find(j=>cAtk(c,j,G)>defPow(j,G)*1.25):undefined);c.ord=j!=null?{t:'atk',to:j}:{t:'def'}}}
const mates=c=>g.corps.filter(b=>b!=c&&mine(b)&&b.at==c.at&&!b.air==!c.air&&b.ord?.t!='merge'&&!b.ord?.lock);
const targets=(c,t)=>t=='strike'?PR.map(p=>p.i).filter(j=>foe(g.own[j])&&inR(c,j)):t=='fly'?PR.map(p=>p.i).filter(j=>j!=c.at&&(ours(g.own[j])||foe(g.own[j])||g.own[j]=='-')&&inR(c,j)):t=='rebase'?PR.map(p=>p.i).filter(j=>j!=c.base&&g.own[j]==g.you&&g.built[j].includes('bay')&&inR(c,j)):t=='merge'?mates(c).map(b=>b.at):(D=>PR.map(p=>p.i).filter(j=>D[j]!=null&&(t=='atk'?!ours(g.own[j]):j!=c.at&&ours(g.own[j]))))(reach(c).D);
/* Chạm trán: hai bên thù địch dừng chân ở cùng một tỉnh. Bên thua phải lùi */
function clash(L){const G=g;for(const i of new Set(G.corps.filter(c=>!c.air).map(c=>c.at))){const H=G.corps.filter(c=>!c.air&&c.at==i&&!(c.ord?.t=='atk'&&c.hit&&c.ord.to==i)),A=H.filter(c=>hostile(c.o,G.own[i])),D=H.filter(c=>kin(c.o,G.own[i]));if(!A.length||!D.length)continue;
  const P=q=>q.reduce((s,c)=>s+cDef(c),0),a=P(A)*(.88+Math.random()*.24),d=P(D)*fortK(i,G),win=a>d,W=win?A:D,Z=win?D:A,k=Math.min(a,d)/Math.max(a,d);W.forEach(c=>hit(c,1-.3*k));const way=new Set(A.flatMap(c=>c.ord?.to!=null&&path(c,c.ord.to)||[]));if(win)A.forEach(c=>c.rest=1);const from=Z[0].o,mz=Z.filter(mine),mw=W.filter(mine);Z.forEach(c=>{hit(c,.4);c.ord=null;delete c.hit;const b=win?nb(i).filter(j=>kin(G.own[j],c.o)).sort((p,q)=>way.has(p)-way.has(q))[0]:c.prev!=null&&c.prev!=i?c.prev:nb(i).find(j=>kin(G.own[j],c.o));if(b==null)G.corps.splice(G.corps.indexOf(c),1);else c.at=b});G.fights.push({i,o:W[0].o});
  for(const c of mw)L.push(win?`${ttl(c)} đánh thắng quân ${nm(from)} chặn đường ở ${PR[i].n}, nghỉ 1 lượt để chỉnh đốn${c.ord?' rồi đi tiếp':''}.`:`${ttl(c)} chặn đứng quân ${nm(from)} ở ${PR[i].n}.`);for(const c of mz)L.push(`${ttl(c)} thua quân ${nm(W[0].o)} ở ${PR[i].n}, mất 60% quân${G.corps.includes(c)?` và lùi về ${PR[c.at].n}`:' rồi tan rã'}. Lệnh bị hủy.`)}}
function resolve(){const L=[],G=g;G.fights=[];const kill=c=>G.corps.splice(G.corps.indexOf(c),1);
 for(const c of G.corps)if(!c.air){c.hit=0;if(c.rest){c.rest=0;if(mine(c))L.push(`${ttl(c)} đã chỉnh đốn xong ở ${PR[c.at].n}.`);continue}if(c.ord?.t!='move'&&c.ord?.t!='atk')continue;const p=path(c,c.ord.to),at=c.ord.t=='atk';
  if(!p||!at&&!ours(G.own[c.ord.to])&&ours(c.o)||at&&kin(G.own[c.ord.to],c.o)){if(mine(c))L.push(`${ttl(c)} dừng lại: ${p?'mục tiêu đã đổi chủ':'không còn đường tới '+PR[c.ord.to].n}.`);c.ord=null;continue}
  c.prev=c.at;const end=p.length-1;if(at&&!end){c.hit=1;continue}for(let s=1;s<=speed(c)&&s<=end;s++){if(at&&s==end){c.hit=1;break}c.prev=c.at;c.at=p[s];if(foeAt(c,c.at))break}
  if(!at&&c.at==c.ord.to&&!foeAt(c,c.at))c.ord=null;
  if(mine(c)&&c.at!=p[0]&&!c.hit&&!foeAt(c,c.at)){const n=c.ord?eta(c):0;L.push(`${ttl(c)} hành quân tới ${PR[c.at].n}${n?`, còn ${n} lượt tới ${PR[c.ord.to].n}`:''}.`)}}
 G.bomb=[];G.sk=[];if(flies()){
  for(const c of G.corps.slice())if(c.air)for(const i of new Set([c.at,c.ord?.t=='strike'?c.ord.to:c.at])){if(!hostile(G.own[i],c.o)||!G.built[i].includes('phao')||!N(c))continue;const n=N(c),d=Math.min(n,Math.max(1,Math.round(n*((era>4?.25:.4)+Math.random()*.2))));c.u[0].n-=d;G.fights.push({i,o:G.own[i]});
   if(mine(c))L.push(`Pháo phòng không ở ${PR[i].n} bắn rơi ${d} chiếc của ${ttl(c)}${N(c)?'':', phi đội bị xóa sổ'}.`);else if(G.own[i]==G.you)L.push(`Pháo phòng không của bạn ở ${PR[i].n} bắn rơi ${d} chiếc của ${nm(c.o)}.`)}
  G.corps=G.corps.filter(c=>!c.air||N(c)>0);
  for(const c of G.corps)if(c.air&&c.ord?.t=='strike'){const i=c.ord.to;c.ord=null;if(!hostile(G.own[i],c.o))continue;const D=guard(i),n=N(c),tot=D.reduce((s,b)=>s+N(b),0),k=Math.min(.35,n*25/(tot||1)),vis=seen(i);D.forEach(b=>hit(b,1-k));G.bomb.push(i);G.sk.push({i,o:c.o,b:c.base});{const w=wallHP(i);if(w)G.hp[i]=Math.max(0,w-n)}G.fights.push({i,o:c.o});
   if(mine(c))L.push(`${ttl(c)} không kích ${PR[i].n}: ${!vis?'không rõ địch mất bao nhiêu':tot?`địch mất khoảng ${fmt(tot*k)} quân`:'không có quân đoàn nào ở đó'}.`);else if(G.own[i]==G.you)L.push(`${nm(c.o)} không kích ${PR[i].n}, bạn mất ${fmt(tot*k)} quân.`);else if(pal(c.o))L.push(`Đồng minh ${nm(c.o)} không kích ${PR[i].n}.`)}}
 clash(L);
 const siege=new Set,by={};for(const c of G.corps)if(c.ord?.t=='atk'&&c.hit)(by[c.ord.to]??=[]).push(c);
 for(const k in by){const i=+k,A=by[k].filter(c=>c.ord?.to==i&&G.corps.includes(c)&&G.own[i]!=c.o&&!(ours(c.o)&&ours(G.own[i])));if(!A.length)continue;A.sort((a,b)=>mine(b)-mine(a)||N(b)-N(a));
  const a=A[0].o,d=G.own[i],D=guard(i),J=joint(A,i),me=A.some(mine),pw=atkPow(A,i)*(.88+Math.random()*.24),dp=defPow(i),win=pw>dp,r=Math.min(1,win?dp/pw:pw/dp),sum=()=>A.filter(mine).reduce((s,c)=>s+N(c),0),was=sum();
  const fa=Math.min(.6,.25/Math.max(.1,r)),fd=Math.min(.4,.25*r);siege.add(i);const W0=wallHP(i);if(W0)G.hp[i]=Math.max(0,W0-ram(A,i)*(win?.6:1));const W1=wallHP(i),wt=W0?(W1?`, tường còn ${W1}/100`:', tường đã đổ'):'';A.forEach(c=>{hit(c,win?1-.35*r:1-fa);if(win)c.ord=null;else c.ord.lock=1});D.forEach(c=>hit(c,win?.5:1-fd));
  const lost=was-sum();G.fights.push({i,o:win?a:d});
  if(win){G.own[i]=a;D.forEach(c=>{const b=nb(i).find(j=>kin(G.own[j],c.o)&&!G.corps.some(q=>!q.air&&q.at==j&&hostile(q.o,c.o)))??nb(i).find(j=>kin(G.own[j],c.o));if(b==null||N(c)<400)kill(c);else{c.at=b;c.ord=null}});A.forEach(c=>{if(c.o==a)c.at=i});
   L.push(me?`Chiếm ${PR[i].n}${J.b?` (hiệp đồng +${Math.round(J.b*100)}%)`:''}, mất ${fmt(lost)} quân${wt}.`:ours(a)?`Đồng minh ${nm(a)} chiếm ${PR[i].n}.`:`${nm(a)} chiếm ${PR[i].n} của ${d==G.you?'bạn':'đồng minh '+nm(d)}.`);
   if(d!='-'&&S(PR[i])&&PR[i][ver]==d){G.own.forEach((o,j)=>{if(o==d)G.own[j]='-'});G.corps=G.corps.filter(c=>c.o!=d);G.war=G.war.filter(o=>o!=d);G.ally=G.ally.filter(o=>o!=d);if(d==G.you){G.over='lose';L.push('Bạn mất căn cứ. Ván chơi kết thúc.')}else L.push(`${nm(d)} mất căn cứ và tan rã.`)}
  }else L.push(me?`Đánh ${PR[i].n} chưa hạ được, mất ${fmt(lost)} quân${wt}.${A.some(c=>mine(c)&&N(c)>=300)?' Lượt sau đánh tiếp.':''}`:ours(a)?`Đồng minh ${nm(a)} đang đánh ${PR[i].n}.`:`Giữ được ${PR[i].n}, quân ${nm(a)} vẫn đang đánh${wt}.`)}
 for(const c of G.corps.slice())if(c.ord?.t=='merge'){const b=G.corps.find(b=>b.id==c.ord.to);if(b&&b.at==c.at&&G.own[b.at]==c.o&&G.corps.includes(c)&&G.own[c.at]==c.o){c.u.forEach(u=>add(b,u));kill(c);L.push(`${ttl(c)} đã gộp vào ${ttl(b)}, nay có ${cnt(b)}.`)}else c.ord=null}
 G.corps.forEach(c=>{if(c.ord?.m)delete c.ord.m;delete c.hit});
 for(const[c,s]of G.corps.map(c=>[c,strain(c)])){c.st=!!s;c.iso=s?.iso?(c.iso||0)+1:0;if(!s)continue;const n=N(c);hit(c,1-s.p);const w=s.iso&&s.sg?'bị cô lập và bao vây':s.iso?'bị cô lập':'bị bao vây';if(mine(c))L.push(`${ttl(c)} ${w} ở ${PR[c.at].n}, hao ${fmt(n-N(c))} quân${N(c)<300?' rồi tan rã':''}.`);else if(foe(c.o)&&sees(c))L.push(`${ttl(c)} của ${nm(c.o)} ${w}, hao ${fmt(n-N(c))} quân.`)}
 for(const c of G.corps)if(!c.air&&N(c)<300&&c.ord?.lock){if(mine(c))L.push(`${ttl(c)} đánh tới cùng ở ${PR[c.ord.to].n} và mất hết quân.`);else if(foe(c.o))L.push(`${ttl(c)} của ${nm(c.o)} đánh tới cùng ở ${PR[c.ord.to].n} và bị tiêu diệt.`)}
 G.bomb=[];G.sk=[];
 for(const c of G.corps.slice())if(c.air){if(G.own[c.base]!=c.o||!G.built[c.base].includes('bay')){const j=PR.map(p=>p.i).filter(j=>G.own[j]==c.o&&G.built[j].includes('bay')&&inR(c,j)).sort((a,b)=>km(c.base,a)-km(c.base,b))[0];if(j==null){kill(c);if(mine(c))L.push(`${ttl(c)} mất sân bay và không còn chỗ đáp.`);continue}c.base=c.at=j;c.out=0;if(mine(c))L.push(`${ttl(c)} mất sân bay, chuyển về ${PR[j].n}.`)}
  if(!flies())continue;if(kin(G.own[c.at],c.o))c.out=0;else if(++c.out>=2){c.at=c.base;c.out=0;if(mine(c))L.push(`${ttl(c)} đã về sân bay ${PR[c.base].n}, chờ lệnh.`)}}
 G.corps=G.corps.filter(c=>N(c)>=(c.air?1:300));
 for(const c of G.corps)if(c.air){const m=mine(c)?24:8;if(c.at==c.base&&N(c)<m)c.u[0].n=Math.min(m,N(c)+(mine(c)?3:1))}else if(G.own[c.at]==c.o&&!c.st&&!c.ord?.lock&&!siege.has(c.at)){const cap=ours(c.o)?9000:6000,n=N(c);if(n<cap){const m=c.u.reduce((a,b)=>b.n>a.n?b:a);add(c,{r:m.r,d:m.d,n:Math.round(Math.min(cap-n,(G.built[c.at].includes('trai')?500:200)*(mine(c)?1.2:.6)))})}}
 PR.forEach(({i})=>{if(G.built[i].includes('thanh')&&wallHP(i)<100&&!siege.has(i)&&(G.own[i]!=G.you||G.fix[i])){G.hp[i]=Math.min(100,wallHP(i)+25);if(G.hp[i]>=100){delete G.fix[i];delete G.hp[i];if(G.own[i]==G.you)L.push(`Tường thành ${PR[i].n} đã sửa xong.`)}}});
 G.turn++;const live=[...new Set(G.own)].filter(o=>o!='-');
 if(!G.over&&live.every(o=>ours(o))){G.over='win';L.push(G.ally.length?'Mọi kẻ thù đã dẹp xong, đồng minh về dưới cờ. Bạn thống nhất đất nước!':'Mọi sứ quân đã dẹp xong. Bạn thống nhất đất nước!')}
 else if(G.turn>4&&G.war.length<2&&Math.random()<.18){const n=live.filter(o=>!ours(o)&&!foe(o)&&G.own.some((p,i)=>p==o&&nb(i).some(j=>G.own[j]==G.you)));if(n.length){const o=n[Math.random()*n.length|0];G.war.push(o);L.push(`${nm(o)} tuyên chiến với bạn.`)}}
 G.log=L.length?L:['Không có trận nào.'];think(G)}

let g=store.get('game5',null);if(!g||g.own?.length!=PR.length)g=newGame('dbl',1);g.hp??={};g.fix??={};g.built=g.built.map(b=>b.filter(q=>q!='rao'));
for(const c of g.corps)if(c.air&&c.base==null){c.base=c.at;c.out=0;if(c.ord?.t=='recon'||c.ord?.t=='move')c.ord=null}
let sel=ix('Đỗ Động'),pick=g.corps.find(c=>c.o==g.you)?.id??null,act=null,ask=null,busy=false,hits=[];
const save=()=>store.set('game5',g),P0=()=>g.corps.find(c=>c.id==pick);
