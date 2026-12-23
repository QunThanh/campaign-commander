// Hình lính, thú, máy móc và bảng nâng cấp ROWS
/* ---------- 1. Hình lính, thú, máy móc (SVG 64×64, CL = màu áo theo phe) ---------- */
const SK='#d9a27a',IR='#8d979c',BR='#bf8536',WD='#8a5a33',CL='#CLOTH';
const ln=(d,c=INK,w=2)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const sh=(d,f,w=1.4)=>`<path d="${d}" fill="${f}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ci=(x,y,r,f,w=1.4)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${INK}" stroke-width="${w}"/>`;
const limb=(d,c,w=4.6)=>ln(d,INK,w+2.4)+ln(d,c,w);
const shadow=(x=32,y=59,r=17)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="2.6" fill="#0002"/>`;
const HAT={none:sh('M25 12c0-8 14-8 14 0l-3-3-8 0z','#2b211b'),
 feather:sh('M25 12c0-8 14-8 14 0z',WD)+ln('M27 7L22-1M31 5L30-3M35 5L39-3M38 8L45 2',INK,3.4)+ln('M27 7L22-1M31 5L30-3M35 5L39-3M38 8L45 2','#efe6cf',1.8),
 band:sh('M25 12c0-8 14-8 14 0z','#2b211b')+ln('M25 12h14',CL,2.6),
 helm:sh('M24 14c0-11 16-11 16 0l1 6h-3l-1-6H27l-1 6h-3z',IR)+ln('M32 5V0',RED,2.6),
 non:sh('M20 12L32 2l12 10z','#d8b364')+ln('M32 2v-3',RED,2.4),
 coi:sh('M22 12h20c-1-3-3-3-4-4-1-5-11-5-12 0-1 1-3 1-4 4z','#6f7a4a')};
function man(o){const p=o.pants||SK;return shadow()+limb('M29 39L25 57',p)+limb('M35 39L40 57',p)+(o.back||'')
 +limb('M26 25L20 34',o.sleeve||SK,3.6)
 +sh('M24 21q8-3 16 0l2 21q-10 3-20 0z',o.cloth||CL)+(o.armor||'')+ci(32,14,6.6,SK)+HAT[o.hat||'none']
 +`<circle cx="34.8" cy="14.5" r="1" fill="${INK}"/>`+(o.front||'')+limb(o.arm||'M38 25L45 31',o.sleeve||SK,3.6)+(o.over||'')}
const scale=ln('M24 27q8 3 16 0M23 32q9 3 18 0M23 37q9 3 18 0',INK,1.3)+ln('M28 22v19M32 23v19M36 22v19',INK,.9);
const spear=(c,l=0)=>ln(`M46 57L46 ${8-l}`,WD,2.6)+sh(`M46 ${-1-l}l3.4 9-3.4 3-3.4-3z`,c);
const shield=(c,r=9)=>ci(18,33,r,c,1.8)+ci(18,33,r*.4,BR);
const gun=(x=0)=>ln('M31 36L58 22',INK,3.6)+ln('M31 36L44 29',WD,2.8);
const horse=(c='#8b5a3a',arm='')=>shadow(32,59,22)+ln('M19 40l-4 9 2 9M44 39l5 8 0 10',INK,5.6)+ln('M19 40l-4 9 2 9M44 39l5 8 0 10','#5f3b25',3.2)
 +ln('M13 32c-6 2-7 9-6 15',INK,4)+sh('M12 34c0-6 6-9 13-8 7 1 11 0 15-3l6-11 2-5 3 5 8 6-1 5-7 0-4 9c0 7-4 11-9 12H22c-6 0-10-4-10-10z',c)
 +ln('M26 42l2 8-2 8M39 42l1 8-2 8',INK,5.6)+ln('M26 42l2 8-2 8M39 42l1 8-2 8',c,3.2)+ln('M46 9c-5 4-7 9-9 14',INK,3)+`<circle cx="51" cy="15" r="1" fill="${INK}"/>`+arm;
const rider=(hat,arm)=>`<g transform="translate(6 -8) scale(.8)">${sh('M24 21q8-3 16 0l1 19q-9 3-18 0z',CL)}${arm||''}${ci(32,14,6.6,SK)}${HAT[hat]}</g>`+limb('M32 24l4 12-2 6','#4a4038',3.2);
const eleph=(top='')=>shadow(32,59,24)+limb('M20 40v17','#6d747a',6.4)+limb('M41 40v17','#6d747a',6.4)+sh('M8 35c0-12 10-17 21-17 8 0 12 2 15 5 7 0 11 4 11 11 0 6 1 12 4 17l-4 2c-4-5-5-10-6-14-2 3-6 4-9 3v4H13c-4-3-5-7-5-11z','#8a939a')
 +limb('M14 42v15','#8a939a',6.6)+limb('M35 43v14','#8a939a',6.6)+sh('M41 24c-8 0-10 11-5 16 7-1 11-10 5-16z','#a3abb1')+ln('M49 39c3 4 7 4 10 2',INK,3.6)+ln('M49 39c3 4 7 4 10 2','#fff',1.8)+`<circle cx="48" cy="29" r="1.2" fill="${INK}"/>`+top;
const wheel=(x,y,r)=>ci(x,y,r,'#b98a57',2)+ln(`M${x-r} ${y}h${2*r}M${x} ${y-r}v${2*r}`,INK,1.4)+ci(x,y,r*.28,WD);
const waves=ln('M2 56q5-4 10 0t10 0 10 0 10 0 10 0 10 0','#3f9cc9',2.4);
const oars=(a,b,n)=>Array.from({length:n},(_,i)=>ln(`M${a+i*(b-a)/(n-1)} 45l-5 10`,WD,1.8)).join('');
const mini=(x,y,h='band')=>`<g transform="translate(${x} ${y}) scale(.42)">${sh('M24 21q8-3 16 0l2 21q-10 3-20 0z',CL,2.4)}${ci(32,14,6.6,SK,2.4)}${HAT[h]}</g>`;
const PLANE='M32 2c3 0 4 5 4 9v10l25 9v6l-25-4-1 17 9 6v4l-12-2-12 2v-4l9-6-1-17-25 4v-6l25-9V11c0-4 1-9 4-9z';
const ERA=['Đồ đá','Đồ đồng','Đồ sắt','Thế kỷ X','Thuốc súng','Cận đại'];
const ROWS=[['Bộ binh',[
 ['Rìu đá',man({cloth:WD,front:ln('M46 40L49 14',WD,3)+sh('M43 12l13-3 1 9-12 1z','#a8a49a')})],
 ['Giáo đồng',man({hat:'feather',front:spear(BR),over:shield('#c9964a',8)})],
 ['Kiếm sắt',man({hat:'band',pants:'#4a4038',front:sh('M44 33L54 7l3-1-1 4-9 25z','#c5cdd1')+ln('M42 30l8 4',INK,2.6),over:shield(WD,10)})],
 ['Giáo dài giáp trụ',man({hat:'helm',pants:'#4a4038',armor:scale,front:spear(IR,4),over:sh('M9 24q9-5 18 0v14q-3 8-9 11-6-3-9-11z',CL,1.8)+ci(18,34,3.4,BR)})],
 ['Hỏa mai',man({hat:'non',pants:'#4a4038',sleeve:CL,over:gun(),arm:'M38 25L45 29'})],
 ['Súng trường',man({hat:'coi',cloth:'#7c8653',sleeve:'#7c8653',pants:'#5e683d',armor:ln('M25 24l14 14M23 39h18',INK,1.8),over:gun()+ln('M58 22l5-2.6',IR,1.8),arm:'M38 25L45 29'})]]],
['Bắn xa',[
 ['Ném lao',man({cloth:WD,arm:'M38 25L45 16',front:ln('M28 21L58 9',WD,2.4)+sh('M58 9l-6-1 2 5z','#a8a49a')})],
 ['Cung',man({hat:'feather',arm:'M38 25L50 26',over:ln('M48 10q12 16 0 32',WD,3)+ln('M48 10L38 26 48 42',INK,1)+ln('M38 26h20',INK,1.6)+sh('M61 26l-5-2v4z',BR)})],
 ['Nỏ',man({hat:'band',pants:'#4a4038',over:ln('M34 30h24',WD,4)+ln('M52 18q8 12 0 24',INK,3)+ln('M52 18L42 30l10 12',INK,1),arm:'M38 25L44 31'})],
 ['Giường nỏ',shadow(32,59,24)+limb('M14 57L26 38M46 57L36 38',WD,3.4)+ln('M8 40L56 28',INK,7)+ln('M8 40L56 28',WD,4.4)+ln('M40 12Q60 30 48 52',INK,5)+ln('M40 12Q60 30 48 52','#b98a57',2.6)+ln('M40 12L22 36l26 16',INK,1.2)+sh('M64 26l-9-1 2 6z',IR)+mini(-4,22,'helm')],
 ['Hỏa hổ',man({hat:'non',pants:'#4a4038',sleeve:CL,over:ln('M30 36L50 26',INK,6)+ln('M30 36L50 26',BR,3.6)+sh('M50 26q5-9 13-10-3 4 0 6-5 0-4 4-5-2-9 0z','#f08a24')})],
 ['Súng máy',shadow(34,59,24)+limb('M30 44L18 57M34 44L46 57M34 44v13',INK,1.6)+sh('M22 36h20v8H22z','#5b6166')+ln('M42 39h20',INK,5)+ln('M43 39h18',IR,2)+sh('M28 44h7v8h-7z','#7c8653')+mini(-3,22,'coi')]]],
['Cơ động',[0,
 ['Voi',eleph(ln('M20 18q6-3 14 0',CL,3)+mini(12,-4,'feather'))],
 ['Kỵ binh nhẹ',horse()+rider('band')+ln('M36 26L62 8',WD,2.4)+sh('M64 6l-8 1 4 5z',IR)],
 ['Kỵ binh giáp',horse('#6b4630',sh('M13 30c6-5 14-3 25-4l5 12-8 8H18c-4-3-6-9-5-16z',CL)+ln('M16 34q12 4 25 0M17 40q10 3 22 0',INK,1.2))+rider('helm',scale)+ln('M34 28L63 8',WD,2.6)+sh('M65 5l-9 2 4 5z',IR)],
 ['Voi chiến mang súng',eleph(sh('M14 22h24l-2-13H16z',CL)+ln('M14 15h24',INK,1.4)+mini(8,-8,'non')+ln('M28 6L50 4',INK,4.4)+ln('M29 6L49 4',BR,2.2))],
 ['Xe tăng',shadow(32,58,28)+sh('M4 44h54l-5 13H11z','#4c5436')+[13,22,31,40,49].map(x=>ci(x,50,4.4,'#8b9560')).join('')+sh('M6 44l6-9h40l7 9z','#7c8653')+sh('M19 35l4-11h17l5 11z','#8b9560')+ln('M43 29h20',INK,5)+ln('M43 29h19','#8b9560',2.4)+sh('M27 24v-3h8v3z','#7c8653')]]],
['Công phá',[0,
 ['Thang tre',shadow()+ln('M20 58L36 4M32 60L48 6',INK,5)+ln('M20 58L36 4M32 60L48 6','#c9a24e',2.8)+[0,1,2,3,4,5].map(i=>ln(`M${22+i*2.6} ${50-i*8.6}l12 2`,INK,2.4)).join('')],
 ['Xe húc',shadow(32,59,26)+sh('M8 30L32 14l24 16v8H8z','#9a6b3e')+ln('M16 25v13M24 20v18M32 15v23M40 20v18M48 25v13',INK,1.2)+ln('M10 43h48',INK,8)+ln('M10 43h46',WD,5.4)+sh('M54 38h8l2 5-2 5h-8z',IR)+wheel(17,52,6.5)+wheel(45,52,6.5)],
 ['Máy bắn đá',shadow(32,59,27)+ln('M6 56h50',INK,7)+ln('M6 56h50',WD,4.4)+limb('M20 55L30 26 42 55',WD,3)+ln('M12 48L52 8',INK,6)+ln('M12 48L52 8','#b98a57',3.4)+sh('M5 42l13 13-8 4-9-9z','#77736a')+ln('M52 8q6 6 4 14',INK,1.4)+ci(56,25,4.4,'#a8a49a')],
 ['Thần công',shadow(32,59,25)+limb('M26 42L6 56',WD,4)+sh('M14 40L52 18l6 9-38 21q-8 1-6-8z',BR)+ln('M26 34l6 10M44 23l5 9',INK,2)+ci(13,45,3,BR)+wheel(32,47,11)],
 ['Lựu pháo',shadow(32,59,28)+limb('M28 46L3 57','#6f7a4a',3)+ln('M22 42L61 12',INK,6)+ln('M22 42L60 13','#8b9560',3.4)+sh('M56 11l5-4 4 6-5 4z','#5e683d')+sh('M24 48l4-25 10 0 3 25z','#7c8653')+wheel(33,48,9.5)]]],
['Thủy quân',[
 ['Bè tre',waves+[0,1,2,3].map(i=>ln(`M8 ${52-i*3}h46`,INK,4)+ln(`M8 ${52-i*3}h46`,'#c9a24e',2.4)).join('')+mini(18,20,'none')+ln('M42 54L38 14',WD,2.2)],
 ['Thuyền Đông Sơn',sh('M2 30c4 14 12 20 30 20s26-6 30-20c-5 8-9 11-14 11H16c-5 0-9-3-14-11z',BR)+[8,20,32].map(x=>mini(x,16,'feather')).join('')+sh('M8 42h48q-8 8-24 8T8 42z',BR)+oars(18,48,5)+waves],
 ['Thuyền chèo',sh('M4 38l8 13h40l8-14-10 4H14z',WD)+[8,20,32].map(x=>mini(x,16,'band')).join('')+sh('M8 42h48l-5 9H13z','#a56b3c')+oars(16,50,7)+waves],
 ['Lâu thuyền',sh('M3 36l9 16h40l9-18-9 6H14z',WD)+sh('M15 28h34v12H15z','#c9a24e')+sh('M12 28L20 20h25l8 8z',CL)+sh('M23 13h18v7H23z','#c9a24e')+sh('M20 13l6-6h12l6 6z',CL)+ln('M22 33h2M30 33h2M38 33h2',INK,4)+ln('M32 7V-1',INK,2)+sh('M32-2l11 3-11 4z',RED)+oars(17,49,6)+waves],
 ['Thuyền buồm pháo',ln('M22 40V4M42 40V8',INK,2.6)+sh('M8 34Q12 14 22 5q8 14 8 29z','#efe3c4')+sh('M31 34q5-14 11-25 8 12 11 25z','#efe3c4')+ln('M11 26h18M15 18h13M34 26h16M37 18h10',INK,1)+sh('M3 36l9 16h40l9-17-9 3H13z',WD)+[20,29,38,47].map(x=>`<circle cx="${x}" cy="45" r="1.9" fill="${INK}"/>`).join('')+waves],
 ['Tàu pháo',sh('M2 40h58l-6 13H10z','#77838b')+sh('M22 30h18v10H22z','#9aa6ad')+sh('M26 22h10v8H26z','#aeb8be')+ln('M31 22V8M26 12h10',INK,1.8)+ln('M14 36L2 31',INK,3)+sh('M11 40l2-6h7l1 6z','#9aa6ad')+sh('M44 40l1-6h6l2 6z','#9aa6ad')+ln('M50 35l10-4',INK,3)+waves]]],
['Trên không',[0,0,0,0,
 ['Khí cầu trinh sát',sh('M32 2c13 0 19 9 18 18-1 10-10 15-13 22H27c-3-7-12-12-13-22C13 11 19 2 32 2z','#e9d9b0')+ln('M32 2v40M25 4c-6 10-4 26 4 38M39 4c6 10 4 26-4 38',INK,1)+ln('M27 42l1 9M37 42l-1 9',INK,1.2)+sh('M26 51h12l-1 9H27z',WD)],
 ['Máy bay',sh(PLANE,CL)+ci(18,26,2.6,CL)+ci(46,26,2.6,CL)+ln('M14 21h8M42 21h8',INK,1.6)]]]];
