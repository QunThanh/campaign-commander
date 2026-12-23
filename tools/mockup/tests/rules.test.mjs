// Mở game trong Chrome ẩn và kiểm tra các luật đã chốt. Chạy: npm test
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
const url=new URL('../index.html',import.meta.url).href;
const opt=process.env.CHROME?{executablePath:process.env.CHROME}:{};
const br=await chromium.launch(opt),pg=await br.newPage({viewport:{width:1240,height:780}});
const errs=[];pg.on('pageerror',e=>errs.push(e.message));
await pg.goto(url,{waitUntil:'domcontentloaded'});await pg.waitForTimeout(800);
const R=await pg.evaluate(()=>{
  const out=[],ok=(t,v,x='')=>out.push([t,!!v,x]);
  const setup=(war=['dct'],e=3)=>{setEra(e);ver='o';g=newGame('dbl');g.war=war;g.ally=[];g.corps=g.corps.filter(c=>c.o=='dbl'&&!c.air||c.o=='dct'&&!c.air);g.corps.forEach(c=>c.ord=null)};
  const q=(o,no)=>g.corps.find(c=>c.o==o&&c.no==no&&!c.air),men=(n,r=0)=>[{r,d:0,n}],at=ix;
  const DD=at('Đỗ Động'),CD=at('Chu Diên'),TY=at('Trường Yên');
  // hiệp đồng
  setup();q('dbl',1).at=CD;[1,2].forEach(n=>{q('dbl',n).u=men(3000);q('dbl',n).ord={t:'atk',to:DD}});
  ok('2 quân đoàn cùng tỉnh: không cộng',joint(raid(DD),DD).b==0);
  q('dbl',3).u=men(3000);q('dbl',3).ord={t:'atk',to:DD};ok('2 hướng: +5%',joint(raid(DD),DD).b==.05);
  setEra(5);g.corps.push({id:99,o:'dbl',no:1,at:CD,base:CD,out:0,air:1,u:[{r:5,d:0,n:12}],ord:{t:'strike',to:DD}});ok('thêm máy bay thành 3 hướng: +15%',joint(raid(DD),DD).b==.15);
  // tốc độ
  setup();q('dbl',2).u=men(2000);ok('bộ binh đi 1 tỉnh',speed(q('dbl',2))==1);q('dbl',2).u=[{r:2,d:0,n:700},{r:0,d:0,n:300}];ok('cơ động đi 2 tỉnh',speed(q('dbl',2))==2);
  // đường đi
  const c=q('dbl',1);c.ord={t:'atk',to:at('Đường Lâm')};const p=path(c,c.ord.to);ok('đường không qua đất người ngoài',p&&p.slice(1,-1).every(i=>pass(g.own[i],'dbl')),p?.map(i=>PR[i].n).join(' > '));
  ok('không có đường tới nơi bị người ngoài chặn',path(c,at('Phong Châu'))===null||path(c,at('Phong Châu')).slice(1,-1).every(i=>pass(g.own[i],'dbl')));
  // tầm nhìn
  setup();ok('có tường thành: không thấy',!seen(DD));g.built[CD].push('thap');ok('có tháp canh: thấy',seen(DD));g.built[CD].pop();g.hp[DD]=0;ok('tường đổ: thấy',seen(DD));
  // đánh tới cùng
  setup();q('dct',1).u=men(6000);const a=q('dbl',2);a.u=men(3000);a.ord={t:'atk',to:DD};resolve();ok('đánh chưa hạ: bị khóa lệnh',a.ord?.lock);ok('tường mất máu',wallHP(DD)<100,wallHP(DD));
  let n=0;while(g.corps.includes(a)&&a.ord?.lock&&n++<20)resolve();ok('kết thúc bằng thắng hoặc hết quân',n<20,n+' lượt');
  // gộp, tách
  setup();ok('khác tỉnh: không gộp được',mates(q('dbl',1)).length==0);q('dbl',1).at=CD;ok('cùng tỉnh: gộp được',mates(q('dbl',1)).length==1);
  pick=q('dbl',1).id;const t0=N(P0());doA('split');ok('tách đôi giữ nguyên tổng quân',g.corps.filter(c=>c.o=='dbl'&&c.at==CD&&c.no!=2).reduce((s,c)=>s+N(c),0)==t0);
  // cô lập
  setup();const iso=q('dbl',3);g.own[at('Vị Long')]='dbl';iso.at=at('Vị Long');ok('cô lập: hao quân',strain(iso)?.iso&&strain(iso).p==.04,strain(iso)?.p);
  // phi đội về sau 2 lượt
  setup(['dct'],5);g.corps.forEach(c=>c.ord=null);g.built[CD].push('bay');const f={id:98,o:'dbl',no:1,at:CD,base:CD,out:0,air:1,u:[{r:5,d:0,n:12}],ord:null};g.corps.push(f);fly(f,at('Quốc Oai'));resolve();const s1=f.at==at('Quốc Oai');resolve();ok('phi đội trên đất địch về sau 2 lượt',s1&&f.at==CD);
  // chạy dài không lỗi
  for(const e of[0,3,5])for(const you of['dbl','dct','lk']){setEra(e);g=newGame(you);for(let i=0;i<40&&!g.over;i++)resolve()}
  ok('chạy 9 ván, mỗi ván tới 40 lượt',g.corps.every(c=>Number.isFinite(N(c))));
  localStorage.clear();return out});
for(const v of['tran-dia','ky-hieu','ban-do']){await pg.click(`[data-v=${v}]`);await pg.waitForTimeout(150)}
await br.close();
let bad=0;for(const[t,v,x]of R){if(!v)bad++;console.log(v?'  đạt ':'  HỎNG',t,x===''?'':`(${x})`)}
for(const e of errs)console.log('  LỖI TRANG',e);
console.log(bad||errs.length?`${bad} luật hỏng, ${errs.length} lỗi trang`:`Tất cả ${R.length} kiểm tra đều đạt`);process.exit(bad||errs.length?1:0);
