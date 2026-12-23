// Sứ quân, tỉnh, sông, các bước lịch sử
/* ---------- 5. Bản đồ sứ quân ---------- */
const LORD={dbl:['Đinh Bộ Lĩnh','#f4cf52'],nxx:['Ngô Xương Xí','#a9cfa0'],tl:['Trần Lãm','#9fd3d3'],pbh:['Phạm Bạch Hổ','#f3b98c'],dct:['Đỗ Cảnh Thạc','#c3aede'],ns:['Nguyễn Siêu','#f0a3a0'],ld:['Lã Đường','#b9d98a'],lk:['Lý Khuê','#9fbfe8'],ntt:['Nguyễn Thủ Tiệp','#e3c49a'],nnk:['Ngô Nhật Khánh','#8fd0b2'],nk:['Nguyễn Khoan','#e8a9cf'],kch:['Kiều Công Hãn','#b3b8c9'],kt:['Kiều Thuận','#d6cc7c']};
const NOW=[['Hà Nội',105.85,21.03],['Hải Phòng',106.68,20.86],['Lào Cai',103.97,22.49],['Điện Biên',103.02,21.39],['Cao Bằng',106.26,22.67],['Lạng Sơn',106.76,21.85],['Hạ Long',107.08,20.95],['Ninh Bình',105.97,20.25],['Thanh Hóa',105.78,19.81],['Vinh',105.69,18.68],['Huế',107.59,16.46],['Đà Nẵng',108.2,16.05],['Quy Nhơn',109.22,13.78],['Đà Lạt',108.44,11.94],['TP. Hồ Chí Minh',106.7,10.78],['Cần Thơ',105.78,10.03],['Cà Mau',105.15,9.18]],
 PR=G.prov.map((p,i)=>({...p,i,path:new Path2D(p.d)})),_=0;
const LAND=new Path2D(G.land),DLY=new Path2D(G.dl),NHAN=new Path2D(G.nh),CHAM=new Path2D(G.ct),VNN=new Path2D(G.vn),CORE=new Path2D(G.core),VIO='#5a2bb8';
const LL=(a,b)=>[(a-102)*Math.cos(20.7*Math.PI/180)*200,(23.6-b)*200];
const RIV=[...G.riv.map(r=>[new Path2D(r.d),r.n=='Hong'?2.6:1.5]),...[
 [[105.66,21.10],[105.68,20.95],[105.71,20.76],[105.81,20.6],[105.93,20.45],[105.98,20.26],[106.1,20.06],[106.1,19.93]],
 [[105.87,21.08],[106,21.075],[106.15,21.08],[106.29,21.08],[106.33,20.93],[106.45,20.75],[106.62,20.62]],
 [[106.08,20.66],[106.2,20.68],[106.34,20.71],[106.46,20.74]],
 [[104.98,22.8],[105.03,22.4],[105.2,21.9],[105.23,21.6],[105.42,21.3]],
 [[103.6,21],[104.4,20.6],[105,20.35],[105.4,20.1],[105.7,19.93],[105.93,19.78]]].map(p=>{const c=curve(p.map(a=>LL(...a)));return[new Path2D('M'+c.map(a=>a.join(' ')).join('L')),1.5]})];
const STEP=[
 ['966: mười hai sứ quân','Nhà Ngô suy, các tướng và hào trưởng mỗi người giữ một vùng. Đinh Bộ Lĩnh dựng căn cứ ở Hoa Lư, dựa vào núi đá và sông.',[],[]],
 ['Liên kết với Trần Lãm','Đinh Bộ Lĩnh về với Trần Lãm ở Bố Hải Khẩu rồi nắm binh quyền, có thêm cửa biển và vựa lúa.',['tl'],[[['Hoa Lư',[106.1,20.42],'Bố Hải Khẩu'],9,'dash']]],
 ['Thu phục Phạm Bạch Hổ, Ngô Xương Xí','Phạm Bạch Hổ và Ngô Xương Xí về hàng. Hai cánh nam và đông được yên.',['pbh','nxx'],[[['Bố Hải Khẩu',[106.62,20.66],[107,20.8],'Vân Đồn'],10,'dash'],[['Hoa Lư',[105.72,20.05],'Bình Kiều'],11]],[[['Bố Hải Khẩu',[106.25,20.6],'Đằng Châu'],10],[['Hoa Lư',[105.72,20.05],'Bình Kiều'],11]]],
 ['Vây Đỗ Động Giang','Đỗ Cảnh Thạc có thành chắc, hào sâu. Mũi chính đi dọc sông Đáy, mũi phụ vòng phía tây chặn đường lui.',['dct'],[[['Hoa Lư',[105.86,20.55],'Đỗ Động'],15],[['Trường Yên',[105.46,20.66],[105.42,20.9],'Quốc Oai'],10],[['Chu Diên',[105.88,20.76],'Đỗ Động'],8,'dash']]],
 ['Đánh Tây Phù Liệt, Tế Giang','Hai cánh quân kẹp sông Hồng, đánh Nguyễn Siêu ở bờ tây và Lã Đường ở bờ đông.',['ns','ld'],[[['Chu Diên',[105.89,20.78],'Tây Phù Liệt'],9],[['Đằng Châu',[106.06,20.8],'Tế Giang'],11]]],
 ['Sang Siêu Loại, Tiên Du','Quân qua sông Đuống, đánh Lý Khuê và Nguyễn Thủ Tiệp.',['lk','ntt'],[[['Tế Giang',[106.05,20.94],'Siêu Loại'],9],[['Hồng Châu',[106.32,20.98],[106.24,21.14],'Tiên Du'],11]]],
 ['Dứt điểm vùng tây bắc','Quân đánh Nguyễn Khoan, Kiều Công Hãn, Kiều Thuận. Ngô Nhật Khánh về hàng.',['nk','kch','kt','nnk'],[[['Cổ Loa',[105.74,21.22],'Tam Đái'],10],[['Bình Kiều',[105.55,19.3],'Hoan Châu'],11,'dash'],[['Tam Đái',[105.5,21.34],'Phong Châu'],9],[['Quốc Oai',[105.3,21.15],'Hồi Hồ'],11]],[[['Cổ Loa',[105.74,21.22],'Tam Đái'],10],[['Quốc Oai',[105.52,21.06],'Đường Lâm'],8,'dash'],[['Tam Đái',[105.5,21.34],'Phong Châu'],9],[['Quốc Oai',[105.3,21.15],'Hồi Hồ'],11]]],
 ['968: thống nhất','Đinh Bộ Lĩnh lên ngôi, đặt quốc hiệu Đại Cồ Việt, đóng đô ở Hoa Lư.',[],[]]];
