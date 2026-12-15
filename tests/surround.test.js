const {test}=require('node:test'),assert=require('node:assert/strict');
const {extract}=require('../extension/surround.js');
test('one placeholder sees its own problem and matching worked answers, not neighboring questions',()=>{
 const a=extract('#mcq([UNRELATED], answer: answer[Hence $a = 1$. See #emph[above].])\n#mcq(\n [Given seven digits and $kappa=10^3$, how many remain?],\n [4],[2],[3],[7],\n columns: 4, section: 1,\n answer: answer[\n  ', '\n])\n#mcq([PRIVATE], answer: answer[TODO: fill])\n#mcq([OTHER], answer: answer[Thus $x = 2$.])');
 assert.match(a.before,/seven digits/);assert.match(a.before,/\[4\]/);assert.doesNotMatch(a.before+a.after,/UNRELATED|PRIVATE|OTHER/);
 assert.deepEqual(a.examples,['Hence $a = 1$. See #emph[above].','Thus $x = 2$.']);
});
test('ordinary prose stays in its section and includes the sentence around the target',()=>{
 const a=extract('= Other\nsecret\n= This\nIn this proof $x$ denotes ', ' samples.\n= More\nsecret');
 assert.match(a.before,/proof/);assert.match(a.after,/samples/);assert.doesNotMatch(a.before+a.after,/secret/);
});
test('never treat another placeholder or the current unfinished answer as style',()=>{
 const a=extract('#q([A], answer: answer[TODO])\n#q([B], answer: answer[Partially ', ' written])');assert.deepEqual(a.examples,[]);
});