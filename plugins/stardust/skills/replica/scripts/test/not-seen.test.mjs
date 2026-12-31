#!/usr/bin/env node
/** not-seen.mjs, without a browser: which words of a script are no rule for an answer, and where something runs by itself in it. The rest, with a check: check-once-empty-drawing, -not-pressed, designs, day-later. */
import assert from 'node:assert/strict';
import { noRule, runsIn } from '../not-seen.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const why = (kind, words, built = null, quote = words) => noRule({ kind, built, words, quote });
check('a line that only registers, exports or imports the part is no rule, for any answer', () => {
  for (const w of ['register("UseCaseGrid",d)', 'y.register("CardDesign",t);export{t as CardDesign};', 'customElements.define("x-tabs",Tabs)', 'export default CardDesign;', 'import{a as b}from"./chunk.js";']) for (const k of ['still', 'empty', 'press']) assert.match(String(why(k, w)), /only register/, w);
  assert.equal(why('still', 'addEventListener("click",()=>this.pick(e))'), null); assert.equal(why('press', "b.textContent='In your basket'"), null); assert.equal(why('empty', 'renderer.render(scene, camera)'), null); assert.equal(why('still', 'this.register("x",()=>{this.pick(e)})'), null, 'it holds what it does');
});
check('what changes by itself and is built needs something that moves it, there or beside it; that nothing runs is taken', () => {
  assert.match(why('still', 'this.shapes.sort((a,b)=>a.order-b.order)', 'blocks/cards'), /moves by itself/); assert.equal(why('still', 'this.shapes.sort((a,b)=>a.order-b.order)'), null); assert.equal(why('still', 'this.steps[this.at]', 'blocks/cards', 'setInterval(()=>{this.steps[this.at]},3000)'), null); assert.equal(why('empty', 'renderer.render(scene, camera)', 'blocks/wave'), null, 'a drawing has other words'); for (const w of ['new IntersectionObserver(next)', 'at=Math.floor(Math.random()*n)']) assert.equal(why('still', w, 'blocks/cards'), null, w);
});
check('what ends needs a date or a day', () => { assert.match(why('ends', 'label.hidden = !open'), /no date and no day/); assert.equal(why('ends', 'until: today'), null); assert.equal(why('ends', 'x>=new Date(2026,11,31)'), null); });
check('where something runs by itself', () => { assert.deepEqual(runsIn('a();setTimeout(b,9);e.animate([],1)'), [4, 21]); assert.deepEqual(runsIn('e.onclick=f'), []); assert.equal(runsIn('setInterval(a);'.repeat(40)).length, 12); });
console.log(failed ? `\nnot-seen: ${failed} check(s) failed` : '\nnot-seen: all checks passed'); process.exitCode = failed ? 1 : 0;
