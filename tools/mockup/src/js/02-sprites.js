// Đưa SVG lên canvas
/* ---------- 2. Vẽ hình lính lên bản đồ ---------- */
const art=(s,c=BLUE)=>`<svg viewBox="-2 -5 70 70" aria-hidden="true">${s.replaceAll('#CLOTH',c)}</svg>`;
const cache={};
let redrawAll=()=>{};
function pic(key,s,c){const k=key+c;if(!cache[k]){const i=cache[k]=new Image;i.onload=()=>redrawAll();i.src='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="280" height="280" viewBox="-2 -5 70 70">${s.replaceAll('#CLOTH',c)}</svg>`)}return cache[k]}
function put(x,key,s,c,px,py,w){const i=pic(key,s,c);if(i.complete&&i.naturalWidth)x.drawImage(i,px-w/2,py-w*.62,w,w)}
