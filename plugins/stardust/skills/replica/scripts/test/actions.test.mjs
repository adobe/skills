#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * The action check on small made-up pages, in a real Chrome: every kind of action is used, a page that does the same has no problem,
 * and each fault is found by its name and nothing else is. No form leaves. Then the pure parts.
 *   node test/actions.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { beingDrawn, openBrowser, newContext } from '../../../stardust/scripts/browser.mjs';
import { watchScript } from '../actions-in-page.mjs';
import { actionsText, changes, useActions } from '../actions-use.mjs';
import { timerHoldScript } from '../stitch-shot.mjs';
import { bothSay, compareActions, headerOnce, livesOwn, nameOf, pairs, sayAction, tellNotes, withHeader, withoutHeader, UNUSED } from '../actions-compare.mjs';

const CSS = `body{margin:0;font:16px/24px sans-serif} header{height:80px;background:#eee;display:flex;gap:40px;padding-left:40px;align-items:center} ul{list-style:none;margin:0;padding:0}
  .panel{display:none;position:absolute;top:80px;left:0;width:600px;background:#fff;padding:20px;border:1px solid #333} .open>.panel,.hov:hover>.panel{display:block} main{padding:40px} .row{display:flex;gap:20px} .hide{display:none}
  .slides{width:400px;overflow:hidden} .track{display:flex;width:1200px} .track p{width:400px;margin:0} .drawer{position:fixed;inset:60px 0 0;background:#fff;overflow:auto} .drawer li{height:60px}`;
