const {test}=require('node:test'),a=require('node:assert/strict');
const queue = require('../extension/jobs.js');
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise}};
const tick=()=>new Promise(setImmediate);
const job=(id,start,end,file='a.typ')=>({id,start,end,file,revision:2,version:'base'});
test('parallel, reverse completion, overlap, cancel, release',async()=>{
 const q=queue.create(2),one=gate(),two=gate(),run=[];
 q.add(job('x',0,8),()=>{run.push('x');return one.promise});
 q.add(job('y',8,11),()=>{run.push('y');return two.promise});
 a.throws(()=>q.add(job('bad',7,9),()=>{}),/overlap/i);
 const z=q.add(job('z',12,20),()=>run.push('z'));await tick();a.deepEqual(run,['x','y']);a.equal(z.state,'queued');
 two.resolve('second');await tick();a.deepEqual(run,['x','y','z']);a.equal(q.items[1].answer,'second');
 q.cancel('x');one.resolve('late');await tick();a.equal(q.items[0].state,'cancelled');a.equal(q.items[0].answer,undefined);
 a.throws(()=>q.add(job('r',9,10),()=>{}),/overlap/i);
 q.settle('y','rejected');q.add(job('r',9,10),()=>1);await tick();a.equal(q.items.at(-1).answer,1);
});
test('unrelated document versions cannot be treated as nonoverlapping',()=>{
 const q=queue.create(2);q.add(job('x',0,8),()=>1);a.throws(()=>q.add({...job('y',12,15),version:'updated'},()=>1),/changed/i);
});
test('never rebase through a collision, but preserve a verified independent edit',()=>{
 const j={...job('y',8,11),text:'two'};a.deepEqual(queue.advance(j,{start:0,old:'one',next:'hello'}),{...j,start:10,end:13});a.equal(queue.advance(j,{start:6,old:'xxxtwo',next:'hello'}),null);
});test('same words at another offset or after a remote edit never authorize a write',()=>{
 const snapshot={file:'x.typ',version:'identity',start:0,end:4,text:'same',href:'p',line:'L1'};
 const selection={...snapshot};a.equal(queue.matches(snapshot,selection),true);
 for(const change of [{file:'y.typ'},{line:'L8'},{href:'p2'},{version:'remote'},{start:5,end:9},{text:'else'}])a.equal(queue.matches(snapshot,{...selection,...change}),false);
});
