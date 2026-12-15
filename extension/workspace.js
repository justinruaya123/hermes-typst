// Read explicitly identified standards only. Never walk private app internals or download a project.
const TypstWorkspace=(()=>{
 const guidePath=s=>typeof s==='string'&&/^(?:AGENTS\.md|(?:(?:\.agents|\.hermes)\/)?skills\/(?:[a-zA-Z0-9_-]{1,64}\/){1,2}SKILL\.md)$/.test(s);
 function scriptChanges(before,rows,checked){
  const result=[...before];for(const row of rows)if(checked.has(row.target)){
   if(result.some(x=>x.target===row.target))throw Error(row.target+' is already staged. Undo it first.');result.push(row);
  }
  return result;
 }
 function mount(api){
  const {$,on,call,info,same,listen,approve,refresh}=api;
  let webPin='',pending=null,webFiles=Object.create(null),seen='',generation=0,problems='',scanTimer,dirty=false;
  const label=t=>{$('workStatus').textContent=t;refresh()};
  function choices(names){
   const s=$('skills');s.replaceChildren(new Option('Auto',''),new Option('No automatic skills','-'));
   for(const n of names)s.add(new Option(n,n));api.resetPin();
  }
  function reset(){
   generation++;webPin='';pending=null;problems='';dirty=false;
   for(const id of ['projectSummary','webPreview','batchList','workStatus'])$(id).replaceChildren();
   $('trustWeb').hidden=true;if(api.state())choices(api.state().skills);
  }
  function current(){return api.files()||(Object.keys(webFiles).length?webFiles:null)}
  function context(question=''){
   if(dirty)throw Error('Project guidance changed. Review Project context first.');
   const refs=/(?:^|\s)@(?:workspace|problems|file:|folder:)/.test(question);
   if(refs&&!api.files())throw Error('Attach a snapshot for workspace references.');
   return {files:webPin||refs?current():null,webPin,entry:$('entry').value,problems:question.includes('@problems')?problems:''};
  }
  async function scan(bundle){
   const version=++generation;pending=null;webPin='';$('trustWeb').hidden=true;$('webPreview').textContent='';
   const r=await api.request('workspace',{files:bundle});if(version!==generation||!same()||bundle!==current())return;
   $('projectSummary').textContent=r.summary||'';
   if(!r.paths.length){label('No web standards found in this snapshot.');return}
   pending={...r,bundle};$('webPreview').textContent=r.preview;$('trustWeb').hidden=false;$('trustWeb').textContent='Use reviewed guidance';
   label('Review before enabling · '+r.paths.join(', '));
  }
  function visible(){
   const paths=new Set();
   for(const n of document.querySelectorAll('[data-file-path], [role=treeitem], [aria-label="Files"] [title], aside [title], aside [role=button], [role=tree] button')){
    if(n.closest('[contenteditable]'))continue;
    for(const val of [n.dataset.filePath,n.title,n.getAttribute('aria-label'),n.textContent?.trim()])if(guidePath(val))paths.add(val);
   }
   return paths;
  }
  function openFile(){
   const active=document.querySelectorAll('.cm-content[contenteditable=true],main[contenteditable=true]');if(active.length!==1)return;
   const el=active[0],name=el.closest('[data-file-path]')?.dataset.filePath||document.querySelector('[aria-selected=true][data-file-path]')?.dataset.filePath;
   const heads=[...document.querySelectorAll('header h1,h1,[role=heading]')].filter(n=>n.getBoundingClientRect().top<115&&n.getBoundingClientRect().top>=0);
   const breadcrumb=heads.map(h=>h.lastChild?.textContent.trim()).filter(guidePath);
   const path=name||(breadcrumb.length===1&&breadcrumb[0]==='AGENTS.md'?breadcrumb[0]:'');
   if(!guidePath(path)||el.closest('.cm-editor')?.querySelector('.cm-gap,.cm-foldPlaceholder'))return;
   const text=api.indexEditor(el).text;if(text.length>100000||!text.trim())return;
   const bytes=new TextEncoder().encode(text);let str='';for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));return [path,btoa(str)]
  }
  async function discover(){
   if(!same()||!api.state()||api.files())return;
   const paths=visible(),file=openFile();
   if(file&&webFiles[file[0]]!==file[1]){
    if(webPin){dirty=true;api.invalidate();choices(api.state().skills)}
    webFiles={...webFiles,[file[0]]:file[1]};
    if(Object.keys(webFiles).length>32){webFiles={};reset();label('Too many standards. Use a project archive.');return}
    await scan(webFiles);return;
   }
   const status=[...paths].sort().join(', ');
   if(status!==seen){seen=status;if(!webPin&&!pending)label(status?'Found '+status+'. Open it to preview, or attach a project backup.':'Open a standards file or attach a project backup.')}
  }
  function connect(){
   clearInterval(scanTimer);seen='';webFiles={};reset();
   const update=()=>discover().catch(e=>label(e.message));update();scanTimer=setInterval(update,1800);
   if(api.files())scan(api.files()).catch(e=>label(e.message));
  }
  on('trustWeb',async()=>{
   if(webPin){reset();api.invalidate();if(current())await scan(current());return}
   const old=pending;if(!old||old.bundle!==current())return;
   if(!await approve('Use these reviewed standards as text for this project in this tab? No scripts or automatic installation.','Enable'))return;
   if(old!==pending||!same()||old.bundle!==current())return;
   const checked=await call('workspace',{files:old.bundle,webPin:old.digest});
   if(!checked.trusted||old!==pending||old.bundle!==current())throw Error('Guidance changed. Review again.');
   webPin=old.digest;dirty=false;choices(checked.skills);api.invalidate();$('trustWeb').textContent='Disable web guidance';label('Active for this snapshot · '+checked.paths.join(', '));
  });
  function diagnostics(r){problems=r.ok?'':r.diagnostics||'';$('fixProject').hidden=!problems}
  function openBatch(prompt=''){
   api.options();$('batchInstruction').value=prompt;$('batchInstruction').hidden=false;$('batchInstruction').focus();refresh();
  }
  async function batch(fix){
   if(!api.files())throw Error('Attach a project snapshot first.');
   const targets=api.refs().filter(x=>x.endsWith('.typ'));
   if(!targets.length||targets.length>8)throw Error('Check one to eight .typ files.');
   if(fix&&!problems)throw Error('Compile this snapshot first.');
   if(!fix&&($('batchInstruction').hidden||!$('batchInstruction').value.trim()))return openBatch();
   const files=api.files(),prior=api.stages(),state=api.state(),v=generation;
   if(prior.some(x=>targets.includes(x.target)))throw Error('Undo overlapping staged changes first.');
   const question=fix?'Repair the compiler errors with minimal edits. @problems':$('batchInstruction').value;
   const args={...api.context(),...context(question),files,question,mode:'batch',source:'',targets,refs:[],history:[],approved_model:state.model};
   if(!await approve(`Send complete checked files to ${state.model} with approved project context and current brief?\n${targets.join('\n')}\nReview changes locally. No web writes.`,'Propose'))return;
   const stale=()=>!same()||v!==generation||files!==api.files()||state!==api.state()||JSON.stringify(prior)!==JSON.stringify(api.stages());
   if(stale())throw Error('Snapshot changed.');
   const result=await call('ask',args);if(stale())throw Error('Review the new snapshot.');
   const list=$('batchList');list.replaceChildren();if(!result.changes.length)return info('No changes suggested.');
   const selected=new Set();
   for(const row of result.changes){
    const d=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre'),box=document.createElement('input');box.type='checkbox';box.ariaLabel='Stage '+row.target;
    box.onchange=()=>box.checked?selected.add(row.target):selected.delete(row.target);
    summary.append(box,document.createTextNode(row.target));pre.textContent=TypstChanges.diff(row.source,row.replacement).filter(h=>h.changed).map(h=>'− '+h.old+'\n+ '+h.new).join('\n');d.append(summary,pre);list.append(d);
   }
   const stage=document.createElement('button');stage.textContent='Check and stage selected';stage.onclick=async e=>{
    if(!e.isTrusted||!selected.size)return;
    try{if(stale())throw Error('Snapshot changed.');const changes=scriptChanges(prior,result.changes,selected),entry=$('entry').value;
     const check=await call('check',{files,entry,changes});if(stale()||entry!==$('entry').value)throw Error('Snapshot changed.');
     if(!check.ok)return info(check.diagnostics);api.stage(changes);list.replaceChildren();diagnostics(check);info('Compiled and staged in ZIP only.');
    }catch(e){info(e.message)}
   };list.append(stage);refresh();
  }
  on('fixProject',()=>batch(true));on('batchProject',()=>batch(false));$('fixProject').hidden=true;
  return {context,connect,reset,scan,openBatch,diagnostics,dispose(){clearInterval(scanTimer);generation++}};
 }
 return {mount,guidePath,scriptChanges};
})();
if(typeof module!=='undefined')module.exports=TypstWorkspace;
