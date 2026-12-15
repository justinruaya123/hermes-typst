// A candidate is not a write grant. Reconstruct a range only for an exact unchanged snapshot.
const TypstActivity=(()=>{
 const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
 const id=()=>crypto.randomUUID();
 function mount(api){
  const {$,on,kit,listen,indexEditor,same,info,refresh,session}=api;
  let queueLog=Promise.resolve(),showing=false,sequence=0,review=null;
  const memory=[],jobs=TypstJobs.create(2,changed);
  function changed(j){
   const n=jobs.items.filter(TypstJobs.active).length;
   $('activity').dataset.count=String(n);$('activity').title=n?`Changes · ${n} pending`:'Changes';
   $('badge').textContent=String(n+kit.snapshot().length||'');
   if(showing)paint();
   if(['ready','failed','cancelled'].includes(j.state))record(j.state==='ready'?'proposed':j.state,j,j.text,j.answer||'');
  }
  function record(action,target,old='',next='',after=null){
   const state=session();if(!state.granted||!state.revision)return;
   const file=target.file||kit.fileName(target.editor)||'';
   const e={action,id:id(),job:target.id||review?.id||'',thread:target.thread??review?.thread??state.threadId??'',scope:target.scope||'selection',file,lines:target.lines||target.line||'',old,next,start:target.start||0,time:Date.now()/1000};
   memory.unshift(e);if(memory.length>100)memory.pop();if(showing)paint();
   queueLog=queueLog.then(async()=>{
    if(after!=null&&file){e.hash=await hash(file+'\n'+after);e.checkpoint=true}
    if(!same())return;
    for(let i=0;i<4;i++)try{await api.request('logEdit',{event:e,revision:state.revision});return}catch(error){
     if(!/requests are active/.test(error.message)||i===3)throw error;
     await new Promise(r=>setTimeout(r,600*(i+1)));
    }
   }).catch(()=>{e.unsaved=true;if(same())info('Change kept in this tab only.')} ).finally(()=>{if(showing&&same())paint()});
  }
  function mark(action,b,old,next,after=null,start=b?.start){
   if(!b)return;
   const meta=kit.describe(b);record(action,{file:b.file||meta.file,editor:b.editor,start,lines:meta.lines,scope:b.scope||review?.scope},old,next,after);
  }
  function complete({editor,before,after,start}){
   if(!Number.isSafeInteger(start)||typeof before!=='string'||typeof after!=='string'||after.length<=before.length)return;
   const suffix=after.slice(start,start+after.length-before.length);
   if(before.slice(0,start)+suffix+before.slice(start)!==after)return;
   record('completed',{editor,file:kit.fileName(editor),start,scope:'completion'},'',suffix,after);
  }
  function background(b,payload){
   const meta=kit.describe(b),file=meta.file;
   if(!file)throw Error('Unknown file. Use a foreground edit.');
   const j={id:id(),file,editor:b.editor,href:b.href,version:b.index.text,start:b.start,end:b.end,text:b.text,line:meta.lines,revision:payload.revision,scope:b.scope,thread:session().threadId||''};
   const job=jobs.add(j,async signal=>{
    if(!same()||j.revision!==session().revision)throw Error('Project changed.');
    const res=await api.request('ask',payload,signal);const value=res.answer.replace(/^```(?:typst|typ)?\s*\n([\s\S]*?)\n```$/i,'$1');
    if(value===j.text)throw Error('No changes.');return value;
   });record('started',job);return job;
  }
  function button(where,label,fn){const x=document.createElement('button');x.textContent=label;x.onclick=e=>{if(e.isTrusted)Promise.resolve().then(fn).catch(err=>info(err.message))};where.append(x)}
  function card(caption,old,next,expanded=false){
   const d=document.createElement('details'),s=document.createElement('summary');s.textContent=caption;d.append(s);d.open=expanded;
   for(const [text,cls] of [[old,'minus'],[next,'plus']])if(text!=null){const pre=document.createElement('pre');pre.className=cls;pre.textContent=text;d.append(pre)}
   $('activityItems').append(d);return d
  }
  let saved=[];
  function paint(){
   $('activityItems').replaceChildren();
   for(const j of jobs.items.filter(TypstJobs.active)){
    const d=card(`${j.file} · ${j.line} · ${j.state}`,j.text,j.answer,true);
    if(j.state==='ready')button(d,'Review',()=>open(j));
    if(j.state!=='reviewing')button(d,'Cancel',()=>jobs.cancel(j.id));
   }
   const state=session();let count=0;
   for(const e of [...memory,...saved.filter(s=>!memory.some(m=>m.id===s.id))]){
    if(e.thread&&e.thread!==state.threadId)continue;
    if(++count>70)break;
    const label=e.action[0].toUpperCase()+e.action.slice(1);
    const d=card(`${label} · ${e.file||'Source'} ${e.lines||''}${e.unsaved?' · tab only':''}`,e.old,e.next,e.action==='conflict'&&count===1);
    const details=async()=>e.old!=null?e:await api.request('patch',{eventId:e.id});
    if(e.old==null)button(d,'View diff',async()=>{const v=await details();const idx=Array.from($('activityItems').children).indexOf(d);Object.assign(e,v);paint();$('activityItems').children[idx]?.setAttribute('open','')});
    if(e.checkpoint)button(d,'Review revert',async()=>restore(await details()));
   }
   if(!$('activityItems').children.length)$('activityItems').textContent='No changes yet.';refresh();
  }
  function hide(){showing=false;sequence++;$('activityPane').hidden=true}
  async function show(){
   if(showing){hide();return}if(!session().granted)return;
   const token=++sequence;showing=true;$('activityPane').hidden=false;$('briefPane').hidden=true;paint();
   const r=await api.request('edits',{});if(same()&&token===sequence){saved=r.items;paint()}
  }
  function focusRange(editor,index,start,end){
   const range=index.range(start,end);editor.focus({preventScroll:true});
   const s=getSelection();s.removeAllRanges();s.addRange(range);
   if(indexEditor(editor).text!==index.text||s.toString()!==index.text.slice(start,end))throw Error('Target changed. No edit made.');
   return range
  }
  function open(j){
   if(!same()||j.state!=='ready'||session().busy||session().revision!==j.revision)return;
   const {editor}=j,index=indexEditor(editor),actual={editor,index,start:j.start,end:j.end,file:kit.fileName(editor),href:location.href,version:index.text,text:index.text.slice(j.start,j.end)};
   actual.line=kit.describe(actual).lines;
   if(!editor.isConnected||!TypstJobs.matches(j,actual)){
    jobs.settle(j.id,'conflict');record('conflict',j,j.text,j.answer);return info('Source changed. Proposal kept in Changes. Reselect to retry.');
   }
   const range=focusRange(editor,index,j.start,j.end);hide();j.state='reviewing';review=j;changed(j);api.review({...actual,range,scope:j.scope},j.answer);
  }
  async function restore(e){
   if(!same()||session().busy||!e.hash||!e.file)return;
   const editors=[...document.querySelectorAll('.cm-content[contenteditable=true],main[contenteditable=true]')].filter(el=>el.isConnected&&kit.fileName(el)===e.file);
   if(editors.length!==1)throw Error('Open the matching source file first.');
   const editor=editors[0],index=indexEditor(editor),start=e.start,end=start+e.next.length;
   if(await hash(e.file+'\n'+index.text)!==e.hash||index.text.slice(start,end)!==e.next||!same()||session().busy||!editor.isConnected||kit.fileName(editor)!==e.file||indexEditor(editor).text!==index.text)throw Error('Source changed since this checkpoint. Restore blocked.');
   const range=focusRange(editor,index,start,end);hide();api.review({editor,index,start,end,text:e.next,range,file:e.file,href:location.href,scope:'revert'},e.old);
  }
  function applied(b,start,old,next,after){
   mark(b.scope==='revert'?'reverted':'accepted',b,old,next,after,start);
   for(const j of jobs.items.filter(j=>j!==review&&TypstJobs.active(j)&&j.editor===b.editor&&j.version===b.index.text)){
    const change=TypstJobs.advance(j,{start,old,next});if(!change)continue;
    if(after.slice(change.start,change.end)!==j.text)continue;
    j.start=change.start;j.end=change.end;j.version=after;j.line=kit.describe({...j,index:indexEditor(b.editor)}).lines;
   }
  }
  function settle(status){if(review){jobs.settle(review.id,status);review=null}}
  on('activity',show);on('activityClose',hide);
  return {show,hide,mark,complete,applied,background,settle,dispose:()=>jobs.close()};
 }
 return {mount};
})();