const links = (n, l) => l.map((t) => `<li><a href="/${n}/${t.toLowerCase().replace(/ /g, '-')}">${t}</a></li>`).join('');
const toggle = "const flip=(b,p,on)=>b.addEventListener('click',()=>{const o=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',o);on(o)});";
// one page per area; `f` = the fault built into it, or ''
const PAGES = {
  menu: (f) => `<header><a href="/">Home</a><div class="hov"><a href="/tours">Tours</a><ul class="panel" ${f === 'elsewhere' ? 'style="left:30px"' : ''}>${links('tours', f === 'link-missing' ? ['City walks', 'Boat trips'] : f === 'other' ? ['Opening hours', 'How to get here', 'Parking'] : ['City walks', 'Boat trips', 'Night tours'])}</ul></div>
    <div id="s"><button aria-expanded="false">Visit us</button><ul class="panel">${links('visit', ['Tickets', 'Opening hours'])}</ul></div><button id="lang">Language</button></header><main><h1>Menus</h1></main>
    <script>${toggle}const b=document.querySelector('#s button');flip(b,0,(o)=>document.querySelector('#s').classList.toggle('open',o));addEventListener('keydown',(e)=>{if(e.key==='Escape'){b.setAttribute('aria-expanded',false);document.querySelector('#s').classList.remove('open')}});
    const L=document.querySelector('#lang');const show=()=>{const d=document.createElement('div');d.className='panel';d.style.display='block';d.innerHTML='<p>Choose a language</p><a href="/de">German</a> <a href="/fr">French</a>';document.body.append(d);const off=()=>d.remove();${f === 'late-stays' ? '' : "addEventListener('keydown',(e)=>{if(e.key==='Escape')off()},{once:true});"}};
    L.addEventListener('click',()=>setTimeout(show,${f === 'late-stays' ? 1200 : 0}));</script>`,
  page: (f) => `<header><a href="/">Home</a></header><main><div class="row" role="tablist"><button role="tab">Summer</button><button role="tab">Winter</button></div><p id="t0">Warm days at the lake.</p><p id="t1" class="hide">Snow and a sauna.</p>
    <details><summary>When is it open?</summary><p>${f === 'answer' ? 'A family ticket costs forty euros.' : 'Every day from nine to five.'}</p></details><details><summary>What does it cost?</summary><p>A family ticket costs forty euros.</p></details>
    <div style="display:contents;overflow:hidden"><div class="slides"><div class="track"><p>First picture</p><p>Second picture</p><p>Third picture</p></div></div><button aria-label="Next">&gt;</button></div>
    <div class="row"><button class="f" data-k="sea">Only sea</button><button class="f" data-k="hill">Only hills</button></div><ul id="list"><li class="sea">Beach house</li><li class="hill">Mountain hut</li><li class="sea">Harbour flat</li><li class="hill">Forest lodge</li></ul>
    <button id="slow">Show prices</button><div id="prices"></div></main>
    <script>const q=(s)=>document.querySelector(s);const T=[...document.querySelectorAll('[role=tab]')];T.forEach((t,i)=>t.addEventListener('click',()=>{if(${f === 'tab'})return;q('#t0').classList.toggle('hide',i===1);q('#t1').classList.toggle('hide',i===0)}));
    if(${f === 'accordion'})document.querySelectorAll('summary')[1].addEventListener('click',(e)=>e.preventDefault());
    let n=0;q('[aria-label=Next]').addEventListener('click',()=>{if(${f === 'arrow'})return;n=(n+1)%3;q('.track').style.transform='translateX('+(-400*n)+'px)'});
    document.querySelectorAll('.f').forEach((b)=>b.addEventListener('click',()=>{if(${f === 'filter-dead'})return;const k=${f === 'filter-wrong'}?(b.dataset.k==='sea'?'hill':'sea'):b.dataset.k;document.querySelectorAll('#list li').forEach((l)=>{l.style.display=l.className===k?'':'none'})}));
    q('#slow').addEventListener('click',()=>setTimeout(()=>{q('#prices').innerHTML='<p>Adults twelve euros</p><p>Children free</p>'},1100));</script>`,
  phone: (f) => `<header><button aria-label="Menu" aria-expanded="false">=</button></header><main><h1>Phone</h1></main><nav class="drawer hide"></nav>
    <script>const D=document.querySelector('.drawer');const M={'':['Stay','Eat','See','Shop','News','Jobs','Help','Press','Shows','Kids','Maps','Travel'],Travel:['By train','By car'],'By car':['Car parks','Charging']};const P={Travel:'','By car':'Travel'};
    const draw=(k)=>{D.innerHTML='<ul>'+(k?'<li><button data-b>Back</button></li>':'')+M[k].map((x)=>'<li>'+(M[x]?'<button data-k="'+x+'">'+x+'</button>':'<a href="/'+(x==='Charging'&&${f === 'deep-link'}?'elsewhere':x.toLowerCase().replace(' ','-'))+'">'+x+'</a>')+'</li>').join('')+'</ul>';D.scrollTop=0;
      D.querySelectorAll('[data-k]').forEach((b)=>b.addEventListener('click',()=>{if(${f === 'level-dead'}&&b.dataset.k==='By car')return;draw(b.dataset.k)}));const b=D.querySelector('[data-b]');if(b)b.addEventListener('click',()=>draw(P[k]))};
    const B=document.querySelector('[aria-label=Menu]');B.addEventListener('click',()=>{const o=B.getAttribute('aria-expanded')!=='true';B.setAttribute('aria-expanded',o);D.classList.toggle('hide',!o);draw('')});</script>`,
  // a box whose sign is made again each time and that closes when an entry is chosen; a form with a list of its own to choose from
  box: () => `<header><a href="/">Home</a></header><main><h1>Box</h1><div id="box" style="position:fixed;left:20px;bottom:20px;width:300px;background:#fff"><ul class="hide">${[1, 2, 3].map((n) => `<li><a href="#p${n}">Part ${n}</a></li>`).join('')}</ul><button>On this page</button></div>
    <form action="/send?list"><button type="button" id="land">Country</button><div id="lands" class="hide">${Array.from({ length: 60 }, (_, n) => `<div style="cursor:pointer">Land ${n}</div>`).join('')}</div></form>${[1, 2, 3].map((n) => `<h2 id="p${n}" style="margin-top:900px">Text ${n}</h2>`).join('')}</main>
    <script>const U=document.querySelector('#box ul');const B=document.querySelector('#box button');const set=(o)=>{U.classList.toggle('hide',!o);const old=B.querySelector('svg');if(old)old.remove();B.insertAdjacentHTML('beforeend','<svg height="16" width="'+(o?12:16)+'"></svg>')};set(false);
    B.addEventListener('click',()=>set(U.classList.contains('hide')));U.addEventListener('click',(e)=>{e.preventDefault();set(false);const h=e.target.getAttribute('href');document.querySelector(h).scrollIntoView();history.replaceState(null,'',h)});document.querySelector('#land').addEventListener('click',()=>document.querySelector('#lands').classList.toggle('hide'));</script>`,
  // a box that shows only while a visitor is at one part of the page
  part: (f) => `<header><a href="/">Home</a></header><main><h1>Part</h1><div style="height:5000px"></div></main><div id="box" style="position:fixed;right:20px;bottom:20px;width:300px;background:#fff;visibility:hidden"><ul class="hide"><li>First part</li><li>Second part</li></ul><button>On this page</button></div>${f === 'covered' ? '<div class="veil" style="position:fixed;right:0;bottom:0;width:400px;height:300px;z-index:9"></div>' : ''}
    <script>const X=document.querySelector('#box');const at=()=>{X.style.visibility=scrollY>1000&&scrollY<3000?'visible':'hidden'};addEventListener('scroll',at);X.querySelector('button').addEventListener('click',()=>X.querySelector('ul').classList.toggle('hide'))</script>`,
  toc: (f) => `<header><a href="/">Home</a></header><main><ul>${Array.from({ length: 14 }, (_, n) => `<li><a href="#${f && n === 4 ? 'nowhere' : `c${f && n === 9 ? 2 : n}`}">Chapter ${n}</a></li>`).join('')}</ul>${Array.from({ length: 14 }, (_, n) => `<section id="c${n}" style="height:700px"><h2>About subject ${n}</h2><p>What there is to say about it.</p></section>`).join('')}</main>`,
  // a chapter that is opened from the contents first and then once more by a link in the text; on the live page (no fault) the two use two names of the same place
  twice: (f) => `<header><a href="/">Home</a></header><main><button id="b" aria-expanded="false">On this page</button><div id="d" class="hide"><p>Contents</p><a href="#prices">All prices</a></div><p><a id="t" href="#${f ? 'prices' : 'cost'}">What it costs</a></p>
    <div style="height:3000px"></div><section id="cost"><h2 id="prices">What it costs a year</h2><p>Forty euros.</p></section><div style="height:3000px"></div></main>
    <script>${toggle}flip(document.querySelector('#b'),0,(o)=>document.querySelector('#d').classList.toggle('hide',!o));if(${f === 'stuck'})document.querySelector('#t').addEventListener('click',(e)=>{e.preventDefault();history.pushState(null,'','#cost')});
    if(${f === 'short'})document.querySelector('#t').addEventListener('click',(e)=>{e.preventDefault();scrollTo(0,900)})</script>`,
  // scrolls in steps with short stops, as a smooth scroll looks on a busy machine
  roll: () => `<header><a href="/">Home</a></header><main><button>Down to the prices</button><div style="height:6000px"></div></main><script>document.querySelector('button').addEventListener('click',()=>{let n=0;const t=setInterval(()=>{scrollBy({top:100,behavior:'instant'});n+=1;if(n===10)clearInterval(t)},95)})</script>`,
  // a map in an open shadow root: it zooms and moves for a quarter of a second, a marker opens a card, and those that lie under another cannot be reached
  map: (f) => `<header><a href="/">Home</a></header><main><h1>Map</h1><x-map></x-map></main>
    <script>const M=document.querySelector('x-map').attachShadow({mode:'open'});const N=${f === 'many' ? 60 : 8};let z=1;let at=[0,0];
    M.innerHTML='<style>#v{position:relative;width:600px;height:500px;overflow:hidden}#w{position:absolute;inset:0;transition:transform .25s linear}#w button{position:absolute;width:24px;height:24px;padding:0;font-size:9px}#c{position:absolute;left:0;top:0}#c:empty{display:none}</style><div id="v"><div id="w"></div><div id="c"></div></div><button id="o">Zoom out</button>';
    const q=(s)=>M.querySelector(s);const set=()=>{q('#w').style.transform='translate('+at[0]+'px,'+at[1]+'px)';[...q('#w').children].forEach((b,i)=>{const x=i%8;const y=(i-x)/8;b.style.transition='transform .25s linear';b.style.transform='translate('+(60+x*(${f === 'many' ? '20' : '130'})/z)+'px,'+(60+y*30/z+x*20/z)+'px)'})};
    for(let i=0;i<N;i+=1){const b=document.createElement('button');b.textContent='P'+i;b.addEventListener('click',()=>{at=[at[0]-20-i,at[1]-10];set();q('#c').innerHTML='<p>Card of place '+(${f === 'card'}&&i===2?'nobody':i)+'</p>'});q('#w').append(b)}set();
    q('#o').addEventListener('click',()=>{if(${f === 'zoom'})return;z*=1.6;set()});</script>`,
  // a slider that is rolled sideways by itself: no attribute changes and no animation is listed
  // a strip that slides on; rare: this machine draws a picture every 220 ms only, and the strip stands still between two
  tray: (f) => `<header><a href="/">Home</a></header><main><div id="t" style="width:400px;overflow:hidden;display:flex">${['One', 'Two', 'Three'].map((t) => `<p style="flex:0 0 400px">${t}</p>`).join('')}</div><button>Onward</button></main><script>${f === 'rare' ? "window.requestAnimationFrame=(g)=>setTimeout(()=>g(performance.now()),220);const go=()=>{const t=document.querySelector('#t');let n=0;const step=()=>{n+=1;t.scrollLeft=40*n;if(n<10)requestAnimationFrame(step)};requestAnimationFrame(step)}" : "const go=()=>document.querySelector('#t').scrollBy({left:400,behavior:'smooth'})"};document.querySelector('button').addEventListener('click',go)</script>`,
  // a header that hides on the way down and slides back at the top: once it stands, nothing here moves by itself
  slides: () => `<header id="h" style="position:fixed;top:0;left:0;right:0;transition:transform .6s"><a href="/">Home</a> <span>Open today</span></header><main style="padding-top:90px"><h1>Slides</h1><button>More</button><p id="m" class="hide">More about it</p><div style="height:4000px"></div></main>
    <script>const H=document.querySelector('#h');let y=0;addEventListener('scroll',()=>{H.style.transform=scrollY>y||scrollY>50?'translateY(-100%)':'none';y=scrollY});document.querySelector('button').addEventListener('click',()=>document.querySelector('#m').classList.toggle('hide'))</script>`,
  // a line that changes by itself; one button only sets that line, another opens something; one is dead on ours
  scenes: (f) => `<header><a href="/">Home</a></header><main><h1>Scenes</h1><p id="s">Scene 0</p><button id="n">Next scene</button><button id="m">More</button><p id="p" class="hide">More about it</p></main>
    <script>let n=0;const S=document.querySelector('#s');const go=()=>{n+=1;S.textContent='Scene '+n};setInterval(go,250);document.querySelector('#n').addEventListener('click',go);document.querySelector('#m').addEventListener('click',()=>{if(${f === 'dead'})return;document.querySelector('#p').classList.toggle('hide')})</script>`,
  // a demo that starts again and again, three lines at a time and faster than a mouse arrives; it stops for nobody. In the header one button opens a panel, one does nothing, one is no use to it; in the demo itself
  // one opens a panel outside it after a while, one shows a line in it that never comes by itself. `f`: '' = the live page; still = the same page without the demo's play
  demo: (f) => `<style>#d{position:relative;width:500px;height:150px;background:#eef}#d p{margin:0}#far{transition:transform .8s linear}</style><header><button id="o" aria-expanded="false">Prices</button><button id="q">Quiet</button></header><main><h1>Demo</h1><div id="d"><button id="i">Show the bill</button><button id="t">Tip</button><div id="w"></div><p id="l"></p></div>
    <p id="p" class="hide" style="position:absolute;top:400px;left:40px">Twelve euros a month</p><p id="b" class="hide">The bill is ready</p><p id="far">A line below</p><div style="height:2400px"></div><button id="n">Next to nothing</button><button id="m">More</button><p id="r" class="hide">More about it</p></main>
    <script>const q=(s)=>document.querySelector(s);const W=['Basket','Address','Card','Done'];let n=0;if(${f !== 'still'})setInterval(()=>{n=(n+1)%4;q('#w').innerHTML=[1,2,3].map((k)=>'<p>'+W[n]+' step '+k+'</p>').join('')},280);
    q('#o').addEventListener('click',()=>{if(${f === 'dead'})return;const o=q('#p').classList.toggle('hide');q('#o').setAttribute('aria-expanded',!o)});q('#m').addEventListener('click',()=>{if(${f === 'dead'})return;q('#r').classList.toggle('hide')});
    q('#i').addEventListener('click',()=>setTimeout(()=>{q('#b').classList.remove('hide');q('#far').style.transform='translateX(120px)'},1200));q('#t').addEventListener('click',()=>{q('#l').textContent='Tips are welcome'});addEventListener('keydown',(e)=>{if(e.key==='Escape'){q('#b').classList.add('hide');q('#l').textContent='';q('#far').style.transform='none'}})</script>`,
  // a part whose words are made anew eight times a second: what stood there at the first look is gone at the second
  swift: () => `<header><button id="b">Say hello</button><p id="c">Nobody spoke</p></header><main><h1>Swift</h1><div id="d" style="width:500px;height:90px;background:#eef"></div><div style="height:1200px"></div></main>
    <script>const says = ['Red apples', 'Green pears', 'Blue plums', 'Ripe figs', 'Sweet dates', 'Dark grapes', 'Fresh limes']; let n = 0; const turn = () => { const p = document.createElement('p'); p.textContent = says[n % 7]; n += 1; document.getElementById('d').replaceChildren(p); }; turn(); setInterval(turn, 120); document.getElementById('b').onclick = () => { document.getElementById('c').textContent = 'Hello there'; };</script>`,
  // a demo in which a number runs up by itself. A press counts too: one button puts something into the basket beside it, one turns a page in the demo that never turns by itself, one only makes the running number larger. dead = ours, where none of them counts
  counts: (f) => `<style>#d{width:500px;height:150px;background:#eef}#d p{margin:0}</style><header><button id="a">Add one</button><p id="c">In the basket: 0</p></header><main><h1>Counts</h1><div id="d"><button id="t">Turn over</button><button id="s">Skip</button><p id="w">Order 1</p><p id="g">Page 1 of 5</p></div><div style="height:1200px"></div></main>
    <script>const q=(s)=>document.querySelector(s);let n=1;let c=0;let g=1;const on=${f !== 'dead'};setInterval(()=>{n+=1;q('#w').textContent='Order '+n},280);q('#a').onclick=()=>{if(on)q('#c').textContent='In the basket: '+(c+=1)};q('#t').onclick=()=>{if(on)q('#g').textContent='Page '+(g+=1)+' of 5'};q('#s').onclick=()=>{if(on)n+=100}</script>`,
  // a demo far down that plays only while it is in view; above it a button that leaves a line behind, beside it one that asks the server and shows what comes, and one that does nothing.
  // `f`: dead = ours, where nothing answers; start = it plays only once its own button was pressed, and then without end
  view: (f) => `<style>#d{width:500px;height:90px;background:#eef}#d p{margin:0}</style><header><a href="/">Home</a></header><main><h1>View</h1><button id="k">Keep a note</button><p id="z"></p><div style="height:1600px"></div>
    <p>${f === 'start' ? '<button id="g">Play the demo</button>' : '<button id="o">When does it come?</button> <button id="q">Quiet</button>'}</p><div id="d"><p>Ready</p></div><p id="a"></p><div style="height:900px"></div><button id="l">Further down</button><div style="height:900px"></div></main>
    <script>const q=(s)=>document.querySelector(s);const W=['Basket','Address','Card','Done'];let n=0;let t=null;const go=(on)=>{clearInterval(t);t=on?setInterval(()=>{n=(n+1)%4;q('#d').innerHTML='<p>'+W[n]+' step</p>'},280):null};const on=${f !== 'dead'};
    q('#k').onclick=()=>{q('#z').textContent='A note that stays'};if(${f === 'start'})q('#g').onclick=()=>go(true);else{new IntersectionObserver((l)=>go(l[0].isIntersecting)).observe(q('#d'));q('#o').onclick=async()=>{if(on)q('#a').textContent=await (await fetch('/slow.txt')).text()}}</script>`,
  // a demo at the top that is made anew, box and all, each time it has been out of view, in scenes that take turns; further down a button that says something, one that opens a box right over the place of the demo, one that does nothing. `f`: still = without the demo
  anew: (f) => `<style>#h{height:300px;padding-left:500px}.show{width:420px;height:220px;background:#eef;overflow:hidden}.line{margin:0}#x{position:absolute;left:560px;top:180px;width:200px;background:#fff}</style><header><a href="/">Home</a></header><main><h1>Anew</h1><div id="h"></div><p>Words between</p><div style="height:1500px"></div>
    <button id="s">Say it</button> <button id="n">Quiet</button><p id="a"></p><button id="o">Look closer</button><div id="x" class="hide"><p>A closer look</p></div><div style="height:1200px"></div></main>
    <script>const q=(s)=>document.querySelector(s);const S=[['Basket','Two shirts','Pay later'],['Address','Name of the street','Town'],['Card','Number of the card','Pay now']];let n=0;const box=()=>{q('#h').innerHTML='<div class="show"><div class="scene"></div></div>'};box();const draw=()=>{q('.scene').innerHTML=S[n%3].map((w,i)=>'<div class="line"><span>'+w+'</span></div>').join('')};draw();
    if(${f !== 'still'})setInterval(()=>{n+=1;draw()},700);let seen=true;new IntersectionObserver((l)=>{const on=l[0].isIntersecting;if(seen&&!on)${f === 'still' ? '{}' : 'box(),draw()'};seen=on}).observe(q('#h'));
    q('#s').onclick=()=>{q('#a').textContent=q('#a').textContent?'':'That was it'};q('#o').onclick=()=>q('#x').classList.toggle('hide');addEventListener('keydown',(e)=>{if(e.key==='Escape')q('#x').classList.add('hide')})</script>`,
  // a picture that sways without end, but only while it is in view: the button above it does nothing, another one pushes a line aside, slowly
  sways: () => `<header><a href="/">Home</a></header><main><h1>Sways</h1><div style="height:1600px"></div><p><button>Quiet</button> <button>Push</button></p><p id="l" style="width:200px;transition:transform 2.6s linear">A line</p><img id="i" alt="" width="60" height="60" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'/%3E"><div style="height:1200px"></div></main>
    <script>const I=document.querySelector('#i');let on=false;const go=()=>{if(!on)return;const x=30*Math.sin(performance.now()/700);I.style.transform='translate('+x+'px,'+x+'px)';requestAnimationFrame(go)};new IntersectionObserver((l)=>{on=l[0].isIntersecting;go()}).observe(I);
    document.querySelectorAll('button')[1].addEventListener('click',()=>{document.querySelector('#l').style.transform='translateX(300px)'})</script>`,
  // a picture at rest in view that a button sets going without end, by a script or by a style, beside one that sways by itself; or the button is dead
  starts: (f) => `<header><a href="/">Home</a></header><style>@keyframes s{50%{transform:translate(60px,60px)}}.on{animation:s 2.4s ease-in-out infinite}</style><main><h1>Starts</h1><div style="height:1600px"></div><p><button>Play</button> <button>Quiet</button></p>${['i', 'o'].map((n) => `<img id="${n}" alt="${n}" width="60" height="60" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'/%3E">`).join('<br>')}<div style="height:1200px"></div></main>
    <script>const [B]=document.querySelectorAll('button');const [I,O]=document.querySelectorAll('img');const sway=(e,going)=>{const from=performance.now();const go=()=>{if(!going())return;const x=30*Math.sin((performance.now()-from)/700);e.style.transform='translate('+x+'px,'+x+'px)';requestAnimationFrame(go)};go()};
    if(${/beside/.test(f)}){let on=false;new IntersectionObserver((l)=>{on=l[0].isIntersecting;if(on)sway(O,()=>on)}).observe(O)}
    if(${!/dead/.test(f)})B.addEventListener('click',()=>{if(${/style/.test(f)})I.classList.add('on');else sway(I,()=>true)},{once:true})</script>`,
  // a slider that turns by itself every three seconds, with arrows, beside ten buttons that do nothing at all
  turner: () => `<header><a href="/">Home</a></header><main><h1>Turner</h1><p id="s">Slide 0</p><button>Next slide</button>${Array.from({ length: 10 }, (_, n) => `<p><button>Dead ${'abcdefghij'[n]}</button></p>`).join('')}</main>
    <script>let n=0;const go=()=>{n=(n+1)%4;document.querySelector('#s').textContent='Slide '+n};setInterval(go,3000);document.querySelector('button').addEventListener('click',go)</script>`,
  // features that work with a timer of two seconds or more after a click: messages that go away, a menu that closes by itself, a count that runs.
  // `own`: the same built another way (a function for each message); `silent`: the second message never comes
  brief: (f) => `<header><a href="/">Home</a></header><main><h1>Brief</h1><p><button id="a">Save</button> <button id="b">Copy</button> <button id="c" aria-expanded="false">Tools</button> <button id="d">Start</button></p><p id="ma" class="hide">It is saved</p><p id="mb" class="hide">It is copied</p><ul id="mc" class="hide"><li><a href="/ruler">Ruler</a></li><li><a href="/scale">Scale</a></li></ul><p id="md" class="hide">Seconds: 0</p></main>
    <script>const $=(i)=>document.getElementById(i);${f === 'own' ? "$('a').onclick=()=>{$('ma').classList.remove('hide');setTimeout(()=>$('ma').classList.add('hide'),2500)};$('b').onclick=()=>{$('mb').classList.remove('hide');setTimeout(()=>{$('mb').classList.add('hide')},2500)};" : `const tell=(m)=>{m.classList.remove('hide');setTimeout(()=>m.classList.add('hide'),2500)};$('a').onclick=()=>tell($('ma'));$('b').onclick=()=>{${f === 'silent' ? '' : "tell($('mb'))"}};`}
    $('c').onclick=()=>{const o=$('mc').classList.toggle('hide');$('c').setAttribute('aria-expanded',!o);if(!o)setTimeout(()=>{$('mc').classList.add('hide');$('c').setAttribute('aria-expanded','false')},3000)};let n=0;$('d').onclick=()=>{$('md').classList.remove('hide');setInterval(()=>{n+=2;$('md').textContent='Seconds: '+n},2000)}</script>`,
  // a list of choices that belongs to no form, a long one, and one whose button stands in a form while its list does not
  hours: (f) => `<header><a href="/">Home</a></header><main><h1>Hours</h1><p id="said">It is dusk</p><div><button id="b0" aria-expanded="false">Choose a time</button></div><div><button id="b1" aria-expanded="false">Choose a number</button></div><form action="/send?hours"><button type="button" id="b2" aria-expanded="false">Country</button></form>
    ${[['Dawn', 'Noon', 'Dusk', 'Night'], Array.from({ length: 12 }, (_, i) => `Number ${i}`), ['Austria', 'Belgium', 'Chile']].map((l, i) => `<div id="l${i}" role="listbox" class="hide">${l.map((t) => `<div role="option">${t}</div>`).join('')}</div>`).join('')}<div style="height:900px"></div></main>
    <script>[0,1,2].forEach((i)=>{const B=document.querySelector('#b'+i);const L=document.querySelector('#l'+i);const set=(o)=>{L.classList.toggle('hide',!o);B.setAttribute('aria-expanded',o)};B.addEventListener('click',()=>set(L.classList.contains('hide')));addEventListener('keydown',(e)=>{if(e.key==='Escape')set(false)});
    L.addEventListener('click',(e)=>{if(${f === 'choice'}&&e.target.textContent==='Night')return;if(i===0)document.querySelector('#said').textContent='It is '+e.target.textContent.toLowerCase();if(i===2)document.title='touched';set(false)})})</script>`,
  // a film behind a button. '': the player stands there and the button starts it. The others make a new player in place of all the frame holds, and the whole
  // tall frame has the hand: `made` starts by itself when its file has come, `still` only stands there, `broken` has no file, `dead`: the button does nothing
  film: (f) => `<header><a href="/">Home</a></header><main><div style="height:700px"></div><div id="f" style="width:302px;height:600px;background:#ddd;${f ? 'cursor:pointer' : ''}">${f ? '' : '<video id="v" class="hide" muted width="302" height="300" src="/tone.wav"></video>'}<p style="height:260px;margin:0">The harbour in the morning</p><button>Play video</button></div><div style="height:900px"></div></main>
    <script>const F=document.querySelector('#f');document.querySelector('button').addEventListener('click',(e)=>{${f === 'dead' ? '' : f ? `F.innerHTML='<video muted ${f === 'still' ? '' : 'autoplay'} width="302" height="300" src="/${f === 'broken' ? 'none' : 'tone'}.wav"></video>'` : "const v=document.querySelector('#v');document.querySelector('#f p').remove();e.target.remove();v.classList.remove('hide');v.play()"}})</script>`,
  // a header whose search takes the place of its entries and covers the page. Escape does nothing, only its Cancel closes it: `stuck`, that is dead; `open`,
  // it has none. Its send button is drawn by CSS alone; the one of the form in the page stood there before "More" showed another field of that form
  search: (f) => `<header style="background:#eee"><div id="row"><a href="/">Home</a> <span>Get inspired</span> <span>Visit the world</span> <span>Shop products</span> <button id="o" aria-label="Open search">?</button></div></header>
    <form id="f" class="hide" style="position:fixed;inset:0;background:#fff;z-index:9" action="/send?search"><button aria-label="Search" style="width:40px;height:40px;border:0;background:#999"></button><input name="q" placeholder="Search recipes"><img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/%3E" width="20" height="20">${f === 'open' ? '<span>Type and wait</span>' : '<button type="button" id="x">Cancel</button>'}</form>
    <main><h1>Search</h1><button id="n">Next</button> <button id="m">More</button><p id="s">Slide 0</p><form action="/send?site"><input name="site" placeholder="Your site"><button aria-label="Check it" style="width:40px;height:40px;border:0;background:#999"></button><p id="p" class="hide">More about it <input name="land" placeholder="Country"></p></form></main>
    <script>const $=(i)=>document.getElementById(i);const set=(o)=>{$('f').classList.toggle('hide',!o);$('row').style.visibility=o?'hidden':'visible'};$('o').onclick=()=>set(true);if($('x')&&${f !== 'stuck'})$('x').onclick=()=>set(false);let n=0;$('n').onclick=()=>{n=(n+1)%3;$('s').textContent='Slide '+n};$('m').onclick=()=>$('p').classList.toggle('hide')</script>`,
  // a list of eight areas in a panel that stays. '': buttons that bring the visitor there and leave the address alone. The others are links to the same places, and their
  // page stands 190 px further down when the panel opens; `wrong`: the sixth leads to the third's place, `gone`: to none, `off`: the first, a button, goes to the second's place
  areas: (f) => { const names = ['Payments', 'Risk', 'Revenue', 'Data', 'Money', 'Finance', 'Crypto', 'More']; const to = (n, i) => (i === 5 && f === 'wrong' ? 'revenue' : i === 5 && f === 'gone' ? 'nowhere' : n.toLowerCase()); return `<style>.area{height:1500px;scroll-margin-top:90px}#p{position:absolute;top:400px;left:0;background:#fff}</style><header style="position:sticky;top:0"><a href="/">Home</a></header><main style="padding:0"><button id="b" aria-expanded="false">Product areas</button><div id="p" class="hide"><p>All areas</p>${names.map((n, i) => (f && !(f === 'off' && !i) ? `<p><a href="#${to(n, i)}">${n}</a></p>` : `<p><button data-to="${f ? 'risk' : to(n, i)}">${n}</button></p>`)).join('')}</div>
    <div style="height:900px"></div>${names.map((n) => `<section class="area" id="${n.toLowerCase()}"><h2>All about ${n.toLowerCase()}</h2></section>`).join('')}</main>
    <script>${toggle}flip(document.querySelector('#b'),0,(o)=>{document.querySelector('#p').classList.toggle('hide',!o);if(o&&${!!f})scrollTo(0,190)});document.querySelectorAll('[data-to]').forEach((b)=>b.addEventListener('click',()=>document.getElementById(b.dataset.to).scrollIntoView()))</script>`; },
  form: () => `<header><a href="/">Home</a></header><main><iframe name="f" title="f"></iframe><form method="post" action="/send?form" target="f"><input name="mail" placeholder="Your mail"><button>Send</button></form><button id="a">Go on</button><button id="b">Continue</button><button id="c">Join</button><button id="d">To the end</button></main>
    <script>const F=document.querySelector('form');const on=(i,fn)=>document.querySelector(i).addEventListener('click',fn);on('#a',()=>F.submit());on('#b',()=>F.requestSubmit());
    const frame=()=>{const x=document.createElement('iframe');document.body.append(x);return x};on('#c',()=>{const d=frame().contentDocument;d.body.innerHTML='<form method="post" action="/send?frame"></form>';d.querySelector('form').submit()});on('#d',()=>frame().contentWindow.HTMLFormElement.prototype.submit.call(F));</script>`,
};
// half a minute of silence, one byte for each of 8000 samples a second: a player plays it as it plays a film
const tone = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x40, 0x1f, 0, 0, 1, 0, 8, 0]), Buffer.from('data'), Buffer.alloc(4), Buffer.alloc(240000, 128)]); tone.writeUInt32LE(tone.length - 8, 4); tone.writeUInt32LE(240000, 40);
const arrived = []; const server = createServer((q, r) => {
  if (q.url === '/tone.wav') { setTimeout(() => { r.setHeader('content-type', 'audio/wav'); r.end(tone); }, 1200); return; } if (q.url === '/slow.txt') { setTimeout(() => r.end('It comes on Tuesday'), 2600); return; } if (q.url === '/none.wav') { r.statusCode = 404; r.end(); return; }
  const u = new URL(q.url, 'http://x'); if (u.pathname === '/send') { arrived.push(q.url); r.end('ok'); return; } const body = PAGES[u.pathname.slice(1)]; r.setHeader('content-type', 'text/html');
  r.end(body ? `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>${CSS}</style></head><body>${body(u.searchParams.get('f') || '')}</body></html>` : 'none');
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1600)}`); } };
const place = (href) => new URL(href, base).pathname;
let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  actions (no browser: ${e.message.split('\n')[0]})`); process.exit(0); }
const use = async (page, width, fault = '', options = {}) => {
  const c = await newContext(browser, { viewport: { width, height: 900 } }); await c.addInitScript({ content: `${watchScript(false)}${timerHoldScript(2000)}` }); const p = await c.newPage(); await p.goto(`${base}/${page}?f=${fault}`); await beingDrawn(p); const r = await useActions(p, { width, ...options }); await c.close(); return r;
};
const all = (jobs) => { const q = jobs.map((j, i) => [j, i]); const out = []; return Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const [j, i] = q.shift(); out[i] = await j(); } })).then(() => out); }; // pages of one browser

const FAULTS = [ // page, width, fault → the only control that is named, and what is said of it
  ['menu', 1440, 'link-missing', /^action "Tours" words missing: night tours\naction "Tours" links missing: \/tours\/night-tours$/],
  ['menu', 1440, 'elsewhere', /^action "Tours" another place: left \+30 px/],
  ['menu', 1440, 'other', /^action "Tours" words missing/],
  ['menu', 1440, 'late-stays', /^action "Language" does not close$/],
  ['page', 1440, 'tab', /^action "Summer" does nothing: on the live page it shows Warm days at the lake\.\naction "Winter" does nothing: on the live page it shows Snow and a sauna\.$/],
  ['page', 1440, 'accordion', /^action "What does it cost\?" does nothing/],
  ['page', 1440, 'answer', /^action "When is it open\?" words missing: every day from nine to five/],
  ['page', 1440, 'arrow', /^action "Next" does nothing/],
  ['page', 1440, 'filter-dead', /^action "Only sea" does nothing[^\n]*\naction "Only hills" does nothing/],
  ['page', 1440, 'filter-wrong', /^action "Only sea" (hides something else|words)/],
  ['phone', 360, 'level-dead', /^action "Menu › Travel › By car" does nothing/],
  ['phone', 360, 'deep-link', /^action "Menu › Travel › By car" links missing: \/charging$/],
  ['map', 360, 'card', /^action "P0 › P2" words missing: 2\naction "P0 › P2" words too many: nobody$/],
  ['map', 1440, 'zoom', /^action "Zoom out" does nothing/], // and the two markers it would show are missing
  ['part', 1440, 'covered', /^action "On this page" cannot be used: out of reach, div\.veil lies over it at \d+, \d+$/],
];
const kinds = [['menu', 1440], ['page', 1440], ['page', 360], ['phone', 360], ['part', 1440], ['map', 1440], ['map', 360]]; const t0 = Date.now();
const runs = await all([...kinds.map(([p, w]) => () => use(p, w)), ...kinds.map(([p, w]) => () => use(p, w)), ...FAULTS.map(([p, w, f]) => () => use(p, w, f)), () => use('form', 1440), () => use('menu', 1440, '', { earlier: () => 'home' }), () => use('page', 1440, '', { limitMs: 3200 }), () => use('box', 360), () => use('toc', 1440), () => use('toc', 1440, 'two'), () => use('roll', 1440), () => use('tray', 1440), () => use('tray', 1440), () => use('tray', 1440, 'rare')]);
const live = new Map(kinds.map(([p, w], i) => [`${p} ${w}`, runs[i]])); const say = (l, b) => compareActions(l, b, { place }).problems.map(sayAction).join('\n');

for (const [i, [p, w]] of kinds.entries()) await check(`${p} at ${w} px, the same on both sides: no problem`, () => assert.equal(say(runs[i], runs[kinds.length + i]), ''));
await check('what is used: menus by pointing, a third level on the phone, what lies further down in a panel that scrolls, an answer after a second', () => {
  const at = (p, name) => live.get(p).controls.find((c) => nameOf(c) === name);
  assert.equal(at('menu 1440', 'Tours').did.by, 'hover'); assert.equal(at('menu 1440', 'Visit us').did.by, 'press'); assert.equal(at('menu 1440', 'Visit us').closed, true);
  const menu = at('phone 360', 'Menu'); const travel = menu.inside.find((c) => c.text === 'Travel'); assert.ok(menu.did.appeared.some((r) => r.t === 'Travel' && r.y > 700)); assert.ok(travel.inside.find((c) => c.text === 'By car').did.appeared.some((r) => r.t === 'Charging'));
  assert.deepEqual(at('part 1440', 'On this page').did.appeared.map((r) => r.t), ['First part', 'Second part'], 'where it was seen');
  assert.equal(at('page 1440', 'Show prices').did.by, 'press, late'); assert.deepEqual(at('page 1440', 'Only sea').did.gone.map((g) => g.t), ['Mountain hut', 'Forest lodge']);
});
for (const [i, [p, w, f, want]] of FAULTS.entries()) await check(`fault ${f}: found, and nothing else`, () => { const s = say(live.get(`${p} ${w}`), runs[2 * kinds.length + i]); assert.match(s, want); const names = new Set(s.split('\n').map((l) => l.match(/^action "([^"]+)"/)[1])); assert.ok(names.size <= ({ tab: 2, 'filter-dead': 2, 'filter-wrong': 2, zoom: 3 }[f] || 1), s); });
const [form, menus, short, box, toc, wrong, roll, ...trays] = runs.slice(-10);
await check('no form leaves, in four ways; each attempt is counted with its address', () => { assert.deepEqual(arrived, []); assert.ok(form.forms.length >= 4, JSON.stringify(form.forms)); assert.deepEqual([...new Set(form.forms.map((x) => x.to))].sort(), [`${base}/send?form`, `${base}/send?frame`]); assert.equal(form.controls.find((c) => c.text === 'Send').unused, UNUSED.form); });
await check('the lock on the network alone stops them too', async () => {
  const c = await newContext(browser); const p = await c.newPage(); await p.goto(`${base}/form`); await use('form', 1440); const r = await useActions(p, { width: 1440 }); await c.close(); assert.deepEqual(arrived, []); assert.ok(r.forms.some((x) => x.how === 'request'), JSON.stringify(r.forms));
});
await check('a box that closes when an entry is chosen is opened again for the next one, also when its sign is made anew; what a form offers to choose from is not used', () => {
  const at = (name) => box.controls.find((c) => nameOf(c) === name); const parts = at('On this page'); assert.equal(parts.closed, true); assert.equal(parts.inside.length, 3); assert.ok(parts.inside.slice(0, 2).every((c) => c.did && c.did.scroll > 0), JSON.stringify(parts.inside.map((c) => c.unused || c.did.scroll))); assert.equal(parts.inside[2].unused, UNUSED.link);
  assert.ok(at('Country').did.appeared.length > 50); assert.ok(at('Country').inside.length && at('Country').inside.every((c) => c.unused === UNUSED.form));
});
await check('a contents list of 14: two are pressed, each is judged by what stands at its place; one that leads nowhere and one to the wrong chapter are named, and no other', () => {
  assert.equal(toc.used, 2); assert.ok(toc.controls.every((c) => c.to && /^About subject \d+ What/.test(c.there)), JSON.stringify(toc.controls[3])); assert.equal(say(toc, toc), ''); assert.equal(compareActions(toc, toc, { place }).compared, 14);
  assert.equal(say(toc, wrong), 'action "Chapter 4" leads nowhere: there is no #nowhere on the page; its heading "About subject 4" is there: the platform makes the id from the words, so let your code set the live page\'s id on it\naction "Chapter 9" leads to another place: "About subject 2 What there is to say abo", on the live page "About subject 9 What there is to say abo"'); assert.ok(toc.ms < 25000, `${toc.ms} ms`);
});
const areas = await all(['', 'links', 'wrong', 'gone', 'off'].map((f) => () => use('areas', 1440, f)));
await check('a list that brings the visitor to a place: the place counts, not the way there, also for the links that were not pressed; a wrong place and none are named', () => {
  const [there, links, wrong, gone, off] = areas; const inside = (r) => r.controls.find((c) => c.text === 'Product areas').inside; assert.ok(inside(there).every((c) => c.did?.scroll), JSON.stringify(inside(there).map((c) => c.unused || c.did.scroll)));
  assert.ok(inside(links).filter((c) => c.unused === UNUSED.link).length >= 5, 'most of ours are not pressed'); assert.ok(Math.abs(inside(there)[0].did.scroll - inside(links)[0].did.scroll) > 150, 'the way there is another one'); assert.equal(say(there, links), '');
  assert.match(say(there, wrong), /^action "Product areas › Finance" scrolls elsewhere: to \d+ px, on the live page to \d+$/); assert.equal(say(there, gone), 'action "Product areas › Finance" leads nowhere: there is no #nowhere on the page'); assert.match(say(there, off), /^action "Product areas › Payments" scrolls elsewhere: [^\n]+$/);
});
const again = await all(['', 'same', 'stuck', 'short'].map((f) => () => use('twice', 1440, f)));
await check('a chapter opened a second time: right where the page stands at it, also when the address stays; a fault where it stands still or stops somewhere else', () => {
  const [there, same, stuck, short] = again; const text = (r) => r.controls.find((c) => c.text === 'What it costs').did; assert.equal(text(there).goes, '/twice?f=#cost'); assert.equal(text(same).goes, null, 'the address already named it'); assert.equal(text(same).top, text(there).top); assert.ok(Math.abs(text(there).top) < 40);
  assert.equal(say(there, same), ''); assert.match(say(there, stuck), /^action "What it costs" scrolls nowhere: on the live page \d+ px, to "What it costs a year Forty euros\."$/); assert.match(say(there, short), /^action "What it costs" goes nowhere: to \/twice/);
  const old = structuredClone(there); delete text(old).top; assert.match(say(old, same), /goes nowhere/, 'a record from before says nothing of the place: judged as it was');
});
await check('how far a page scrolls is measured when it has stopped', () => assert.equal(roll.controls.find((c) => c.text === 'Down to the prices').did.scroll, 1000));
await check('a map in a shadow root and a row that rolls by itself are measured when they rest', () => {
  const at = (r, n) => r.controls.find((x) => nameOf(x) === n).did; for (const r of trays) assert.deepEqual(at(r, 'Onward').appeared.map((x) => [x.t, x.x]), [['Two', 40]], JSON.stringify(at(r, 'Onward')));
  const zoom = at(live.get('map 1440'), 'Zoom out'); assert.ok(!zoom.none); assert.deepEqual(at(runs[kinds.length + 5], 'Zoom out'), { ...zoom, picture: at(runs[kinds.length + 5], 'Zoom out').picture });
});
const more = await all([['slides'], ['scenes'], ['scenes', 'dead'], ['hours'], ['hours'], ['hours', 'choice']].map(([p, f]) => () => use(p, 1440, f)));
await check('a header that slides back after the way down does not move by itself: nothing is left out for it', () => { const [r] = more; assert.deepEqual(r.restless, []); assert.deepEqual(r.controls.find((x) => x.text === 'More').did.appeared.map((x) => x.t), ['More about it']); });
await check('a control that changes only what also moves by itself: not judged, by name, and no silent pass; the others are judged as always', () => {
  const [, r, dead] = more; const at = (n) => r.controls.find((x) => x.text === n); assert.ok(r.restless.length && r.restless.every((x) => /^Scene \d/.test(x.t)), JSON.stringify(r.restless)); assert.ok(at('Next scene').did.unclear.every((x) => /^Scene/.test(x.t))); assert.ok(!at('More').did.none && !at('More').did.unclear);
  const n = compareActions(r, r, { place }); assert.deepEqual(n.problems.map((x) => [x.control.join(), x.what, x.time, x.plays]), [['Next scene', 'not judged', true, true]]); assert.match(actionsText(r), /\*\*Next scene\*\*[^\n]*NOT CLEAR/); assert.match(say(r, dead), /^action "More" does nothing: on the live page it shows More about it; here only what also moves by itself changed: /m);
});
const draws = async (every) => { const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); if (every !== undefined) await c.addInitScript((ms) => { window.requestAnimationFrame = (f) => (ms ? setTimeout(() => f(performance.now()), ms) : 0); }, every); await c.addInitScript({ content: `${watchScript(false)}${timerHoldScript(2000)}` }); const p = await c.newPage(); await p.goto(`${base}/tray`); const r = await useActions(p, { width: 1440 }); await c.close(); return r.ms; };
const ways = [await draws(), await draws(0), await draws(1300)]; await check('a page that draws nothing, or one picture now and then, as one behind another does: that is waited for once', () => { for (const w of ways.slice(1)) assert.ok(w < ways[0] + 1700, ways.join(' ms, ')); });
const demos = await all(['', '', 'still', 'dead', 'dead'].map((f) => () => use('demo', 1440, f)));
await check('beside a demo that changes while the mouse arrives: each button is credited with what it does itself, by a press, as on the same page without the demo', () => {
  const [a, b, still] = demos; const at = (r, n) => r.controls.find((x) => x.text === n); const did = (r, n) => { const d = at(r, n).did; return [d.by.slice(0, 5), d.appeared.map((x) => x.t), d.gone.map((x) => x.t), d.dx]; };
  for (const r of [a, b]) { assert.equal(r.plays.length, 1, JSON.stringify(r.plays)); for (const n of ['Prices', 'More', 'Show the bill', 'Tip']) { assert.deepEqual(did(r, n), did(still, n), n); assert.ok(!at(r, n).did.unclear, n); } }
  assert.deepEqual(did(a, 'Prices'), ['press', ['Twelve euros a month'], [], 0]); assert.deepEqual(did(a, 'Tip')[1], ['Tips are welcome'], 'in the demo, and never there by itself'); assert.ok(!still.plays && !still.studied, 'nothing plays: nothing is watched for it');
  const bill = did(a, 'Show the bill'); assert.deepEqual([bill[1], bill[3]], [['The bill is ready'], 120], 'what a button in the demo starts outside it has ended'); assert.ok(at(a, 'Next to nothing').did.none && !at(a, 'Next to nothing').did.unclear, 'the demo is out of the window there');
  assert.match(actionsText(a), /Plays by itself, whatever a visitor does: \d+/);
});
await check('beside a demo: what only the demo changed is not judged, by name and as no pass; ours that really does nothing fails; two records of one page have no other fault', () => {
  const [a, b, , dead, again] = demos; for (const r of [a, b, dead, again]) { const q = r.controls.find((x) => x.text === 'Quiet').did; assert.ok(q.none && q.apart && q.unclear?.length, `whatever the demo shows at that moment: ${JSON.stringify(q)}`); } const quiet = (l) => l.filter((x) => !x.time).map(sayAction); const p = compareActions(a, b, { place }).problems; assert.deepEqual(quiet(p), []); assert.deepEqual(p.map((x) => [x.control.join(), x.what, x.plays]), [['Quiet', 'not judged', true]]);
  for (const r of [dead, again]) assert.deepEqual(quiet(compareActions(a, r, { place }).problems).map((t) => t.split(':')[0]), ['action "Prices" does nothing', 'action "More" does nothing']);
});
const viewed = await all(['', '', 'dead', 'start'].map((f) => () => use('view', 1440, f)));
await check('a demo that plays only while it is in view, after a press that left something: the button beside it is credited with what the server sent and with nothing of the demo; the one that does nothing is not judged', () => {
  const [a, b, dead, start] = viewed; const did = (r, n) => r.controls.find((x) => x.text === n).did;
  for (const r of [a, b]) { assert.equal(r.plays?.length, 1, JSON.stringify(r.plays)); const o = did(r, 'When does it come?'); assert.deepEqual([o.appeared.map((x) => x.t), o.gone, o.unclear], [['It comes on Tuesday'], [], undefined], JSON.stringify(o)); assert.ok(did(r, 'Quiet').none && did(r, 'Quiet').unclear?.length, JSON.stringify(did(r, 'Quiet'))); }
  const p = compareActions(a, dead, { place }).problems; assert.deepEqual(p.filter((x) => !x.time).map((x) => sayAction(x).split(':')[0]), ['action "When does it come?" does nothing']); assert.deepEqual(compareActions(a, b, { place }).problems.filter((x) => !x.time), []);
  assert.ok(!start.plays && !did(start, 'Play the demo').none, `what a button sets going is its own: ${JSON.stringify([start.plays, did(start, 'Play the demo')])}`);
});
const anew = await all(['', '', 'still'].map((f) => () => use('anew', 1440, f)));
await check('a demo that the page makes anew, box and all, after it was out of view is still the same demo: no press further down is credited with it, a box opened over its place is', () => {
  const [a, b, still] = anew; const did = (r, n) => { const d = r.controls.find((x) => x.text === n).did; return [d.appeared.map((x) => x.t).filter(Boolean), d.gone.map((x) => x.t).filter(Boolean)]; };
  for (const r of [a, b]) { assert.equal(r.plays?.length, 1, JSON.stringify(r.plays)); assert.ok(r.plays[0].anew >= 1 && r.plays[0].left >= 1, JSON.stringify(r.plays)); for (const n of ['Say it', 'Look closer', 'Quiet']) assert.deepEqual(did(r, n), did(still, n), n); } assert.deepEqual(did(still, 'Look closer')[0], ['A closer look']); assert.deepEqual(compareActions(a, b, { place }).problems.filter((x) => !x.time).map(sayAction), []);
});
await check('a part whose words are made anew many times a second is looked at too, and the press beside it is judged', async () => {
  const r = await use('swift', 1440); assert.equal(r.plays?.length, 1, JSON.stringify(r.plays)); assert.equal(r.restless.length, 7, JSON.stringify(r.restless)); const did = r.controls.find((x) => x.text === 'Say hello').did; assert.deepEqual([did.appeared.map((x) => x.t), did.none, did.unclear], [['Hello there'], false, undefined], JSON.stringify(did));
});
const counted = await all(['', 'dead'].map((f) => () => use('counts', 1440, f)));
await check('a number that a press changes is what that press does, also beside and in a part where another number runs up by itself', () => {
  const [a, dead] = counted; const did = (n) => a.controls.find((x) => x.text === n).did; assert.equal(a.plays?.length, 1, JSON.stringify(a.plays)); assert.deepEqual(did('Add one').appeared.map((x) => x.t), ['In the basket: 1']); assert.deepEqual(did('Turn over').appeared.map((x) => x.t), ['Page 2 of 5']);
  for (const n of ['Add one', 'Turn over']) assert.ok(!did(n).none && !did(n).unclear, n); const p = compareActions(a, dead, { place }).problems; assert.deepEqual(p.filter((x) => !x.time).map((x) => sayAction(x).split(':')[0]), ['action "Add one" does nothing', 'action "Turn over" does nothing']);
  assert.deepEqual(p.filter((x) => x.time).map((x) => [x.control.join(), x.what, x.plays]), [['Skip', 'not judged', true]], 'it only changes the number that runs by itself');
});
await check('what moves only while it is in view is no effect of the press beside it; what the press moves slowly is', async () => {
  for (const r of await all([1, 2, 3].map(() => () => use('sways', 1440)))) { const at = (n) => r.controls.find((x) => x.text === n).did; assert.ok(at('Quiet').none, JSON.stringify(at('Quiet'))); assert.deepEqual(r.restless.map((x) => x.k), ['img'], JSON.stringify(r.restless)); assert.ok(!at('Push').none && at('Push').dx === 300, JSON.stringify(at('Push'))); }
});
await check('what a press sets going without end is what the press does, also beside something that sways by itself; a dead button is named, and a right one is not, wherever its picture stands by then', async () => {
  const kinds = ['script', 'style', 'script beside', 'style beside']; const live = await all([...kinds, ...kinds].map((f) => () => use('starts', 1440, f))); const dead = await all(['dead', 'dead beside'].map((f) => () => use('starts', 1440, f))); const at = (r, n) => r.controls.find((x) => x.text === n).did;
  live.forEach((r, i) => { const k = kinds[i % 4]; assert.deepEqual([at(r, 'Play').runs, at(r, 'Play').none, at(r, 'Play').dx], [true, false, 0], `${k} ${JSON.stringify(at(r, 'Play'))}`); assert.ok(at(r, 'Quiet').none && !at(r, 'Quiet').runs, `${k} ${JSON.stringify(at(r, 'Quiet'))}`); assert.deepEqual(compareActions(r, live[(i + 4) % 8], { place }).problems, [], k); });
  for (const r of dead) assert.ok(at(r, 'Play').none, JSON.stringify(at(r, 'Play'))); live.slice(0, 4).forEach((r, i) => assert.match(say(r, dead[i >> 1]), /^action "Play" does nothing: on the live page it sets something moving that does not stop/)); assert.match(actionsText(live[0]), /\*\*Play\*\*[^\n]*sets something moving that does not stop/); // eslint-disable-line no-bitwise
});
const films = await all(['', 'made', 'still', 'broken', 'dead'].map((f) => () => use('film', 1440, f)));
await check('a player the button makes counts as playing, also when its file takes a second; one that only stands there, has no file or never comes is named', () => {
  const [player, made, still, broken, dead] = films; for (const r of films) assert.deepEqual(r.controls.filter((x) => x.at === 'page').map((x) => [x.text, x.kind]), [['Play video', 'button']], 'the frame is not a control of its own');
  assert.deepEqual(player.controls.find((x) => x.text === 'Play video').did.media, ['plays']); assert.equal(say(player, made), ''); assert.equal(say(made, player), ''); assert.equal(say(made, made), '');
  for (const r of [still, broken]) assert.equal(say(player, r), 'action "Play video" plays nothing: the film plays on the live page'); assert.match(say(player, dead), /^action "Play video" does nothing[^\n]*$/);
});
// a message whose time is over in the half second after Escape is recorded as closed by it, and one that goes a moment later as gone by itself: by chance, so such a record is taken again
const brief = async (f) => { let r; for (let i = 0; i < 4; i += 1) { r = await use('brief', 1440, f); if (!r.controls.some((x) => ['Save', 'Copy'].includes(x.text) && x.atOnce)) break; } return r; }; // eslint-disable-line no-await-in-loop
const slow = await all([() => use('turner', 1440), () => brief(), () => brief('own'), () => brief('silent')]);
await check('a search that covers the page and closes by its own Cancel only: used, closed again, and what lies behind it is used too; one that stays open is named, and what it covers is not judged', async () => {
  const [fine, stuck, open] = await all([() => use('search', 360), () => use('search', 360, 'stuck'), () => use('search', 360, 'open')]); const at = (r, name) => r.controls.find((x) => nameOf(x) === name);
  const S = at(fine, 'Open search'); assert.equal(S.closed, true); assert.deepEqual(S.inside.map((x) => [x.kind, nameOf(x)]).filter(([k]) => k === 'button'), [['button', 'Cancel']]); assert.ok(S.inside.some((x) => x.kind === 'field')); assert.deepEqual([S, at(fine, 'More')].map((o) => o.inside.filter((x) => x.kind === 'send').map(nameOf)), [['Search'], []], 'a send button without a picture'); assert.ok(!at(fine, 'Next').did.none && !at(fine, 'More').did.none);
  for (const r of [stuck, open]) { assert.equal(at(r, 'Open search').closed, false); for (const n of ['Next', 'More']) assert.deepEqual([at(r, n).unused, at(r, n).under], [UNUSED.under, 'Open search'], n); }
  assert.deepEqual(compareActions(fine, fine, { place }).problems, []); const p = compareActions(fine, stuck, { place }).problems; assert.deepEqual(p.filter((x) => !x.time).map(sayAction), ['action "Open search" does not close', 'action "Open search › Cancel" does nothing: on the live page it shows ? / Home / Get inspired … (5)']);
  assert.deepEqual(p.filter((x) => x.time).map(sayAction), ['Next', 'More'].map((n) => `action "${n}" not judged: under "Open search", which stays open here`));
});
await check('a slider that turns every three seconds stands still: its arrow has an effect, ten buttons that do nothing have none', () => {
  const [r] = slow; assert.deepEqual(r.restless, []); assert.ok(!r.controls.find((x) => x.text === 'Next slide').did.none); const dead = r.controls.filter((x) => /^Dead/.test(x.text)); assert.equal(dead.length, 10); assert.ok(dead.every((x) => x.did.none && !x.did.unclear), JSON.stringify(dead.map((x) => x.did)));
});
await check('what works with a timer of two seconds or more after a click is judged as on the live page, also when it is built another way; a message that never comes is named', () => {
  const [, r, own, silent] = slow; const shown = (n) => r.controls.find((x) => x.text === n).did.appeared.map((x) => x.t); assert.deepEqual(['Save', 'Copy', 'Tools', 'Start'].map(shown), [['It is saved'], ['It is copied'], ['Ruler', 'Scale'], ['Seconds: 0']]);
  // each message is gone before the next control is used, however fast the machine is: else what stands below it is 40 px lower, by chance
  for (const x of [r, own]) assert.deepEqual(x.controls.filter((c) => ['Save', 'Copy'].includes(c.text)).map((c) => [!!(c.went || c.closed), c.did.box.y]), Array(2).fill([true, r.controls.find((c) => c.text === 'Save').did.box.y]));
  assert.equal(say(r, r), ''); assert.equal(say(r, own), ''); assert.equal(say(own, r), ''); assert.match(say(r, silent), /^action "Copy" (does nothing: on the live page it shows|words missing:)[^\n]*copied/i);
});
await check('choices with no form around them are used, eight of a long list; a form\'s own list is not, also where it stands outside the form', () => {
  const [, , , a, b, dead] = more; const of = (r, n) => r.controls.find((x) => x.text === n).inside; assert.ok(of(a, 'Choose a time').every((x) => x.did && x.did.gone.length >= 4), JSON.stringify(of(a, 'Choose a time').map((x) => x.unused || x.did.gone.length)));
  assert.deepEqual(of(a, 'Choose a number').map((x) => x.unused || 'used'), [...Array(8).fill('used'), ...Array(4).fill(UNUSED.like)]); assert.deepEqual(of(a, 'Country').map((x) => x.unused), Array(3).fill(UNUSED.form)); assert.equal(say(a, b), ''); assert.match(say(a, dead), /^action "Choose a time › Night" [^\n]+$/); assert.ok(a.ms < 45000, `${a.ms} ms`);
});
await check('a header that was used on an earlier page: listed, not used again', () => { const h = menus.controls.filter((c) => c.at === 'header'); assert.equal(menus.header.same, 'home'); assert.ok(h.length > 2 && h.every((c) => c.unused === UNUSED.header && !c.did)); assert.equal(menus.header.key, live.get('menu 1440').header.key); });
await check('out of time: listed as not used, and that fails our page; out of time on the live page: open, by name', () => { assert.ok(short.late > 0); assert.match(say(live.get('page 1440'), short), /cannot be used: no time left/); const n = compareActions(short, live.get('page 1440'), { place }); assert.ok(n.problems.length); assert.ok(n.problems.every((x) => x.time && x.there && /not used on the live page: no time left/.test(x.detail)), 'the live page is what is owed, not a fault of ours'); });
await check('the record in words names what opens, its links and its place', () => { const t = actionsText(live.get('menu 1440'), { header: true }); assert.match(t, /\*\*Tours\*\* \(header.*pointed at; shows 4 things in 0, 80, 642 × /); assert.match(t, /- Night tours → http.*\/tours\/night-tours/); });

await check('the menus are a text of their own: every control is in one of the two, none in both, and the page says where the menus are', () => {
  const count = (t) => (t.match(/^- \*\*/gm) || []).length; for (const r of [live.get('menu 1440'), menus]) { const [page, head] = [actionsText(r), actionsText(r, { header: true })]; assert.equal(count(page) + count(head), r.controls.length); assert.doesNotMatch(page, /\(header, /); assert.doesNotMatch(head, /\(page, /); assert.ok(count(head) > 0); }
  assert.match(actionsText(live.get('menu 1440')), /controls of the header are in header\.md/); assert.match(actionsText(menus), /The header is the one of "home"[^\n]*header\.md/); assert.doesNotMatch(actionsText({ ...menus, header: {}, controls: [] }), /header/);
});

// ---- pure
const c = (text, more = {}) => ({ kind: 'button', text, says: text, at: 'page', x: 100, y: 100, w: 80, h: 20, ...more }); const row = (t, more = {}) => ({ k: 'text', t, x: 100, y: 140, w: 90, h: 20, ...more });
await check('a panel that several controls open alike is written once: then where it stands and what is different', () => {
  const panel = (sum, y, extra = []) => ({ by: 'press', box: { x: 40, y, r: 340, b: y + 200 }, appeared: [row('Your order'), row('Name'), row('Street'), row('Town'), row('Post code'), row('Country'), row(`Sum ${sum}`), ...extra], gone: [], media: [], picture: { f: `${sum}.png` } });
  const inside = (y) => [c('Pay', { x: 90, y: y + 180, did: { none: true, appeared: [], gone: [], media: [] } })]; const r = { url: 'https://a.example/', width: 1440, used: 3, header: {}, controls: [c('Small', { did: panel(1, 100), inside: inside(100) }), c('Large', { y: 300, did: panel(2, 250, [row('Gift')]), inside: inside(250) }), c('Help', { y: 500, did: { ...panel(3, 400), appeared: ['How', 'Why', 'When', 'Who', 'Where', 'What'].map((t) => row(t)) } })] };
  const t = actionsText(r); assert.equal((t.match(/Post code/g) || []).length, 1); assert.match(t, /\*\*Large\*\*[^\n]*2\.png\n  - the same 7 lines as under \*\*Small\*\* \(60, 90\), 0 px to the right and 150 px down\. Only here:\n  - Sum 2\n  - Gift\n  - Not here:\n    - Sum 1\n/); assert.match(t, /- Where\n/);
  const long = { ...r, controls: [c('List', { did: { ...panel(1, 1), appeared: Array.from({ length: 95 }, (_, i) => row(`Entry ${i}`)) } })] }; assert.match(actionsText(long), /- Entry 79\n  - … and 15 more, in record\.json/);
});
const did = (more = {}) => ({ by: 'press', appeared: [], box: null, gone: [], dx: 0, dy: 0, scroll: 0, media: [], goes: null, none: false, ...more }); const rec = (controls, more = {}) => ({ header: { key: 'k' }, controls, links: [], words: [], ...more });
const said = (l, b) => { const r = compareActions(rec(l), rec(b), { place }); return [r.problems.map(sayAction), r.notes.map((n) => `${n.what}: ${n.detail}`)]; };
await check('the same name of the place at the same height is right, also where something else is written before the text there; at another height, or under another name, it is not', () => {
  const at = (there, toY, to = 'early') => [c('Early years', { to, there, toY, unused: UNUSED.like })]; const live = at('1850s to 90s 1857 slide 1 of 3 The founder is born on a farm in the hills', 799); const words = '1850s to 90s Small beginnings Every story starts with a dream, and this one';
  const [p, n] = said(live, at(words, 799)); assert.deepEqual(p, []); assert.match(n.join(), /^the place it leads to begins with other words: "1850s to 90s Small/); assert.deepEqual(said(live, at(words, 850))[0], []);
  assert.match(said(live, at(words, 1400))[0].join(), /leads to another place/); assert.match(said(live, at(words, 799, 'later'))[0].join(), /leads to another place/); assert.match(said(live, at(words))[0].join(), /leads to another place/, 'its height is not known');
});
const look = (rows, more = {}) => ({ rows: Object.fromEntries(rows.map((r) => [r.id, r])), state: { scroll: 0, path: '/', media: [], ...more } });
await check('changes: a card that takes the place of another brings its own link, also where the link says the same at the same spot; an address alone that changes is nothing', () => {
  const card = (n, to, { name = `Shop ${n}`, x = 0, y = 40 } = {}) => look([{ id: n, k: 'text', t: name, x: 0, y: 0, w: 200, h: 100 }, { id: n + 1, k: 'text', t: 'Get directions', x, y, w: 90, h: 16, href: `https://maps.example/${to}` }]);
  const links = (a, b) => changes(a, b).appeared.filter((r) => r.href).map((r) => r.href.split('/').pop());
  assert.deepEqual(links(card(1, 'dir?to=1'), card(11, 'dir?to=2')), ['dir?to=2'], 'made anew'); assert.deepEqual(links(card(1, 'dir?to=1', { name: 'One' }), card(1, 'dir?to=2', { name: 'Two' })), ['dir?to=2'], 'the same elements with other words');
  assert.deepEqual(links(card(1, 'dir?to=1'), card(11, 'dir?to=1')), [], 'it leads where it led'); assert.deepEqual(links(card(1, 'dir?to=1'), card(11, 'dir?to=1&_gl=a1')), [], 'only what counts visits was added');
  assert.deepEqual(links(card(1, 'dir?to=1', { y: 400 }), card(11, 'dir?to=2', { y: 400 })), [], 'not in what is new'); const { appeared, gone } = changes(card(1, 'a', { name: 'One' }), card(1, 'b', { name: 'One' })); assert.deepEqual([appeared, gone], [[], []], 'nothing to see');
});
await check('changes: a row that was rebuilt and looks the same did not change; one that moves by itself says nothing', () => {
  const r = (id, t, x = 0) => ({ id, k: 'text', t, x, y: 0 });
  assert.deepEqual(changes(look([r(1, 'a')]), look([r(2, 'a')])).appeared, []); assert.deepEqual(changes(look([r(1, 'a')]), look([r(1, 'b')]), new Set([1])).appeared, []); assert.equal(changes(look([r(1, 'a')]), look([r(1, 'a', 50)])).moved[0].dx, 50);
  const media = (l, m) => changes(look([], { media: l }), look([], { media: m })).media; const v = (id, plays) => ({ id, plays }); assert.deepEqual(media([v(1, true)], [v(2, true)]), [], 'it was playing before and was only made anew');
  assert.deepEqual(media([v(1, true)], [v(2, true), v(3, true)]), ['plays']); assert.deepEqual(media([v(1, true)], [v(1, false), v(2, true)]), ['stops', 'plays']); assert.deepEqual(media([], [v(1, false)]), []);
});
await check('two links whose names differ in capitals only: each with the very same name; what works on the live page and leads nowhere here still fails', () => {
  const link = (text, y, to, there, did) => c(text, { y, to, there, ...(did ? { did } : { unused: UNUSED.like }) }); const used = { by: 'press', appeared: [], gone: [], media: [], scroll: 0, goes: '/a#part-9', none: false };
  const live = () => [link('Your rights', 400, 'part-9s', 'Part 9. Your rights'), link('Your Rights', 9000, 'part-9', null, used)]; const got = (B) => [...pairs(live(), B).got].sort(); const says = (B) => compareActions({ controls: live(), links: [] }, { controls: B, links: [] }, { place: (h) => h }).problems.map((p) => `${p.control} ${p.what}`);
  assert.deepEqual(got(live()), [[0, 0], [1, 1]]); assert.deepEqual(says(live()), []); assert.deepEqual(got([...live()].reverse()), [[0, 1], [1, 0]]);
  assert.deepEqual(got([link('YOUR RIGHTS', 9000, 'part-9', null, used), link('your rights', 400, 'part-9s', 'Part 9. Your rights')]), [[0, 1], [1, 0]], 'no name is the same: by where they lead');
  assert.deepEqual(says([link('Your rights', 400, 'part-9', null), live()[1]]), ['Your rights leads nowhere']);
});
await check('a link of ours to a place that is not on its page is a fault, also without one like it on the live page; not where its own does the same, where our script answers it, or where nobody pressed it', () => {
  const dead = (more = {}) => c('Bed', { to: 'rooms', there: null, did: did({ goes: '/a#rooms' }), ...more }); const says = (L, b, links = []) => compareActions(rec(L, { links }), rec([b]), { place }).problems.filter((p) => p.what === 'leads nowhere').map(sayAction);
  assert.deepEqual(says([], dead()), ['action "Bed" leads nowhere: there is no #rooms on the page']); assert.deepEqual(says([], dead(), [{ t: '', href: 'https://a.example/hotel#rooms' }]), ['action "Bed" leads nowhere: there is no #rooms on the page, on the live page a link leads to https://a.example/hotel#rooms']);
  assert.deepEqual(says([], dead({ did: undefined, unused: UNUSED.link })).length, 1); assert.deepEqual(says([dead()], dead()), []); assert.deepEqual(says([dead({ text: 'Other', says: 'Other' })], dead()), []);
  for (const more of [{ there: 'Rooms' }, { did: did({ goes: '/a#rooms', gone: [row('Bed')] }) }, { did: did({ goes: '/hotel' }) }, { did: undefined, unused: UNUSED.time }, { did: undefined, foreign: true, unused: UNUSED.foreign }]) assert.deepEqual(says([], dead(more)), []);
  // noted on the live page while its cards were open: that same link, at about that place. Another one of the name, or to another place, does not speak for it
  const noted = (more) => compareActions(rec([], { nowhere: [{ text: '×', says: 'Close popup', to: 'close', x: 340, y: 1000, ...more }] }), rec([dead({ text: '×', says: 'Close popup', to: 'close', x: 335, y: 1045, did: did({ goes: '/a#close' }) })]), { place }).problems.filter((p) => p.what === 'leads nowhere').length;
  assert.deepEqual([{}, { y: 3000 }, { x: 20 }, { to: 'shut' }, { says: 'Close the menu' }].map(noted), [0, 1, 1, 1, 1]);
});
await check('pairs: by words wherever they are, without words by place', () => { const { got } = pairs([c('Open'), c('', { x: 500 })], [c('', { x: 505 }), c('Open', { x: 900, y: 900 })]); assert.deepEqual([...got].sort(), [[0, 1], [1, 0]]); });
await check('an action the live page listed but could not use, and another company\'s, are notes', () => {
  assert.deepEqual(said([c('More', { unused: UNUSED.reach })], []), [[], ['not found here: not used on the live page: out of reach']]); assert.deepEqual(said([c('Chat', { foreign: true, unused: UNUSED.foreign })], [])[0], []); assert.deepEqual(said([c('Name', { kind: 'field', unused: UNUSED.form })], [])[0], ['action "Name" missing']);
});
await check('a control that leads back: taking away more than on the live page is no fault, what stays is one; for any other control both are', () => {
  const press = (name, ...gone) => [c(name, { at: 'header', did: did({ gone: gone.map((t) => row(t)) }) })]; const [few, many] = [['Guides', 'News'], ['Guides', 'News', 'Popular', 'Building links']];
  assert.deepEqual(said(press('Back', ...few), press('Back', ...many))[0], []); assert.match(said(press('Back', ...many), press('Back', ...few))[0].join(), /^action "Back" hides something else: stays: popular building links$/); assert.match(said(press('Only sea', ...few), press('Only sea', ...many))[0].join(), /is gone: popular building links$/);
});
await check('entries that were only listed, like their neighbours: told by the name of their list, and no fault', () => {
  const list = (...more) => [c('Menu', { did: did({ appeared: [row('Travel')] }), inside: [c('Travel', { did: did({ appeared: [row('By car'), row('By boat'), row('By train')] }), inside: [c('By car', { did: did({ appeared: [row('Charging')] }) }), ...['By boat', 'By train'].map((t) => c(t, { unused: UNUSED.like })), ...more] })] })];
  const n = compareActions(rec(list()), rec(list()), { place }); assert.deepEqual(n.problems, []); assert.match(tellNotes(n.notes).join('\n'), /^1 list\(s\) compared BY NAME ONLY in part: [^\n]*"Menu › Travel" \(2\)$/); assert.deepEqual(tellNotes(compareActions(rec([c('More', { did: did({ appeared: [row('a')] }) })]), rec([c('More', { did: did({ appeared: [row('a')] }) })]), { place }).notes), []);
});
await check('a link of the live page that is a form here: the line says where it leads and that a form is never sent; it does not pass', () => {
  const form = [c('Get the letter', { kind: 'send', unused: UNUSED.form })]; const live = (goes) => [c('Get the letter', { did: did({ goes }) })];
  assert.deepEqual(said(live('https://a.example/letter'), form)[0], ["action \"Get the letter\" cannot be used: on the live page it leads to https://a.example/letter: make it a link or button that goes there. A form is never sent here, so it can't pass"]); assert.deepEqual(said(live(null), form)[0], [`action "Get the letter" cannot be used: ${UNUSED.form}`]);
});
await check('back inside a panel: its own level has to go, how much of the levels below was open does not count', () => {
  const level = ['Guides', 'News']; const deep = ['Popular', 'Building links']; const menu = (back) => [c('Tools', { did: did({ appeared: level.map((t) => row(t)) }), inside: [c('Back', { did: did(back) })] })]; const gone = (...l) => ({ gone: l.map((t) => row(t)) });
  assert.deepEqual(said(menu(gone(...level, ...deep)), menu(gone(...level)))[0], []); assert.deepEqual(said(menu(gone(...level)), menu(gone(...level, ...deep)))[0], []);
  assert.match(said(menu(gone(...level, ...deep)), menu(gone(...deep)))[0].join(), /^action "Tools › Back" hides something else: stays: guides news$/); assert.match(said(menu(gone(...level, ...deep)), menu({ none: true }))[0].join(), /^action "Tools › Back" does nothing/);
});
await check('the faults of a header that is judged on another page: one line, and none where that page has none', () => {
  const p = compareActions({ controls: [c('Menu', { at: 'header', did: did({ appeared: [row('Tours')] }) }), c('More', { y: 900, did: did({ appeared: [row('Text')] }) })] }, { controls: [], links: [] }, { place }).problems; assert.deepEqual(p.map((x) => !!x.header), [true, false]);
  assert.deepEqual(headerOnce(p, 'blog').map(sayAction), ['action "header" see blog: 1 fault of the header they share']); assert.deepEqual(headerOnce(p.slice(1), 'blog'), []);
});
await check('a control without a name that stood elsewhere: found by the address it leads to, and only then', () => {
  const go = (name, x, to) => [c(name, { x, did: did({ goes: `http://other/${to}` }) })]; assert.deepEqual(said(go('', 100, 'find?q='), go('Search', 300, 'find?q='))[0], []); assert.equal(said(go('', 100, 'find?q='), go('Search', 300, 'buy'))[0].length, 1);
});
await check('how far it scrolls: not asked of a chapter link whose place is the right one, nor of a button that closes; asked of any other', () => {
  const go = (name, scroll, more = {}) => [c(name, { did: did({ scroll }), ...more })]; const at = { to: 'a', there: 'About prices' };
  assert.deepEqual(said(go('Prices', 3251, at), go('Prices', 2666, at))[0], []); assert.deepEqual(said(go('Close', -62), go('Close', 0, { did: did({ gone: [row('An offer')] }) }))[0], []);
  assert.match(said(go('Close', -62), go('Close', 0, { did: did({ none: true }) }))[0].join(), /does nothing/); assert.match(said(go('Prices', 3251), go('Prices', 2666))[0].join(), /scrolls elsewhere/);
});
await check('a field without a name that stands higher here: the only one of its size in its column is the same one; a missing one, or one of two, fails', () => {
  const f = (y, says = '', more = {}) => c('', { kind: 'field', says, x: 1241, y, w: 223, h: 56, did: undefined, unused: UNUSED.form, ...more });
  assert.deepEqual(said([f(13420)], [f(12954, 'Enter keyword')])[0], []); assert.match(said([f(13420)], [])[0].join(), /missing/); assert.match(said([f(13420)], [f(12954, 'Enter keyword', { w: 400 })])[0].join(), /missing/); assert.match(said([f(13420)], [f(4000, 'Enter keyword')])[0].join(), /missing/);
  assert.equal(said([f(13420), f(14400)], [f(12954, 'Enter keyword')])[0].length, 2);
});
await check('page links: another page number fails; one side that counts from 0 is no fault', () => {
  const list = (...n) => n.map((x, i) => c(`${['2', '3', 'Last'][i]}`, { kind: 'page', x: 100 * (i + 1), href: `http://a/news${typeof x === 'number' ? `?page=${x}` : x}` }));
  assert.deepEqual(said(list(2, 3, 3), list(2, 3, 2))[0], ['action "Last" goes elsewhere: to page 2, on the live page to page 3']); assert.deepEqual(said(list(2, 3, 3), list('/page/2', '/page/3', '/page/3'))[0], []); assert.deepEqual(said(list(1, 2, 2), list(2, 3, 3))[0], []);
  const [p, n] = said(list(1), list(2)); assert.deepEqual(p, []); assert.ok(n.some((x) => /count from 0/.test(x)), n.join());
});
await check('goes elsewhere; 8 px is no other place, 9 px is', () => {
  assert.deepEqual(said([c('Go', { did: did({ goes: 'http://a/x' }) })], [c('Go', { did: did({ goes: 'http://b/y' }) })])[0], ['action "Go" goes elsewhere: to /y, on the live page to /x']);
  const at = (x) => [c('Go', { did: did({ appeared: [row('hello', { x })] }) })]; assert.deepEqual(said(at(100), at(108))[0], []); assert.match(said(at(100), at(109))[0][0], /another place: left \+9 px/);
});
await check('a card\'s cross that stayed from the card before is no other place; one that stands elsewhere, or is not there at all, is told', () => {
  const x = (o = {}) => row('×', { x: 300, y: 40, w: 9, ...o }); const card = (n, ...more) => [row(`House ${n}`, { x: 100 }), ...more]; const two = (first, second, gone) => [c('A', { x: 20, did: did({ appeared: first }) }), c('B', { x: 60, did: did({ appeared: second, gone }) })];
  const fresh = two(card(1, x()), card(2, x()), []); const stayed = two(card(1, x()), card(2), [row('House 1', { x: 100 })]); assert.deepEqual([said(fresh, stayed)[0], said(stayed, fresh)[0]], [[], []], 'on either side');
  const none = two(card(1), card(2), [row('House 1', { x: 100 })]); assert.ok(said(fresh, none)[0].some((p) => /^action "B" another place/.test(p)), 'ours never shows it'); const first = two(card(1, x()), card(2), []); assert.ok(said(fresh, first)[0].some((p) => /^action "B" another place/.test(p)), 'no card was open before');
  const moved = two(card(1, x()), [row('House 2', { x: 140 })], [row('House 1', { x: 100 })]); assert.ok(said(fresh, moved)[0].some((p) => /^action "B" another place/.test(p)), 'the words stand elsewhere'); const off = two(card(1, x()), card(2, x({ x: 60 })), []); assert.ok(said(fresh, off)[0].some((p) => /^action "B" another place/.test(p)), 'the cross stands elsewhere');
});
await check('a picture that differs is a note; a link the live page shows as a button is no fault', () => {
  const one = (x) => c('Go', { did: did({ appeared: [row('hello')], box: { x: 100, y: 140, r: 190, b: 160 }, picture: { f: 'a.png', y: 0 } }), x }); const img = { width: 400, height: 300, data: Buffer.alloc(400 * 300 * 4) };
  const r = compareActions(rec([one(100)]), rec([one(100)]), { place, eyes: { read: () => img, match: (a, b, d, w, h) => w * h } }); assert.deepEqual(r.problems, []); assert.equal(r.notes[0].what, 'drawn differently');
  const twice = () => c('Go', { did: did({ appeared: [row('hello'), row('hello')], box: { x: 100, y: 140, r: 190, b: 160 }, picture: { f: 'a.png', y: 0 } }), x: 100 }); assert.equal(compareActions(rec([twice()]), rec([twice()]), { place, eyes: { read: () => img, match: (a, b, d, w, h) => w * h } }).notes[0].what, 'looks different'); // no word stands there once
  assert.deepEqual(compareActions(rec([c('Book', { did: did({ goes: 'http://a/book' }) })]), rec([], { links: [{ t: 'Book', href: 'http://b/book' }] }), { place }).problems, []);
});
await check('a second look at the live page: what both looks say stands; what it could not use excuses nothing', () => {
  const p = (...control) => ({ control, what: 'missing' }); assert.deepEqual(bothSay([p('A'), p('B')], [p('A')], rec([c('A')])), [p('A')]); assert.deepEqual(bothSay([p('A', 'x')], [], rec([c('A', { unused: UNUSED.time })])), [p('A', 'x')]);
});
await check('a word that only one look has, a place between the two looks: the live page\'s own, and named so; what both looks have otherwise stands', () => {
  const two = rec([c('A', { did: did() })]); const p = (what, more) => ({ control: ['A'], what, detail: '', ...more }); const stands = (a, b) => bothSay([a], [b], two).length === 1;
  assert.equal(stands(p('words missing', { of: ['x'] }), p('words missing', { of: ['y'] })), false); assert.equal(stands(p('words missing', { of: ['x', 'z'] }), p('words missing', { of: ['y', 'z'] })), true);
  const off = (v) => p('another place', { by: { left: v } }); assert.equal(stands(off(-11), off(12)), false); assert.equal(stands(off(-11), off(-30)), true); assert.equal(stands(p('does nothing'), p('does nothing')), true);
  assert.deepEqual(tellNotes(livesOwn([{ ...off(-11), detail: 'left -11 px' }], [])), ['action "A" is not the same twice on the live page: two looks at it differ in this: another place: left -11 px']);
  assert.deepEqual(tellNotes(['P1', 'P2'].map((n) => ({ control: ['Map', n], what: 'not compared', detail: `not used on the live page: ${UNUSED.time}` }))), ['2 action(s) not judged, the live page was not done with them in time: "Map › P1", "Map › P2"']);
});
await check('a panel with other content at each look: ours with as much of its own is the live page\'s own; an empty one fails, and so does one with far less, and a slider that does not move', () => {
  const links = (...l) => l.map((t) => row(t, { href: `http://x/${t}` })); const panel = (...l) => [c('Offers', { did: did({ appeared: [row('Offers of today'), ...links(...l)] }) })];
  const judge = (first, second, ours) => { const all = compareActions(rec(first), rec(ours), { place }).problems; return bothSay(all, compareActions(rec(second), rec(ours), { place }).problems, rec(second)).map((p) => p.what); };
  const one = panel('alpha', 'beta', 'gamma', 'delta'); const two = panel('lake', 'hill', 'wood', 'sea');
  assert.deepEqual(judge(one, two, panel('red', 'green', 'blue', 'grey')), ['words too many'], 'as much, but words neither look has: that stands'); assert.deepEqual(judge(one, two, panel('alpha', 'beta', 'wood', 'sea')), []);
  assert.deepEqual(judge(one, two, panel()), ['words missing', 'links missing']); assert.deepEqual(judge(one, two, panel('red')), ['words missing', 'words too many', 'links missing']); assert.deepEqual(judge(one, two, two), []);
  const all = panel('alpha', 'beta', 'gamma', 'delta', 'lake', 'hill', 'wood', 'sea'); assert.deepEqual(judge(one, two, all), ['words too many'], 'what comes one after the other there may not stand together here');
  const go = (dx, more = {}) => [c('Turn', { did: did({ dx, ...more }) })]; assert.deepEqual(judge(go(300), go(-300), go(0, { gone: [row('x')] })), ['moves another way']); assert.deepEqual(judge(go(300), go(400), go(350)), []);
});
await check('a slider whose dots ours had no time for: that is said and fails, and what they bring is not called missing; a dot that does nothing still is', () => {
  const dot = (n, more) => c(`Page ${n}`, { x: 20 * n, y: 800, ...more }); const shows = (n) => ({ did: did({ appeared: [row(`Story ${n}`), row(`Read ${n}`, { href: `http://a/${n}` })] }) }); const theirs = [1, 2, 3, 4, 5].map((n) => dot(n, shows(n)));
  const none = { did: did({ none: true }) }; const open = { unused: UNUSED.time }; const judge = (...ours) => said(theirs, ours.map((m, i) => dot(i + 1, m)))[0];
  assert.deepEqual(judge(shows(1), shows(2), open, open, open), ['action "slider at 800" cannot be used: no time left for 3 of its 5 dots']); assert.deepEqual(judge(...[1, 2, 3, 4, 5].map(shows)), []);
  assert.deepEqual(judge(shows(1), none, open, shows(4), shows(5)), ['action "slider at 800" does nothing: 1 of its 5 dots', 'action "slider at 800" cannot be used: no time left for 1 of its 5 dots']);
  assert.match(judge(shows(1), none, none, none, shows(5)).join('\n'), /does nothing: 3 of its 5 dots\n[^\n]*words missing[^\n]*\n[^\n]*links missing/);
});
await check('an arrow that takes a picture away on the live page and brings none: ours need not, that is a note; an arrow that brings one, a filter, and what closes, have to', () => {
  const arrow = (name, more) => c(name, { x: name === 'Next' ? 200 : 20, y: 800, did: did(more) }); const pic = { gone: [{ k: 'img', t: '', x: 1, y: 700, w: 300, h: 200 }], settled: true }; const none = { none: true };
  const theirs = (prev) => [arrow('Previous', prev), arrow('Next', { appeared: [row('Two')] })]; const ours = (prev) => [arrow('Previous', prev), arrow('Next', { appeared: [row('Two')] })];
  const r = compareActions(rec(theirs(pic)), rec(ours(none)), { place }); assert.deepEqual(r.problems, []); assert.match(tellNotes(r.notes).join('\n'), /^1 arrow\(s\) take a picture away on the live page and bring none, [^\n]*"Previous"$/);
  const early = (more, b = ours(none)) => compareActions(rec(theirs({ ...pic, settled: undefined }), more), rec(b), { place }); assert.deepEqual(early().problems.map((p) => [p.what, p.time]), [['has to be used on the live page once more', true]], 'its next picture may have been on the way'); assert.deepEqual(early({ again: true }).problems.map((p) => [p.what, p.time]), [['not judged', true]]); assert.deepEqual(early({}, ours(pic)).problems, [], 'ours does something there');
  assert.deepEqual(bothSay(early().problems, [], rec(theirs(pic))), [], 'the second look saw that it stays empty'); assert.deepEqual(bothSay(early().problems, [{ control: ['Previous'], what: 'does nothing' }], rec(theirs(pic))).map((p) => p.what), ['does nothing'], 'or what comes there');
  assert.match(said(theirs({ ...pic, appeared: [row('One')] }), ours(none))[0].join(), /"Previous" does nothing/); assert.match(said(theirs(pic), [])[0].join('\n'), /"Next" missing/);
  assert.match(said([c('Only sea', { did: did(pic) })], [c('Only sea', { did: did(none) })])[0].join(), /"Only sea" does nothing/); for (const name of ['Close', 'Cancel']) assert.match(said([c(name, { did: did(pic) })], [c(name, { did: did(none) })])[0].join(), new RegExp(`"${name}" does nothing`), name);
});
await check('a button "Cancel" closes: what comes back on the live page need not come back where it never went', () => {
  const field = { gone: [row('Search for'), row('Submit')] }; assert.deepEqual(said([c('Cancel', { did: did({ ...field, appeared: [row('Visit our shop'), row('Home', { href: 'http://a/' })] }) })], [c('Cancel', { did: did(field) })])[0], []);
});
await check('a control seen on the live page only after another one was used: ours is found inside the one that opens it; one that is nowhere fails', () => {
  const live1 = [c('Search', { did: did({ appeared: [row('Find')] }) }), c('Send', { x: 300, late: true, unused: UNUSED.form })]; const open = (inside) => [c('Search', { did: did({ appeared: [row('Find')] }), inside })];
  assert.deepEqual(said(live1, open([c('Send', { x: 300, unused: UNUSED.form })]))[0], []); assert.match(said(live1, open([]))[0].join(), /"Send" missing/); assert.match(said([live1[0], { ...live1[1], late: undefined }], open([c('Send', { x: 300, unused: UNUSED.form })]))[0].join(), /"Send" missing/);
});
await check('a slider that starts on another slide here: a link that stands in it before any press is on our page; one elsewhere, beside the page or nowhere is missing', () => {
  const arrow = (n) => c('Next', { x: 200, y: 800, h: 40, did: did({ appeared: [row(`Bar ${n}`, { href: `http://a/${n}`, y: 900 })] }) }); const judge = (link) => compareActions(rec([arrow(1)]), rec([arrow(2)], { words: ['Bar 1'], links: link ? [{ t: 'Bar 1', href: 'http://b/1', x: 1292, y: 890, w: 300, ...link }] : [] }), { place, width: 1440 }).problems.map((p) => p.what);
  assert.deepEqual(judge({}), [], 'half in view'); assert.deepEqual(judge({ x: -200 }), []); for (const l of [null, { y: 3000 }, { y: 100 }, { x: 1500 }, { x: -320 }]) assert.deepEqual(judge(l), ['links missing'], JSON.stringify(l));
});
await check('what the header had opened stands on the live page as controls of the page: ours shows it where our header was used, on this page or an earlier one', () => {
  const at = { at: 'header', late: true, y: 30, h: 44 }; const theirs = [c('Tab'), c('Search', { at: 'header', x: 335, y: 74, unused: UNUSED.header }), c('Submit', { ...at, kind: 'send', x: 32, unused: UNUSED.form }), c('', { ...at, kind: 'field', x: 155, unused: UNUSED.form }), c('Cancel', { ...at, x: 319, did: did({ appeared: [row('Shop')] }) })];
  const shows = [row('Find a product', { k: 'field', y: 8, h: 44 }), row('', { k: 'img', y: 20, h: 20 }), row('Cancel', { y: 20, h: 20 })]; const search = (more) => rec([c('Search', { at: 'header', x: 335, y: 74, ...more })]);
  const here = rec([c('Tab'), c('Search', { at: 'header', x: 335, y: 74, unused: UNUSED.header })], { header: { key: 'k', same: 'home' } }); const missing = (header, live = theirs) => compareActions(rec(live), here, { place, header }).problems.map((p) => `${p.control} ${p.what}`);
  assert.deepEqual(missing(search({ did: did({ appeared: shows }) })), []); assert.deepEqual(missing(search({ did: did({ appeared: [row('x')] }), inside: [c('Submit', { kind: 'send', x: 32 }), c('', { kind: 'field', x: 155 }), c('Cancel', { x: 319, did: did({ appeared: [row('Shop')] }) })] })), []);
  assert.equal(missing(null).length, 3, 'our header was used nowhere'); assert.equal(missing(search({ did: did({ none: true, appeared: [] }) })).length, 3, 'it opens nothing'); assert.deepEqual(missing(search({ did: did({ appeared: shows.slice(1) }) })), ['Submit missing', '(field at 155, 30) missing'], 'a search without a field');
  assert.equal(missing(search({ did: did({ appeared: shows }) }), theirs.map((x) => ({ ...x, at: x.late ? 'page' : x.at }))).length, 3, 'not of the header'); assert.equal(missing(search({ did: did({ appeared: shows }) }), theirs.map((x) => ({ ...x, late: undefined }))).length, 3, 'there from the start');
});
await check('a dot that is out of reach here cannot be used: that is its reason, not time', () => {
  const dot = (n, more) => c(`Page ${n}`, { x: 20 * n, y: 800, ...more }); const shows = (n) => ({ did: did({ appeared: [row(`Story ${n}`)] }) }); const r = compareActions(rec([1, 2, 3].map((n) => dot(n, shows(n)))), rec([dot(1, shows(1)), dot(2, { unused: UNUSED.reach }), dot(3, shows(3))], { words: ['Story 1 2 3'] }), { place }).problems;
  assert.deepEqual(r.map((p) => [p.control[0], p.what, p.detail, !!p.time]), [['Page 2', 'cannot be used', UNUSED.reach, false]]);
});
await check('dots ours had no time for: neither a fault nor a pass, also with every word in the page; a dead one at the end is found where it was pressed again', () => {
  const dot = (n, more) => c(`Page ${n}`, { x: 20 * n, y: 800, ...more }); const shows = (n) => ({ did: did({ appeared: [row(`Story ${n}`)] }) }); const time = { unused: UNUSED.time }; const none = (sure) => ({ did: did({ none: true, ...(sure ? { sure } : {}) }) });
  const judge = (last, words = ['Story 1 2 3']) => compareActions(rec([1, 2, 3].map((n) => dot(n, shows(n)))), rec([dot(1, shows(1)), dot(2, shows(2)), dot(3, last)], { words }), { place }).problems.map((p) => [p.what, !!p.time]);
  assert.deepEqual(judge(time), [['cannot be used', true]]); assert.deepEqual(judge(time, []), [['cannot be used', true]]); assert.deepEqual(judge(none(true)), [['does nothing', false]]); assert.deepEqual(judge(none()), [], 'the current one, or a record from before'); assert.deepEqual(judge(shows(3)), []);
});
await check('time: markers that lie under another or outside the map cost none; where the live page ran out of it, ours tries as many controls, in at most twice the time', async () => {
  const [whole, first, more, less] = await all([() => use('map', 360, 'many', { limitMs: 30000 }), () => use('map', 1440, 'many', { limitMs: 3500 }), () => use('map', 1440, 'many', { limitMs: 3500, tries: 1000, earlier: () => 'home' }), () => use('map', 1440, 'many', { limitMs: 3500, earlier: () => 'home' })]);
  assert.equal(whole.late, 0); assert.ok(whole.controls.filter((x) => x.unused === UNUSED.reach).length > 20 && whole.tries > 50, `${whole.tries} in ${whole.ms} ms`); assert.ok(first.late > 0 && first.tries > 0); assert.equal(less.tries, 0); assert.ok(more.tries > 0 && more.ms < 12000, `${more.tries} in ${more.ms} ms`);
});
await check('withHeader / withoutHeader: the menus of the page they were used on, or none', () => {
  const page = { header: { key: 'k', same: 'home' }, controls: [c('Menu', { at: 'header', unused: UNUSED.header }), c('Tab')] }; const home = rec([c('Menu', { at: 'header', did: did() }), c('Other')]);
  assert.deepEqual(withHeader(page, home).controls.map((x) => [x.text, !!x.did]), [['Menu', true], ['Tab', false]]); assert.deepEqual(withoutHeader(page).controls.map((x) => x.text), ['Tab']);
});
console.log(failed ? `\nactions: ${failed} check(s) failed` : `\nactions: all checks passed (${Math.round((Date.now() - t0) / 1000)} s)`); process.exit(failed ? 1 : 0);
