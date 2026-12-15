const test=require('node:test'),assert=require('node:assert/strict');
const {diff,materialize}=require('../extension/diff.js');
test('one decision for multiple edits on the same line',()=>{
 const before='#let size = 10pt',after='#let body = 12pt';const p=diff(before,after);
 assert.deepEqual(p.filter(h=>h.changed).map(h=>[h.old,h.new]),[[before,after]]);
});
test('each modified line is independent, repeated context and CRLF stay intact',()=>{
 const a='A\r\nsame\r\nB\r\nsame\r\nC',b='Long name\r\nsame\r\nX\r\nsame\r\nC';const p=diff(a,b),h=p.filter(x=>x.changed);
 assert.deepEqual(h.map(x=>x.old),['A','B']);h[1].choice='yes';assert.equal(materialize(p),'A\r\nsame\r\nX\r\nsame\r\nC');
 h[0].choice='yes';assert.equal(materialize(p),b);
});
test('insert and remove whole lines without swallowing neighbors',()=>{
 let a='A\nB\nC\nD',b='A\nB\nX\nD\nE';const p=diff(a,b);p.forEach(h=>h.choice='yes');assert.equal(materialize(p),b);
 const add=diff('A\nC','A\nB\nC').filter(h=>h.changed);assert.equal(add.length,1);assert.equal(add[0].new,'B\n');
});
test('keep untouched markup and line endings byte-for-byte',()=>{
 for (const [a,b] of [['$x = 2$\n\nα','== Note\n$x = 3$\n\nα'],['a\r\nb','a\r\nc'],['🍎 α','β'],['foo',''],['','foo'],['a a a','a b a'],['1\n'.repeat(1800),'2\n'.repeat(1800)]]){
 const p=diff(a,b);assert.equal(materialize(p),a);p.forEach(h=>h.choice='yes');assert.equal(materialize(p),b);
 }
});