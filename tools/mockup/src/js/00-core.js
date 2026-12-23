// Hằng số màu, font, lưu localStorage
const $=i=>document.getElementById(i),INK='#1b1a18',RED='#d0142c',BLUE='#1261b5',GRN='#23823a';
const FT='"Saira Condensed","Arial Narrow",sans-serif';
const store={get(k,d){try{return JSON.parse(localStorage.getItem('sq-'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('sq-'+k,JSON.stringify(v))}catch{}}};
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
