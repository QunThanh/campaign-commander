// Đổi thời kỳ, chuyển tab, khởi động
/* ---------- 8. Điều khiển chung ---------- */
function setEra(e){era=e;act=ask=null;arm(g);save();store.set('era',e);$('eras').innerHTML=ERA.map((n,i)=>`<button data-e="${i}" aria-pressed="${i==e}">${n}</button>`).join('');ui();puts();sheet();redrawAll()}
redrawAll=()=>{mapV.draw();batV.draw()};
$('eras').onclick=e=>{const i=e.target.dataset.e;if(i!=null)setEra(+i)};
const show=()=>{const id=['ban-do','tran-dia','ky-hieu'].find(i=>'#'+i==location.hash)||'ban-do';document.querySelectorAll('.view').forEach(v=>v.classList.toggle('on',v.id==id));$('tabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',b.dataset.v==id));$(id).scrollTop=0;if(id=='tran-dia')puts();redrawAll()};
$('tabs').onclick=e=>{const v=e.target.dataset.v;if(v){location.hash=v;show()}};
addEventListener('hashchange',show);
setEra(era);show();
document.fonts?.ready.then(()=>{redrawAll();dA();dT();dW();dR()});
