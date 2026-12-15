const {test}=require('node:test'),assert=require('node:assert/strict');
const {diff}=require('../extension/diff.js');
const {offsets,presentation}=require('../extension/inline.js');
test('page-relative and proposed numbers separate when lines are inserted and denied',()=>{
 const p=diff('a\nb\nc\nd','a\nNEW\nb\nC\nd'),[insert,replace]=p.filter(x=>x.changed);
 function check(old,next,pos){const a=offsets(p,302).find(x=>x.h===replace);assert.deepEqual([a.old,a.next,a.pos],[old,next,pos])}
 check(304,305,4);insert.choice='no';check(304,304,4);insert.choice='yes';check(305,305,8);
});
test('dropped lines shift the proposal but not the live target',()=>{
 const p=diff('a\nb\nc\nd','a\nc\nD'),a=offsets(p,12).at(-1);assert.deepEqual([a.old,a.next,a.pos],[15,14,6]);
});
test('EOF separator carried by an edit is not a numbered blank row',()=>{
 for(const [a,b] of [['a','a\nb'],['a\nb','a']]){
  const i=offsets(diff(a,b),88).at(-1);const side=i.h.old?'old':'new';
  assert.deepEqual(presentation(i.h,side,88),{first:89,rows:['b']});
 }
 assert.deepEqual(presentation({old:'',new:'\n'},'new',45),{first:45,rows:['']});
});