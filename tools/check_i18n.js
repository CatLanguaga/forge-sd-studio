// Lists the UI texts that static/i18n.js leaves untranslated (see README, Language).
// npm install --no-save acorn acorn-walk parse5 && node tools/check_i18n.js
const vm=require('vm');
const fs=require('fs'),acorn=require('acorn'),walk=require('acorn-walk'),p5=require('parse5');
const dir=require('path').join(__dirname,'..','static'); const out=new Map(); const add=(s,w)=>{s=s.replace(/\s+/g,' ').trim(); if(s&&/[A-Za-zÀ-ÿ]{2}/.test(s)&&!out.has(s))out.set(s,w)};
const ATTR=['title','placeholder','aria-label','alt','label'];
const html=(src,w)=>{const go=n=>{if(n.nodeName==='#text')add(n.value,w);if(n.nodeName==='script'||n.nodeName==='style'||n.nodeName==='#comment')return;(n.attrs||[]).forEach(a=>ATTR.includes(a.name)&&add(a.value,w));(n.childNodes||[]).forEach(go)};go(src.includes('<html')?p5.parse(src):p5.parseFragment(src))};
html(fs.readFileSync(dir+'/index.html','utf8'),'html');
for(const f of ['studio.js','couple.js']){const src=fs.readFileSync(dir+'/'+f,'utf8');const ast=acorn.parse(src,{ecmaVersion:'latest'});const seen=new Set();
 const flat=(n,o)=>{if(n.type==='BinaryExpression'&&n.operator==='+'){seen.add(n);flat(n.left,o);flat(n.right,o)}else if(n.type==='Literal'&&typeof n.value==='string'){seen.add(n);o.push(n.value)}else if(n.type==='TemplateLiteral'){seen.add(n);n.quasis.forEach((q,i)=>{o.push(q.value.cooked);if(i<n.expressions.length)o.push(null)})}else o.push(null)};
 walk.fullAncestor(ast,(n)=>{});
 const nodes=[];walk.full(ast,n=>nodes.push(n));nodes.sort((a,b)=>a.start-b.start||b.end-a.end);
 for(const n of nodes){if(seen.has(n))continue;if(!['BinaryExpression','Literal','TemplateLiteral'].includes(n.type))continue;if(n.type==='Literal'&&typeof n.value!=='string')continue;if(n.type==='BinaryExpression'&&n.operator!=='+')continue;
  const o=[];flat(n,o);if(!o.some(x=>x))continue;let i=0;const s=o.map(x=>x===null?`{${i++}}`:x).join('');const line=src.slice(0,n.start).split('\n').length;
  if(/<[a-z]/i.test(s))html(s,f+':'+line);else{ if(!/ /.test(s.trim())&&!/[áéíóúñ¿¡…]/i.test(s)&&!/^[A-ZÁÉÍÓÚ][a-zà-ÿ]+[.:]?$/.test(s.trim())&&!/^ /.test(s))continue; add(s,f+':'+line)}}}
let src=fs.readFileSync(dir+'/i18n.js','utf8');src=src.slice(0,src.indexOf("if (LANG === 'en') (function"));
const c={navigator:{language:'en'},localStorage:{getItem:()=>null},Object};vm.createContext(c);vm.runInContext(src+';this.tr=tr;this.EN=EN',c);
const seen=[...out.keys()];
for(const s of seen){const t=c.tr(s.replace(/\{(\d)\}/g,'7$1'));if(t===s.replace(/\{(\d)\}/g,'7$1')&&!/^[.#]|^\/|px|^[a-z0-9 -]+$/.test(s))console.log(out.get(s)+'|'+s)}
for(const k in c.EN){const t=c.tr(k.replace(/\{(\d)\}/g,'7$1'));if(c.tr(t)!==t)console.log('NOT IDEMPOTENT',k,'->',t,'->',c.tr(t))}
