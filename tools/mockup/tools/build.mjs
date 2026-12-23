// Gộp mọi thứ thành một file dist/index.html để gửi hoặc đăng lên. Chạy: node tools/build.mjs
import {readFileSync as rd,mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url)),read=p=>rd(root+p,'utf8');
let html=read('index.html').replace(/<link rel="stylesheet" href="(src\/[^"]+)">/g,(_,p)=>`<style>\n${read(p)}</style>`);
html=html.replace(/<script src="([^":]+)"><\/script>/g,(_,p)=>`<script>\n${read(p)}</script>`);
mkdirSync(root+'dist',{recursive:true});writeFileSync(root+'dist/index.html',html);
console.log('dist/index.html',Math.round(html.length/1024)+' KB');
