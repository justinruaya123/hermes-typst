const {test}=require('node:test'),a=require('node:assert/strict');
const {guidePath,scriptChanges}=require('../extension/workspace.js');
test('only exact root convention files are eligible',()=>{
 for(const s of ['AGENTS.md','.agents/skills/proof/SKILL.md','.hermes/skills/writing/math/SKILL.md','skills/local/SKILL.md'])a.ok(guidePath(s),s);
 for(const s of ['ref/AGENTS.md','.env','../AGENTS.md','AGENTS.md/x','./skills/a/SKILL.md','skills/../SKILL.md','.agents/skills/a/scripts/c.py'])a.equal(guidePath(s),false,s);
});
test('reviewed batch excludes denied targets, blocks a newer staged target',()=>{
 const rows=[{target:'b.typ',source:'old',replacement:'new'},{target:'c.typ',source:'hint',replacement:'other'}];
 a.deepEqual(scriptChanges([],rows,new Set(['b.typ'])),[rows[0]]);
 a.throws(()=>scriptChanges([rows[0]],rows,new Set(['b.typ'])),/already/);
});