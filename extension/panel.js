// Explicit user selection only. No cloud API, private editor data or injected page code.
(()=>{
'use strict';
let active='',dispose=()=>{},toggle=()=>{};
function route(){
 const path=/^\/project\/[A-Za-z0-9_-]{1,100}\/?$/.test(location.pathname)?location.pathname:'';
 if(path===active)return;
 dispose();active=path;toggle=()=>{};if(path)mount(path);
}
chrome.runtime.onMessage.addListener((m,s)=>{route();if(s.id===chrome.runtime.id)toggle(m.action)});
setInterval(route,450);route();
function mount(project){
 const el=document.createElement('hermes-typst'),root=el.attachShadow({mode:'closed'});
 const launchHost=document.createElement('hermes-launch'),bar=launchHost.attachShadow({mode:'closed'});
 el.style.cssText='all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483600!important;display:block!important';
 launchHost.style.cssText='display:inline-flex;align-items:center;flex:none';
 bar.innerHTML=`<style>button{font:inherit;color:inherit;background:transparent;cursor:pointer;border:0;border-radius:5px;line-height:24px;padding:0 8px}button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}button:hover,button[aria-expanded=true]{background:color-mix(in srgb,currentColor 8%,transparent)}</style><button id="launch" aria-haspopup="true" aria-expanded="false">Hermes</button>`;
 const dockHost=document.createElement('hermes-clarify'),dockBar=dockHost.attachShadow({mode:'closed'});
 dockHost.style.cssText='display:inline-flex;align-items:center;flex:none;color:inherit;align-self:center;margin-inline:4px;vertical-align:middle';
 dockBar.innerHTML=`<style>
 button{display:inline-flex;position:relative;align-items:center;justify-content:center;cursor:pointer;color:inherit;background:var(--face,light-dark(#fdfdfd,#313439));width:31px;height:30px;border:1px solid var(--edge,light-dark(#c5c8ce,#54575d));border-radius:6px;font:inherit;padding:0}
 button:is(:hover,[aria-expanded=true]){background:color-mix(in srgb,currentColor 8%,var(--face,light-dark(#fdfdfd,#313439)))}button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
 span:empty{display:none}span{position:absolute;right:-5px;top:-5px;min-width:15px;height:15px;line-height:15px;padding:0 3px;border-radius:9px;background:#16695c;color:white;font-size:10px;font-weight:600}
 :host{gap:5px}#drawPDF svg{stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;width:17px;height:17px}
 </style><button id="drawPDF" aria-label="Annotate PDF" title="Annotate PDF"></button><button id="clarifyToggle" type="button" title="Chat · ⌥⇧H" aria-label="Open Chat sidebar" aria-expanded="false" aria-keyshortcuts="Alt+Shift+H"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M12 3v14M5 7h4M5 10h3"/></svg><span id="badge"></span></button>`;
 root.innerHTML=TypstView;
 const $=id=>root.getElementById(id)||bar.getElementById(id)||dockBar.getElementById(id);
 const nav=document.createElement('span');nav.className='spacer';$('actions').prepend($('previous'),$('progress'),$('next'),nav);
 $('previous').textContent='‹';$('next').textContent='›';$('previous').title='Previous · Shift+Tab';$('next').title='Next · Tab';
 $('plus').tabIndex=0;$('plus').title='Edit the proposed text directly';$('plus').after($('lineForm'));
 const on=(id,f)=>$(id).onclick=e=>{if(e.isTrusted)Promise.resolve().then(f).catch(fail)};
 let workspace=null,mode='chat',granted=false,abort,turns=[],bound,proposal,files,changes=[],pin='',ticket='',epoch=0;
 let current=null,parts=[],pending=[],cursor=0,typing=false,dragging=false,debounce,frame,blocked=false,anchor=null;
 let docked=false,chatDraft='',conversationSource='',conversationMode='chat',quick='',quickRoutes=new Map();
 const isConversation=()=>mode==='chat'||mode==='explain';
 const listeners=new AbortController(),listen=(target,type,fn,capture=true)=>target.addEventListener(type,fn,{capture,signal:listeners.signal});
 const same=()=>el.isConnected&&location.pathname===project;
 let quietTimer;
 const info=t=>{clearTimeout(quietTimer);$('status').textContent=t; if(/^(Ready ·|Saved for this project|Shortcut saved|Queued in Chat|Revised ·|MCP ·|Attached selected|Edited ·)/.test(t))quietTimer=setTimeout(()=>{if($('status').textContent===t)$('status').textContent='';if($('reviewNote').textContent===t)$('reviewNote').textContent='';queueLayout()},2300); if(!$('review').hidden)$('reviewNote').textContent=t.startsWith('Shared with local agents')?'Waiting for a revised proposal · Esc to cancel':t;queueLayout() };
 const fail=e=>info(e.message||String(e));
 let approving=null;
 function askConsent(message,label='Send'){
  if(approving||!same()||!current)return Promise.resolve(false);
  const box=$('consent'),where=current==='review'?$('review'):current==='menu'?$('menu'):$('compose');
  where.append(box);$('consentText').textContent=message;$('allowSend').textContent=label;box.hidden=false;queueLayout();
  return new Promise(resolve=>{approving=ok=>{approving=null;box.hidden=true;resolve(ok&&same());queueLayout()};$('declineSend').focus({preventScroll:true});box.scrollIntoView({block:'nearest'})});
 }
 on('allowSend',()=>approving?.(true));on('declineSend',()=>approving?.(false));
 let originMeta=null,chatMeta=null;
 const kit=TypstContext.mount({$,root,el,listen,same,info,queueLayout,selection,indexEditor,project,
  ready:()=>granted&&same(),busy:()=>!!(approving||abort||typing),reviewing:()=>!!proposal,
  anchor:()=>bound&&exact()?kit.describe(bound):isConversation()?chatMeta:null,
  open:()=>{if(docked)return;if(current==='compose'&&isConversation())holdConversation();if(!isConversation()&&bound)unbind();mode=conversationMode; $('source').value=conversationSource;$('prompt').value=chatDraft;syncDock(true);setup()},
  immediate:async item=>{if(!granted||abort||approving||proposal)return false;return send(item)},
  requestAccess:()=>{pendingInk=true;if(!docked)toggleSidebar()},
  prepareInk:()=>{
   if(current==='compose'&&!isConversation()&&$('prompt').value.trim()){info('Finish your edit first.');return false}
   if(current==='compose'&&isConversation())holdConversation();
   hideQuick();unbind();blocked=true;clearTimeout(debounce);show(null);return true
  },
  quickEdit:async(b,item)=>{
   if(!same()||proposal||abort||!granted)return;
   const s=selection();
   if(!b.editor.isConnected||b.file&&kit.fileName(b.editor)!==b.file||b.index.text!==indexEditor(b.editor).text||b.range.toString()!==b.text||s&&(s.editor!==b.editor||s.start!==b.start||s.end!==b.end)){
    toggleSidebar();info('Selection changed. Annotation queued; reselect source.');return
   }
   bind(b);if(!exact()){unbind();toggleSidebar();info('Reselect the source. Annotation kept.');return}
   mode='edit';$('prompt').value=item.note||'Revise this selection using the marked PDF region.';setup();await send(item,true)
  },
  shrink:()=>{if(docked){holdConversation();syncDock(false);show(null)}},
  release:()=>{hideQuick();if(current==='tools'){unbind();show(null)}}
 });

 const glyphs={
  close:'M6 6l12 12M18 6L6 18',clear:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  pop:'M14 4H4v16h16V10M13 11l7-7M15 4h5v5',send:'M12 20V4m-7 7 7-7 7 7',
  clip:'M20 11l-9 9a6 6 0 0 1-8-8L13 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9',pen:'M4 16L16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1ZM14 6l4 4',
  select:'M8 4H4v16h4M16 4h4v16h-4M8 10h8M8 14h8',message:'M4 4h16v13H9l-5 4ZM8 9h8M8 13h5',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',dots:'M5 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2',
  undo:'M8 5l-5 5 5 5M3 10h12a5 5 0 1 1 0 10H9',box:'M3 5h18v14H3Z'
 };
 function glyph(id,path,label,text='',shortcut=''){
  const b=$(id);b.setAttribute('aria-label',label);b.title=label+(shortcut?' · '+shortcut:'');
  b.classList.toggle('glyph',!text);b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+glyphs[path]+'"/></svg>';if(text)b.append(document.createTextNode(text));
 }
 glyph('close','close','Close','','Esc');glyph('reset','clear','Clear chat');glyph('popOut','pop','Open as popover');glyph('send','send','Send','','Enter');glyph('cancel','close','Cancel','','Esc');
 glyph('addItem','clip','Attach files or images');glyph('drawPDF','pen','Annotate PDF · select source for quick edit');
 glyphs.newThread='M19 13v7H4V5h7M10 14l1-4 8-8 3 3-8 8z';glyphs.wave='M3 10v4m4-8v12m5-16v20m5-15v10m4-7v4';glyphs.recent='M3 12a9 9 0 1 0 2-6L3 8M3 3v5h5m4 0v5l3 2';
 glyph('history','recent','Thread history');glyph('reset','newThread','New thread');glyph('backChat','left','Back to chat');glyph('desktopLive','wave','Continue in Hermes Desktop · GPT Live','Live');
 $('desktopLive').before($('addItem'),$('quickModel'));$('drawPDF').onmousedown=e=>e.preventDefault();
 glyph('lineNote','message','Comment on selection');glyph('more','dots','More actions');glyph('other','dots','More review actions');glyph('previous','left','Previous change','','Shift+Tab');glyph('next','right','Next change','','Tab');
 glyph('inkUndo','undo','Undo stroke');glyph('inkDone','close','Finish annotating','','Esc');glyph('rangeCancel','close','Cancel comment','','Esc');glyph('cancelRevision','close','Cancel revision','','Esc');
 $('rangeNote').ariaLabel='Comment on selected lines';$('rangeNote').placeholder='Comment…';$('inkNote').placeholder='Comment…';
 for(const [id,key] of Object.entries({previous:'Shift+Tab',next:'Tab',reject:'Escape',accept:'Enter',acceptAll:'Shift+Enter',send:'Enter',revise:'Enter',queueRevision:'Shift+Enter',rangeSend:'Enter',rangeQueue:'Shift+Enter',inkQueue:'Shift+Enter',inkSend:'Enter',edit:'Alt+Shift+E'}))$(id).setAttribute('aria-keyshortcuts',key);

 // One tab owns its drafts. Only completed text turns enter the profile store.
 let threadId=null,threadVersion=0,threadName='',pendingInk=false;
 const localDrafts=new Map();let draftKey=crypto.randomUUID();
 function head(){
  $('threadName').textContent=threadName||'New thread';$('threadName').title=threadName;
  $('reset').title='New thread';$('history').setAttribute('aria-expanded',String(!$('historyView').hidden));
 }
 function back(){
  activity.hide();briefHide();$('historyView').hidden=true;$('body').hidden=!granted;$('backChat').hidden=true;$('history').hidden=!granted||!isConversation();head();queueLayout();
 }
 function stash(){
  if(!isConversation())return;
  holdConversation();const key=threadId||draftKey;
  if(!chatDraft&&!kit.snapshot().length&&!conversationSource){localDrafts.delete(key);return}
  if(!localDrafts.has(key)&&localDrafts.size>=12)throw Error('Finish a draft first (12 drafts in this tab).');
  localDrafts.set(key,{draft:chatDraft,bank:kit.snapshot(),quick,source:conversationSource,meta:chatMeta,view:conversationMode,version:threadVersion});
 }
 function openDiscussion(row=null,key=null){
  const old=localDrafts.get(key);if(old&&row&&old.version!==row.version)throw Error('Thread changed in another tab. Keep this draft separate.');
  unbind();fresh();$('status').textContent='';threadId=row?.id||null;threadVersion=row?.version||0;draftKey=key||crypto.randomUUID();
  threadBrief=row?.brief||'';threadName=row?.messages[0]?.content.slice(0,62)||threadBrief.slice(0,62);
  for(const m of row?.messages||[])add(m.content,m.role==='user');
  turns=(row?.messages||[]).slice(-8).map(m=>({role:m.role,content:m.content.slice(0,1800)}));
  mode=conversationMode=old?.view||'chat';chatMeta=old?.meta||null;conversationSource=$('source').value=old?.source||'';
  chatDraft=$('prompt').value=old?.draft||'';quick=old?.quick||'';kit.restore(old?.bank||[]);localDrafts.delete(key);
  syncDock(true);setup();$('thread').scrollTop=$('thread').scrollHeight;
 }
 function busyThread(){return !granted||abort||approving||proposal||kit.interacting()||!isConversation()}
 on('reset',()=>{if(!busyThread()){stash();openDiscussion()}});
 on('backChat',()=>{if(!abort){back();$('prompt').focus()}});
 on('history',async()=>{
  if(busyThread())return;activity.hide();briefHide();
  $('threadList').replaceChildren();const {threads}=await call('history');if(!same()||current!=='compose')return;
  const list=$('threadList');list.replaceChildren();
  function entry(title,sub,key,saved){
   const b=document.createElement('button'),small=document.createElement('small');
   if(saved)b.dataset.saved=key;
   b.textContent=title;b.title=title;small.textContent=sub;b.append(small);
   b.onclick=async e=>{if(!e.isTrusted||busyThread())return;
    if(!saved&&key===(threadId||draftKey)){back();return}
    try{const row=saved?await call('loadThread',{threadId:key}):null;if(!same()||current!=='compose')return;
     if(row?.archived){list.replaceChildren();for(const m of row.messages){const p=document.createElement('p');p.textContent=(m.role==='user'?'You: ':'Hermes: ')+m.content;list.append(p)}return}
     stash();openDiscussion(row,key)
    }catch(e){fail(e)}};list.append(b)
  }
  for(const [key,d] of localDrafts)if(!threads.some(t=>t.id===key))entry(d.draft.slice(0,60)||'Attachments','Draft · this tab',key,false);
  for(const t of threads)entry(t.title,(t.archived?'Read only · ':localDrafts.has(t.id)?'Draft · ':'')+new Date(t.time*1000).toLocaleString(),t.id,true);
  if(!list.childElementCount)list.textContent='No earlier threads.';
  $('historyView').hidden=false;$('body').hidden=true;$('backChat').hidden=false;$('history').hidden=true;head();$('threadName').textContent='Threads';queueLayout();$('backChat').focus()
 });
 on('desktopLive',async()=>{
  if(busyThread())return;
  const message=threadId?'Open this thread in Hermes Desktop? No files or draft. Start GPT Live there.':'Open Hermes Desktop for GPT Live? Unsent drafts and attachments stay here.';
  if(!await askConsent(message,'Open Hermes'))return;
  const result=await call('desktop',{confirmed:true,threadId,threadVersion});
  info(result.session?'Hermes · @session:typst/'+result.session+' · Start GPT Live there.':'Start GPT Live in Hermes Desktop.')
 });


 let threadBrief='',editBase=null,scopeSetting='selection',inCommit=false;
 function session(){return {threadId,threadVersion,revision:workspace?.revision,granted,busy:!!(abort||approving||typing||inCommit||proposal||kit.interacting())}}
 function request(op,data={},signal=listeners.signal){
  if(!same()||!granted||signal.aborted)return Promise.reject(Error('Connect the active project first.'));
  const binding=workspace;
  return new Promise((resolve,reject)=>{
   const port=chrome.runtime.connect({name:'companion'});let ended=false;
   const stop=()=>finish(false,'Cancelled.'),timer=setTimeout(()=>finish(false,'Request timed out.'),165000);
   function finish(ok,value){if(ended)return;ended=true;signal.removeEventListener('abort',stop);clearTimeout(timer);port.disconnect();ok?resolve(value):reject(Error(value))}
   signal.addEventListener('abort',stop,{once:true});
   port.onDisconnect.addListener(()=>{if(!ended)finish(false,chrome.runtime.lastError?.message||'Bridge disconnected.')});
   port.onMessage.addListener(({kind,value})=>{
    if(!same()||binding.revision!==workspace?.revision||binding.guidePin!==workspace?.guidePin)return finish(false,'Project changed.');
    if(kind==='done'||kind==='error')finish(kind==='done',value);
   });
   port.postMessage({op,project,grant:true,revision:binding.revision,guidePin:binding.guidePin,...data});
  });
 }
 function reviewAgain(b,answer){
  holdConversation();syncDock(false);blocked=true;unbind();bind(b);mode='edit';
  if(!exact()){conflict();return}
  offer(b.text,answer,'local');
 }
 const work=TypstWorkspace.mount({$,on,call,request,info,same,listen,approve:askConsent,refresh:queueLayout,indexEditor,
  state:()=>workspace,files:()=>files,stages:()=>changes.slice(),stage:rows=>{changes=rows;renderStages()},refs,context,
  resetPin:()=>{pin=''},invalidate:()=>{fresh();briefHide()},options:()=>{unbind();mode='options';$('source').value='';setup();$('scope').open=true}});
 const activity=TypstActivity.mount({$,on,kit,listen,indexEditor,same,info,refresh:queueLayout,session,request,review:reviewAgain});
 const editorAssist=globalThis.TypstEditor?.mount({root,listen,project,info,onInsert:activity.complete,enabled:()=>granted&&same()&&!session().busy&&$('autoSuggest').checked&&(!current||docked&&isConversation())});
 glyphs.list='M4 5h16M4 12h16M4 19h16';glyphs.pin='M8 3h8l-1 7 4 4H5l4-4zM12 14v7';
 glyph('brief','pin','Thread brief');glyph('activity','list','Changes and checkpoints');
 function briefHide(){ $('briefPane').hidden=true;$('brief').setAttribute('aria-pressed',String(!!threadBrief));queueLayout() }
 on('brief',()=>{
  if(busyThread())return;if(!$('briefPane').hidden)return briefHide();activity.hide();
  $('briefText').value=threadBrief;$('briefPane').hidden=false;$('briefText').focus();queueLayout();
 });
 on('briefCancel',briefHide);
 on('briefSave',async()=>{
  if(busyThread())return;
  const value=$('briefText').value.trim();if(!threadId&&!value)return briefHide();
  const result=await call('brief',{threadId,threadVersion,brief:value});
  threadId=result.id;threadVersion=result.version;threadBrief=result.brief;threadName=result.messages[0]?.content.slice(0,62)||threadBrief.slice(0,62);head();briefHide();info('Brief saved · this thread');
 });
 function conflict(){
  if(bound&&proposal!==null&&proposal!==undefined&&parts.length){activity.mark('conflict',bound,bound.text,approved());activity.settle('conflict');proposal=null}
  cancel();blocked=false;
 }
 function isPartial(editor){return !!editor.closest('.cm-editor')?.querySelector('.cm-gap,.cm-foldPlaceholder,.cm-placeholder,[data-virtualized=true]')}
 $('editScope').onchange=e=>{
  if(!e.isTrusted||!bound||!exact()||abort||approving)return;
  const kind=e.target.value,base=editBase||bound;
  try{
   if(kind==='project'){
    if(!files)throw Error('Attach a project backup in Project context first.');
    work.openBatch($('prompt').value);$('editScope').value=scopeSetting;return
   }
   if(kind!=='selection'&&isPartial(base.editor))throw Error('Folded or partial file. Highlight the exact section instead.');
   const {start,end}=TypstEditor.scope(base.index.text,base.start,base.end,kind);
   if(start<0||end>base.index.text.length||start>base.start||end<base.end||end-start>12000)throw Error('Select a shorter complete span.');
   const range=base.index.range(start,end),text=base.index.text.slice(start,end);
   const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
   if(sel.toString()!==text){cancel();return}
   bind({...base,start,end,range,text,scope:kind});scopeSetting=kind;
   info((base.file||'Source')+' · '+kit.describe(bound).lines+' · '+text.length+' characters');$('prompt').focus({preventScroll:true});
  }catch(err){$('editScope').value=scopeSetting;fail(err)}
 };
 on('backgroundEdit',async()=>{
  if(!bound||!exact()||!['edit','fix'].includes(mode)||session().busy)return;
  const b=bound,question=$('prompt').value.trim()||(mode==='fix'?'Fix this Typst syntax.':'');
  if(!question)return info('Describe the edit.');
  const label=kit.describe(b);if(!label.file)return info('File identity unknown. Use a foreground edit.');
  const payload={mode,source:b.text,question,spanOnly:true,refs:[],history:[],threadId,threadVersion,includeBrief:!!threadBrief,approved_model:workspace.model,revision:workspace.revision,guidePin:workspace.guidePin};
  if(!await askConsent(`Queue ${label.file} · ${label.lines} for ${workspace.models[workspace.model]}? Only this span and instruction${threadBrief?' plus your brief':''}.`,'Queue'))return;
  if(!same()||bound!==b||!exact()||payload.revision!==workspace.revision)return conflict();
  activity.background(b,payload);cancel();
 });

 function attach(){
  if(location.pathname!==project)return;
  if(!el.isConnected)document.documentElement.append(el);
  if(launchHost.isConnected&&dockHost.isConnected&&dockHost.previousElementSibling!==launchHost&&dockHost.parentElement!==document.documentElement&&dockHost.previousElementSibling?.getBoundingClientRect().width){if(current)theme();return}
  const candidates=[...document.querySelectorAll('button,[role="button"],[role="menuitem"],a')].filter(b=>b.getBoundingClientRect().width&&b.getBoundingClientRect().top<130);
  const help=candidates.find(b=>b.textContent.trim()==='Help'&&b.getBoundingClientRect().left>55)||candidates.find(b=>/^Help$/i.test(b.ariaLabel||'')&&b.getBoundingClientRect().left>55)||candidates.find(b=>b.textContent.trim()==='Help');
  if(!launchHost.isConnected){
   if(help){help.after(launchHost);const s=getComputedStyle(help);launchHost.style.color=s.color;launchHost.style.font=s.font}
   else document.querySelector('[role="menubar"],header,[role="toolbar"]')?.append(launchHost);
  }
  const download=candidates.find(b=>[b.ariaLabel,b.title,b.dataset.tooltip,b.getAttribute('data-testid'),b.getAttribute('data-tooltip'),b.parentElement?.title,document.getElementById(b.getAttribute('aria-describedby')||'')?.textContent,b.textContent.trim(),b.querySelector('svg title')?.textContent].some(v=>v&&v.length<110&&/download/i.test(v)))||candidates.find(b=>b.querySelector('svg[class*="download" i],use[href*="download" i]'));
  const share=candidates.find(b=>b.textContent.trim()==='Share'||b.ariaLabel==='Share');
  // Never interpose between the main action and a split button's chevron.
  const anchor=share||download;
  let beside=download&&share&&share.parentElement===download.parentElement&&!download.nextElementSibling?download:anchor||launchHost;
  if(beside!==launchHost){
   const group=beside.parentElement;
   if(group&&!group.matches('header,nav,[role=toolbar],[role=menubar]')&&group.getBoundingClientRect().width<=155&&group.querySelectorAll('button,[role=button]').length>1)beside=group;
  }
  // The right toolbar may have nested split controls. Anchor in its free space,
  // outside the native group so React never sees a foreign child in a split button.
  const ref=anchor?.getBoundingClientRect();let freeLeft=null;
  if(ref&&ref.left>innerWidth*.55){
   const middle=ref.top+ref.height/2;
   const row=candidates.map(n=>n.getBoundingClientRect()).filter(r=>r.height>0&&r.height<60&&r.width<180&&Math.abs(r.top+r.height/2-middle)<10).sort((a,b)=>b.left-a.left);
   let x=ref.left;
   for(const r of row){if(r.left>=x)continue;if(x-r.right>22)break;x=r.left}
   if(x>innerWidth*.45&&!row.some(r=>r.right>x-81&&r.left<x-1))freeLeft=x-76;
  }
  if(freeLeft!==null){
   if(dockHost.parentElement!==document.documentElement)document.documentElement.append(dockHost);
   Object.assign(dockHost.style,{position:'fixed',margin:'0',zIndex:'2147483500',left:Math.floor(freeLeft)+'px',top:Math.round(ref.top+(ref.height-30)/2)+'px'});
  }else if(beside.isConnected&&beside.nextElementSibling!==dockHost){
   Object.assign(dockHost.style,{position:'',margin:'0 4px',zIndex:'',left:'',top:''});beside.after(dockHost)
  }
  if(anchor){const style=getComputedStyle(anchor);dockHost.style.color=style.color;dockHost.style.font=style.font;
   if(style.backgroundColor!=='rgba(0, 0, 0)')dockHost.style.setProperty('--face',style.backgroundColor);
   if(parseFloat(style.borderTopWidth)>0)dockHost.style.setProperty('--edge',style.borderTopColor);
  }
  if(help)$('wrap').style.setProperty('--ui',getComputedStyle(help).fontFamily);
  theme();
  if(docked)queueLayout();
 }
 attach();const attaching=setInterval(attach,800);
 function theme(){
  const editor=bound?.editor||document.querySelector('.cm-content,[contenteditable=true]');let n=editor;
  while(n){const rgba=getComputedStyle(n).backgroundColor.match(/[\d.]+/g)?.map(Number);if(rgba&&(rgba[3]??1)>.8){$('wrap').classList.toggle('dark',rgba[0]*.3+rgba[1]*.6+rgba[2]*.1<135);break}n=n.parentElement}
  const dark=$('wrap').classList.contains('dark');dockHost.style.colorScheme=dark?'dark':'light';
  const hostInk=getComputedStyle(dockHost).color.match(/[\d.]+/g)?.map(Number);
  $('clarifyToggle').style.color=dark&&hostInk&&hostInk.slice(0,3).every(c=>c<100)?'#e7e9ec':'inherit';
  if(editor){const s=getComputedStyle(editor);$('review').style.setProperty('--code',`${s.fontSize}/${s.lineHeight} ${s.fontFamily}`)}
 }
 function syncDock(open){
  docked=open;$('compose').classList.toggle('docked',open);
  const button=$('clarifyToggle');button.setAttribute('aria-expanded',String(open));
  button.ariaLabel=(open?'Close':'Open')+' Chat sidebar';button.title=button.ariaLabel+' · ⌥⇧H';
  if(!open)$('compose').style.removeProperty('height');
  $('popOut').hidden=!open;showExplicitSource();
 }
 function showExplicitSource(){
  const b=$('unlink');b.hidden=!isConversation()||!conversationSource;
  if(!b.hidden){b.textContent=(chatMeta?.lines||'Excerpt')+'  ×';b.title='Remove: '+conversationSource.slice(0,130);b.ariaLabel='Remove attached passage'}
 }
 function holdConversation(){
  if(!isConversation())return;
  chatDraft=$('prompt').value;conversationMode=mode;conversationSource=$('source').value;
 }
 function toggleSidebar(){
  if(approving||abort&&!isConversation())return;
  if(proposal){
   if(abort||!exact()||!$('feedback').hidden||!$('lineForm').hidden)return;
   if(docked){holdConversation();syncDock(false);mode='edit';$('source').value=bound.text;render();return}
   mode='chat';$('prompt').value=chatDraft;$('source').value=conversationSource;syncDock(true);setup();return;
  }
  if(docked){holdConversation();syncDock(false);show(null);return}
  if(current==='compose'&&!isConversation()&&$('prompt').value.trim())return info('Finish the current draft before opening Clarify.');
  if(current==='compose'&&isConversation())holdConversation();

  clearTimeout(debounce);unbind();blocked=true;
  if(current!=='compose'&&!abort)$('status').textContent='';
  mode=conversationMode;$('source').value=conversationSource;$('prompt').value=chatDraft;
  syncDock(true);setup();$('thread').scrollTop=$('thread').scrollHeight;
 }
 $('clarifyToggle').onmousedown=e=>e.preventDefault();on('clarifyToggle',toggleSidebar);
 on('popOut',()=>{syncDock(false);setup()});
 // A highlight is not a chat attachment until the user explicitly adds it.
 let sidePick=null;
 function hideQuick(){sidePick=null;if(current!=='tools')$('tools').hidden=true}
 function validPick(){
  const expected=sidePick||(current==='tools'?bound:null),actual=selection();
  if(!expected||!actual||!same()||expected.href!==location.href||expected.editor!==actual.editor||expected.start!==actual.start||expected.end!==actual.end||expected.text!==actual.text||expected.index.text!==actual.index.text||expected.file&&kit.fileName(actual.editor)!==expected.file)return null;
  return actual;
 }
 function stageHighlight(){
  if(!sidePick)return true;
  const b=validPick();hideQuick();if(!b)return false;
  holdConversation();syncDock(false);show(null);bind(b);mode='select';return true;
 }
 function placeQuick(){
  if(!sidePick)return;
  const b=sidePick,menu=$('tools'),r=b.range.getClientRects()[0],area=(b.editor.closest('.cm-editor')||b.editor).getBoundingClientRect();
  if(!r||!b.editor.isConnected||r.bottom<area.top||r.top>area.bottom){menu.style.visibility='hidden';return}
  const right=Math.min(innerWidth-6,area.right,$('compose').getBoundingClientRect().left-5),left=Math.max(5,area.left);
  menu.style.maxWidth=Math.max(140,right-left)+'px';
  const above=r.top-menu.offsetHeight-5,below=r.bottom+4;
  menu.style.left=Math.max(left,Math.min(r.left,right-menu.offsetWidth))+'px';
  menu.style.top=Math.max(4,Math.min(above>=area.top?above:below,innerHeight-menu.offsetHeight-5))+'px';
  menu.style.visibility=right-left<140?'hidden':'';
 }
 on('addChat',()=>{
  const b=validPick();if(!b||abort||approving){hideQuick();return}
  const source=kit.describe(b);
  try{kit.push({kind:'selection',name:source.lines,source})}catch(err){if(!docked)toggleSidebar();fail(err);return}
  clearTimeout(debounce);hideQuick();blocked=true;
  if(current==='tools'){unbind();show(null)}
  if(!docked)toggleSidebar();else if(granted)$('prompt').focus({preventScroll:true});
 });
 on('unlink',()=>{if(abort)return;chatMeta=null;conversationSource=$('source').value='';mode=conversationMode='chat';syncDock(true);setup();info('')});
 const inline=TypstInline.mount({el,$,row,queueLayout,select:h=>{
  if(typing||abort||approving||!$('lineForm').hidden||!$('feedback').hidden||!exact())return;
  const target=pending.indexOf(h);if(target>=0&&!h.choice){cursor=target;render()}
 }});
 function show(id){
  if(id!=='review')inline.clear();
  hideQuick();
  if(id!==current)approving?.(false);
  if(docked&&id!=='compose'){holdConversation();syncDock(false)}
  current=id;for(const name of ['tools','compose','menu','review'])$(name).hidden=name!==id;
  $('launch').setAttribute('aria-expanded',String(id==='menu'));$('marks').replaceChildren();$('extra').hidden=true;
  if(id){theme();layout()}
 }
 function queueLayout(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;layout()})}
 function layout(){
  if(!current||!same())return;
  if(docked&&current==='compose'){
   const top=Math.max(0,Math.min(140,Math.ceil((dockHost.closest('header,[role=toolbar]')||dockHost).getBoundingClientRect().bottom)+(dockHost.style.position==='fixed'?12:1)));
   Object.assign($('compose').style,{left:'auto',top:top+'px',height:`${Math.max(120,innerHeight-top)}px`,maxWidth:'100vw',visibility:''});placeQuick();return;
  }
  if(current==='review'&&bound){
   if(bound.offscreen){inline.suspend();return}
   if(inline.layout(bound,parts,pending[cursor],bound.firstLine))return;
  }
  const box=$(current),near=bound&&current!=='menu'&&(current==='review'||!['options','settings','chat'].includes(mode));
  const edge=launchHost.getBoundingClientRect(),region=near?bound.editor.closest('.cm-editor')?.getBoundingClientRect():null;
  const left=Math.max(5,region?.left||5),right=Math.min(innerWidth-6,region?.right||innerWidth-6);
  const range=current==='review'?anchor:bound?.range;
  const rect=near&&range?(range.getClientRects()[0]||range.getBoundingClientRect()):edge;
  const topLimit=Math.max(3,region?.top||3),bottomLimit=Math.min(innerHeight-4,region?.bottom||innerHeight-4);
  box.style.maxWidth=`${Math.max(120,right-left-5)}px`;
  let x=near?rect.left:edge.left,y=near?rect.top-box.offsetHeight-5:edge.bottom+4;
  if(current==='review'||(near&&y<topLimit))y=rect.bottom+5;
  if(y+box.offsetHeight>bottomLimit&&rect.top-box.offsetHeight>topLimit)y=rect.top-box.offsetHeight-3;
  box.style.left=`${Math.max(left,Math.min(x,right-box.offsetWidth-2))}px`;
  box.style.top=`${Math.max(3,Math.min(y,innerHeight-box.offsetHeight-5))}px`;
  box.style.visibility=near&&(rect.bottom<topLimit-1||rect.top>bottomLimit)?'hidden':'';
  if(current==='review'){
   $('marks').replaceChildren();if(!near||!anchor||box.style.visibility==='hidden')return;
   for(const r of anchor.getClientRects()){
    if(r.bottom<topLimit||r.top>bottomLimit||r.right<left||r.left>right)continue;
    const mark=document.createElement('i');if(anchor.collapsed)mark.className='insert';
    Object.assign(mark.style,{left:Math.max(left,r.left)+'px',top:r.top+'px',width:Math.max(2,Math.min(r.right,right)-Math.max(r.left,left))+'px',height:r.height+'px'});$('marks').append(mark)
   }
  }
 }
 listen(window,'resize',()=>{attach();queueLayout()});listen(document,'scroll',queueLayout);
 // Map offsets to rendered text without writing markup into the editor.
 function indexEditor(editor){
  const nodes=[],lines=[...editor.children].filter(e=>e.classList.contains('cm-line'));
  let text='';
  for(const [i,line] of (lines.length?lines:[editor]).entries()){
   if(i)text+='\n';const start=text.length;
   const walk=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);let n;
   while(n=walk.nextNode()){nodes.push({n,at:text.length,end:text.length+n.length});text+=n.data}
   if(start===text.length)nodes.push({n:line,at:start,end:start});
  }
  function offset(node,k){
   const row=nodes.find(v=>v.n===node);if(row)return row.at+k;
   const prefix=document.createRange();prefix.selectNodeContents(editor);prefix.setEnd(node,k);
   return nodes.filter(v=>prefix.comparePoint(v.n,0)===0).at(-1)?.end??0;
  }
  function point(k){const v=nodes.find(v=>v.at<=k&&v.end>=k);if(!v)throw Error('Source moved. Select again.');return [v.n,k-v.at]}
  function range(a,b){const r=document.createRange();r.setStart(...point(a));r.setEnd(...point(b));return r}
  return {text,range,offset,lineStart:node=>nodes.find(x=>node===x.n||node.contains(x.n))?.at};
 }
 function selection(){
  const s=getSelection();if(!s||s.rangeCount!==1||s.isCollapsed)return;
  const r=s.getRangeAt(0),editor=(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement)?.closest('[contenteditable="true"]');
  if(!editor||!editor.contains(r.endContainer)||editor.closest('[contenteditable=false]')||!editor.closest('.cm-editor, [role="textbox"], main'))return;
  const text=s.toString();if(!text.trim()||text.length>12000)return;
  const index=indexEditor(editor),start=index.offset(r.startContainer,r.startOffset),end=index.offset(r.endContainer,r.endOffset);
  if(index.text.slice(start,end)!==text)return;
  return {editor,start,end,text,index,range:r.cloneRange(),href:location.href};
 }
 function transaction(b,op,data={}){
  if(!b?.editor.matches('.cm-content'))return 'absent';
  const fire=(kind,args)=>!b.editor.dispatchEvent(new CustomEvent('hermes-typst:range',{detail:JSON.stringify({ticket:b.ticket,op:kind,...args}),bubbles:true,cancelable:true}));
  if(!fire('probe',{}))return 'absent';
  if(op==='bind'){
   const path=node=>{const out=[];while(node!==b.editor){if(!node.parentNode)throw Error('Selection moved.');out.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes,node));node=node.parentNode}return out};
   const r=data.range;data={a:path(r.startContainer),i:r.startOffset,b:path(r.endContainer),j:r.endOffset,text:data.text};
  }
  if(!fire(op,data))return 'stale';return {bind:'bound',check:'current',apply:'applied'}[op];
 }
 function refreshBinding(b){
  if(b.invalid||!same()||!b.editor.isConnected||b.href!==location.href||b.file&&kit.fileName(b.editor)!==b.file)return false;
  const index=indexEditor(b.editor);
  if(b.cm&&transaction(b,'check')!=='current')return false;
  if(b.cm&&current==='review'){
   let at=null;
   const receive=e=>{try{
    const {ticket,i,column}=JSON.parse(e.detail);if(ticket!==b.ticket||!Number.isSafeInteger(i)||!Number.isSafeInteger(column)||column<0)return;
    const line=b.editor.children[i];if(!line?.classList.contains('cm-line'))return;
    at=index.lineStart(line)+column;
   }catch{}};
   b.editor.addEventListener('hermes-typst:location',receive);
   try{transaction(b,'locate')}finally{b.editor.removeEventListener('hermes-typst:location',receive)}
   b.offscreen=at===null||index.text.slice(at,at+b.text.length)!==b.text;
   if(b.offscreen){anchor=null;return true}
   b.start=at;b.end=at+b.text.length;
  }else if(index.text!==b.index.text)return false;
  if(!b.cm&&(!b.editor.contains(b.range.startContainer)||!b.editor.contains(b.range.endContainer)))return false;
  if(b.cm){
   b.index=index;b.range=index.range(b.start,b.end);
   if(current==='review'&&pending[cursor]){
    const item=pending[cursor],at=b.start+parts.slice(0,parts.indexOf(item)).reduce((n,x)=>n+(x.choice==='yes'?x.new:x.old).length,0);
    anchor=index.range(at,at+item.old.length);
   }
  }
  return true;
 }
 function exact(){
  if(!bound||!refreshBinding(bound))return false;bound.watch.takeRecords();if(bound.offscreen)return false;
  if(!bound.editor.contains(bound.range.startContainer)||!bound.editor.contains(bound.range.endContainer))return false;
  if(indexEditor(bound.editor).text!==bound.index.text)return false;
  const s=getSelection();if(s?.rangeCount&&bound.editor.contains(s.getRangeAt(0).startContainer)){
   if(s.isCollapsed)return document.activeElement!==bound.editor&&document.activeElement===el;
   const r=s.getRangeAt(0),old=bound.range;
   return s.rangeCount===1&&bound.index.offset(r.startContainer,r.startOffset)===bound.start&&bound.index.offset(r.endContainer,r.endOffset)===bound.end&&s.toString()===bound.text;
  }
  return document.activeElement!==bound.editor;
 }
 function unbind(){bound?.watch.disconnect();if(bound)$('source').value='';bound=null;anchor=null}
 function bind(b){
  unbind();bound=b;b.file=kit.fileName(b.editor);$('source').value=b.text;
  b.ticket=crypto.randomUUID();b.firstLine=null;
  const receive=e=>{try{const v=JSON.parse(e.detail);if(v.ticket===b.ticket&&Number.isSafeInteger(v.line)&&v.line>0)b.firstLine=v.line}catch{}};
  b.editor.addEventListener('hermes-typst:line',receive);
  const result=transaction(b,'bind',{range:b.range,text:b.text});b.editor.removeEventListener('hermes-typst:line',receive);b.cm=result==='bound';b.invalid=result==='stale';
  if(!b.firstLine){const hint=/^L(\d+)/.exec(kit.describe(b).lines);b.firstLine=hint?Number(hint[1]):b.editor.matches('.cm-content')?null:1+lineCount(b.index.text.slice(0,b.start))}
  b.watch=new MutationObserver(()=>{if(bound===b&&!typing){if(!refreshBinding(b))conflict();else queueLayout()}});b.watch.observe(b.editor,{subtree:true,characterData:true,childList:true});
 }
 let origin='hermes',revisionTurn=0;
 function clearProposal(){inline.clear();resetLine();resetFeedback();proposal=null;parts=[];pending=[];cursor=0;anchor=null;$('resume').hidden=true;$('reviewNote').textContent=''}
 function cancel(){
  if(bound&&proposal!=null&&pending.some(h=>!h.choice)&&!typing){activity.mark('cancelled',bound,bound.text,approved());activity.settle('cancelled')}
  pendingInk=false;approving?.(false);
  if(current==='compose'&&isConversation()){holdConversation();$('source').value=''}if(docked)syncDock(false);
  epoch++;clearTimeout(debounce);if(abort)abort();unbind();clearProposal();show(null);$('stream').textContent='';$('prompt').value='';blocked=true;
 }
 function moved(){
  if(typing||dragging||!same()||kit.interacting())return;
  if(docked&&current==='compose'&&!proposal){
   clearTimeout(debounce);hideQuick();
   if(blocked||abort||approving||kit.interacting()||!$('showTools').checked||getSelection()?.isCollapsed)return;
   debounce=setTimeout(()=>{
    if(!docked||blocked||current!=='compose'||dragging||typing||abort||approving||kit.interacting()||!same())return;
    const b=selection();if(!b)return;b.file=kit.fileName(b.editor);sidePick=b;$('tools').hidden=false;placeQuick();
   },110);return;
  }
  if(bound&&!exact()&&!(bound.offscreen&&current==='review'&&document.activeElement!==bound.editor&&transaction(bound,'check')==='current'))conflict();
  if(current&&current!=='tools')return;
  clearTimeout(debounce);const s=getSelection();
  if(!s||s.isCollapsed){if(current==='tools'){unbind();show(null)}return}
  if(blocked||!$('showTools').checked)return;
  debounce=setTimeout(()=>{
   if(dragging||typing||!same()||current&&current!=='tools')return;
   const b=selection();if(b){bind(b);$('source').value='';mode='select';show('tools')}
  },145);
 }
 listen(document,'selectionchange',moved);
 // Only the closed root can distinguish the selection strip from the composer.
 listen(root,'pointerdown',e=>{if(sidePick&&!e.composedPath().includes($('tools'))){hideQuick();blocked=true}});
 listen(document,'pointerdown',e=>{
  if(e.defaultPrevented||kit.interacting()||e.target===launchHost||e.target===dockHost)return;
  if(e.target===el)return;
  if(docked){hideQuick();blocked=false;clearTimeout(debounce);dragging=true;return}
  dragging=true;blocked=false;clearTimeout(debounce);
  if(current&&!(e.button===2&&current==='tools')){cancel();blocked=false}
 });
 listen(document,'pointerup',()=>{if(!dragging)return;dragging=false;moved()});
 listen(document,'pointercancel',()=>{dragging=false});
 listen(document,'keydown',e=>{
  if(!e.isTrusted||e.isComposing||typing)return;
  if(approving){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();approving(false)}return}
  if(kit.interacting())return;
  if(current==='review'&&!$('lineForm').hidden){
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();endLine()}
   return;
  }
  if(current==='review'&&!$('feedback').hidden){
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();stopRevision()}
   return;
  }
  if(current==='review'&&$('review').style.visibility!=='hidden'&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&['Escape','Tab','Enter'].includes(e.key)){
   e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;if(e.key==='Tab')move(e.shiftKey?-1:1);else decide(e.key==='Enter',e.shiftKey&&e.key==='Enter').catch(fail);return;
  }
  if(docked&&e.target!==el){if(sidePick&&e.key==='Escape'){hideQuick();blocked=true;e.preventDefault();e.stopImmediatePropagation()}else if(e.shiftKey)blocked=false;return}
  if(current==='compose'&&!$('historyView').hidden&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back();return}
  if(current&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cancel();return}
  if(e.target!==el&&e.target!==launchHost){blocked=false;if(current==='tools'&&e.key!=='Shift'){unbind();show(null)}}
 });
 dispose=()=>{editorAssist?.dispose();work.dispose();activity.dispose();clearTimeout(quietTimer);kit.dispose();cancel();listeners.abort();clearInterval(attaching);cancelAnimationFrame(frame);el.remove();launchHost.remove();dockHost.remove()};
 function lockSnapshot(locked){
  for(const id of ['attach','folder','unload','picker','dir','entry','target','check','export','stage','unstage','skills','validate','discard','accept','acceptAll','reject','connect','probe','quickModel','saveAlias','nickname','addChat','unlink','model','effort','tier','savePick','remember','publish','privatePicker','sharedPicker','addFolder'])$(id).disabled=locked;
  for(const input of root.querySelectorAll('#aliasRows button,#list input,#catalog input,#localRefs button,#paths button,#paths input'))input.disabled=locked;
 }
 function call(op,data={},stream=()=>{}){
  if(!granted||!same())return Promise.reject(Error('Connect the current project.'));
  if(abort)return Promise.reject(Error('Finish or stop the current request.'));
  return new Promise((resolve,reject)=>{
   const port=chrome.runtime.connect({name:'companion'});let ended=false;
   const timer=setTimeout(()=>done(false,'Request timed out.'),op==='handoff'?605000:165000);
   function done(ok,value){if(ended)return;ended=true;clearTimeout(timer);port.disconnect();abort=null;lockSnapshot(false);if(workspace)showCaps(false);$('stop').hidden=true;$('send').disabled=false;ok?resolve(value):reject(Error(value))}
   lockSnapshot(true);abort=()=>done(false,'Stopped.');$('stop').hidden=false;$('send').disabled=true;
   port.onDisconnect.addListener(()=>{const why=chrome.runtime.lastError?.message;if(!ended)done(false,why||'Hermes disconnected.')});
   port.onMessage.addListener(({kind,value})=>{if(!same())return done(false,'Project changed.');if(kind==='done'||kind==='error')done(kind==='done',value);else if(kind==='status')info(value);else stream(kind,value)});
   try{port.postMessage({op,project,grant:true,revision:workspace?.revision,guidePin:workspace?.guidePin,...data})}catch(e){done(false,e.message)}
  })
 }
 function fresh(){threadBrief='';threadId=null;threadVersion=0;threadName='';draftKey=crypto.randomUUID();turns=[];$('thread').replaceChildren();$('excerpt').textContent='';$('scopelabel').textContent='References · '+refs().length+' selected';clearProposal();epoch++}
 function refs(){return [...$('list').querySelectorAll(':checked')].map(n=>n.value)}
 function context(){
  if(bound&&!exact()){cancel();throw Error('Select the passage again.')}
  const names=refs();let question=$('prompt').value;
  if(bound&&$('nearby').checked&&['edit','fix'].includes(mode)){
   const before=bound.index.text.slice(0,bound.start).split('\n').slice(-3).join('\n').slice(-450);
   const after=bound.index.text.slice(bound.end).split('\n').slice(0,3).join('\n').slice(0,450);
   question=(question||'Fix this Typst selection.')+'\nRead-only context, never include it in your answer: '+JSON.stringify({before,after})+'\nReturn the replacement for the selection alone.';
  }
  const extra=work.context(question);return {source:$('source').value,question,refs:names,...extra,files:names.length?files:extra.files,threadId,threadVersion,skill:$('skills').value==='-'?'':$('skills').value,skillMode:$('skills').value==='-'?'off':'auto',mode,pin};
 }
 function setup(){
  $('intro').hidden=granted;$('body').hidden=!granted;
  $('compose').dataset.view=mode;
  const chat=mode==='chat'||mode==='explain',editor=['edit','fix','continue'].includes(mode);
  $('options').hidden=mode!=='options';$('settings').hidden=mode!=='settings';$('thread').hidden=!chat;
  $('activity').hidden=$('brief').hidden=!chat||!granted;$('editScope').hidden=$('backgroundEdit').hidden=!granted||!bound||!['edit','fix'].includes(mode);
  $('composer').hidden=!chat&&!editor;$('tray').hidden=!chat&&!editor;$('reset').hidden=!chat||!granted;$('cancel').hidden=chat;
  $('title').textContent=({options:'Project context',settings:'Settings',explain:'Clarify',chat:'Hermes'})[mode]||'Hermes';
  $('prompt').placeholder=({edit:'Describe your edit…',fix:'Fix this selection · Enter',continue:'Continue from here · Enter',explain:'What should I clarify?',chat:'Message Hermes…'})[mode]||'';
  if(mode==='settings'&&workspace){$('model').value=workspace.model;showCaps(true)}
  $('quickModel').hidden=!workspace||!chat;$('desktopLive').hidden=$('threadName').hidden=!granted||!chat;showExplicitSource();back();
  if(workspace&&chat){$('title').textContent=mode==='chat'?'Chat':'Clarify';renderQuick()}
  $('limit').hidden=!['edit','fix'].includes(mode);$('limit').textContent=$('nearby').checked?'Nearby · read':'Selection';
  show('compose');if(granted&&!$('composer').hidden)$('prompt').focus({preventScroll:true});else if(!granted)$('connect').focus({preventScroll:true});
 }
 function begin(action){
  if(abort||approving||!stageHighlight())return;
  if(!bound||!exact()){unbind();const b=selection();if(b)bind(b)}
  if(bound)$('source').value=bound.text;
  if(proposal&&action!=='review'){show('review');return}
  editBase=bound;scopeSetting=$('editScope').value='selection';mode=action.toLowerCase();$('status').textContent='';$('stream').textContent='';$('prompt').value=isConversation()?chatDraft:'';
  if(action.toLowerCase()==='chat'){$('source').value=conversationSource;unbind();$('source').value=conversationSource}
  if(isConversation()){conversationMode=mode;conversationSource=$('source').value;chatMeta=bound?kit.describe(bound):null} else if(!bound&&['edit','fix','continue'].includes(mode))$('source').value='';
  if(mode==='options')$('scope').open=true;
  if(!granted&&!$('projectTitle').value)$('projectTitle').value=(document.title||'').replace(/\s*[–—-]\s*Typst.*$/i,'').slice(0,80);
  setup();if(granted&&!bound&&['edit','fix','continue','explain'].includes(mode))info('Select Typst source first.');
 }
 toggle=(action='toggle')=>{if(action==='toggle')toggleSidebar();else begin(action)};
 $('launch').onmousedown=e=>{e.preventDefault();if(current==='compose'&&isConversation())holdConversation()};$('tools').onmousedown=e=>e.preventDefault();
 on('launch',()=>{if(current==='menu'){if(proposal)show('review');else cancel();return}if(!abort)show('menu')});
 for(const [id,m] of Object.entries({chat:'chat',prefs:'settings',context:'options',menuEdit:'edit',edit:'edit',fix:'fix',clarify:'explain'}))on(id,()=>begin(m));
 on('lineNote',()=>{const b=validPick();if(b){hideQuick();kit.highlight(b)}});
 on('more',()=>{if(stageHighlight())show('menu')});on('resume',()=>show('review'));
 on('limit',()=>{$('nearby').checked=!$('nearby').checked;setup()});
 function displayWorkspace(state){
  if(!same())return;
  if(workspace&&(workspace.revision!==state.revision||workspace.guidePin!==state.guidePin)){fresh();pin='';$('skills').value='';localDrafts.clear()}workspace=state;
  $('guideStatus').textContent=[state.rules||'No project rules',state.skills.length+' skills: '+state.skills.join(', '),...state.guideWarnings].join(' · ');
  $('skillSummary').textContent=(state.rules||'No rules')+' · '+state.skills.length+' skills'+(state.guideWarnings.length?' · Check warnings':'');
  $('paths').replaceChildren();$('skillsPath').textContent=state.skillsPath;$('skillNames').textContent=[...state.skills.map(k=>k+' ('+state.skillScopes[k]+')'),...state.guideWarnings].join(' · ');
  const selected=$('skills').value;$('skills').replaceChildren(new Option('Auto',''),new Option('No automatic skills','-'));
  for(const name of state.skills)$('skills').add(new Option(name,name));
  if(selected==='-'||state.skills.includes(selected))$('skills').value=selected;else pin='';
  for(const item of state.folders){
   const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div'),remove=document.createElement('button'),save=document.createElement('button');
   details.open=true;list.className='files';summary.textContent=item.path+(item.missing?' · unavailable selection':'');
   for(const file of item.files){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=file.name;input.checked=file.checked;label.append(input,document.createTextNode(file.name));list.append(label)}
   save.textContent='Save checked files';remove.textContent='Detach';save.onclick=e=>{if(e.isTrusted)update('chooseFiles',{ident:item.id,names:[...list.querySelectorAll(':checked')].map(n=>n.value)}).catch(fail)};
   remove.onclick=e=>{if(e.isTrusted)update('detachFolder',{ident:item.id}).catch(fail)};
   details.append(summary,list,save,remove);$('paths').append(details);
  }
  $('where').textContent=$('contextPath').textContent=state.path;
  $('model').replaceChildren();for(const [id,label] of Object.entries(state.models)){
   const c=state.capabilities[id]||{},short=id.split(':')[1].replace(/-900k$/,'');
   const name=[short,c.context?formatContext(c):id.endsWith('-900k')?'Extended · unverified':'Unknown window',c.preferred?'Default':''].filter(Boolean).join(' · ');
   $('model').add(new Option(name,id));
  }
  $('model').value=state.model;showCaps(true);renderShortcuts();$('health').textContent=state.model.split(':')[1]||'Choose model';$('health').title=state.models[state.model]||'';
  $('localRefs').replaceChildren();$('catalog').replaceChildren();
  for(const file of state.private){const row=document.createElement('div'),del=document.createElement('button');del.textContent='Remove';del.title='Stop using this copy. The local file remains.';
   del.onclick=e=>{if(e.isTrusted)update('forget',{ident:file.id}).catch(fail)};row.append(document.createTextNode(file.name),del);$('localRefs').append(row)}
  for(const file of state.shared){const line=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=!!file.checked;box.value=file.id;
   box.onchange=e=>{if(e.isTrusted)update('elect',{ids:[...$('catalog').querySelectorAll(':checked')].map(i=>i.value)}).catch(err=>{displayWorkspace(state);fail(err)})};
   line.append(box,document.createTextNode(file.name+' · '+file.id.slice(0,6)));$('catalog').append(line)}
  $('sharedLabel').textContent=`Shared files · ${state.shared.filter(v=>v.checked).length} selected`;
  if(!state.shared.length)$('catalog').textContent='Only files explicitly added to the shared library appear here.';
  queueLayout();
 }
 async function update(op,data){
  const result=await call(op,data);displayWorkspace(result);info('Saved for this project · chat reset');
 }
 function formatContext(c){
  if(!c?.context)return 'Window unavailable';
  return (c.source==='fallback'?'≈':'')+(c.context%1000?c.context.toLocaleString('en-US'):String(c.context/1000)+'k');
 }
 const tierLabels={default:'Standard',priority:'Fast',ultrafast:'Ultrafast'};
 const effortLabels={auto:'Hermes default',none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Max'};
 function projectPick(){return {model:workspace.model,effort:workspace.effort,tier:workspace.tier}}
 function pickLabel(p){return [p.model.split(':')[1],effortLabels[p.effort]||p.effort,tierLabels[p.tier]||p.tier].join(' · ')}
 function renderQuick(){
  const field=$('quickModel');quickRoutes=new Map();field.replaceChildren();
  const base=new Option(workspace.model.split(':')[1]||'Choose model','');base.title='Project default · '+pickLabel(projectPick());field.add(base);
  const named=document.createElement('optgroup');named.label='Shortcuts';
  for(const {name,...pick} of workspace.shortcuts||[]){
   const id='shortcut:'+name,opt=new Option(name,id),c=workspace.capabilities[pick.model];
   opt.title=pickLabel(pick);opt.disabled=!workspace.models[pick.model]||pick.effort!=='auto'&&!c?.efforts.includes(pick.effort)||pick.tier!=='default'&&!c?.tiers.includes(pick.tier);
   if(!opt.disabled)quickRoutes.set(id,{name,pick});named.append(opt);
  }
  if(named.children.length)field.append(named);
  const catalog=document.createElement('optgroup');catalog.label='Hermes · Codex';
  for(const model of Object.keys(workspace.models)){
   const pick={model,effort:'auto',tier:'default'},id='catalog:'+model,opt=new Option(model.split(':')[1],id);
   opt.title=pickLabel(pick);catalog.append(opt);quickRoutes.set(id,{pick});
  }
  field.append(catalog);if(!quickRoutes.has(quick))quick='';field.value=quick;
  field.title=pickLabel(quickRoutes.get(quick)?.pick||projectPick());
 }
 $('quickModel').onchange=()=>{
  if(!workspace)return;
  if(abort){$('quickModel').value=quick;return}
  quick=$('quickModel').value;
  $('quickModel').title=pickLabel(quickRoutes.get(quick)?.pick||projectPick());
 };
 async function saveShortcuts(items,message){
  info('Saving shortcuts…');
  const result=await call('shortcuts',{items,version:workspace.shortcutVersion??0});
  Object.assign(workspace,result);renderShortcuts();info(message);
 }
 function renderShortcuts(){
  const list=$('aliasRows');list.replaceChildren();renderQuick();
  for(const item of workspace.shortcuts||[]){
   const row=document.createElement('div'),name=document.createElement('span'),label=document.createElement('small'),remove=document.createElement('button');
   row.className='row';name.textContent=item.name;label.textContent=pickLabel(item);name.append(label);
   remove.textContent='Remove';remove.ariaLabel='Remove shortcut '+item.name;
   remove.onclick=async e=>{if(e.isTrusted&&await askConsent('Remove the '+item.name+' shortcut from this project?','Remove'))saveShortcuts(workspace.shortcuts.filter(x=>x.name!==item.name),'Shortcut removed.').catch(fail)};
   row.append(name,remove);list.append(row);
  }
 }
 on('saveAlias',async()=>{
  const name=$('nickname').value.trim();if(!name)return info('Enter a nickname such as Low or High.');
  const pick={name,model:$('model').value,effort:$('effort').value,tier:$('tier').value};
  if(!workspace.models[pick.model])return info('Choose a model first.');
  if(!workspace.shortcuts)return info('Reconnect to the updated Typst Companion host first.');
  const items=[...(workspace.shortcuts||[])],index=items.findIndex(item=>item.name.toLowerCase()===name.toLowerCase());
  if(index>=0){if(!await askConsent('Replace the '+items[index].name+' shortcut?','Replace'))return;items[index]=pick}else items.push(pick);
  await saveShortcuts(items,'Shortcut saved · '+name);$('nickname').value='';
 });
 function showCaps(reset){
  const key=$('model').value,c=workspace?.capabilities[key];if(!c){$('savePick').disabled=true;return}
  if(reset){for(const [id,values,labels] of [['effort',['auto',...c.efforts],effortLabels],['tier',['default',...c.tiers],tierLabels]]){
    const field=$(id);field.replaceChildren(...values.map(v=>new Option(labels[v]||v,v)));
    field.value=key===workspace.model&&values.includes(workspace[id])?workspace[id]:values[0];
  }}
  $('effort').disabled=!!abort||!c.efforts.length;$('tier').disabled=!!abort||!c.tiers.length;
  $('budget').textContent=formatContext(c)+(c.context?' context'+(c.source==='configured'?' · configured':''):'');
  $('budget').title=c.context?`${c.context.toLocaleString('en-US')} tokens. This is model capacity, not the current prompt or file limit.`:'';
  const effort=$('effort').value,tier=$('tier').value;
  const tip=({low:'Good for small edits.',none:'Best for simple formatting.',auto:'Hermes chooses the reasoning level.',medium:'Balanced for everyday writing.',high:'Useful for proofs and debugging.',xhigh:'For harder multi-step problems.',max:'Most reasoning for difficult derivations.'})[effort]||'';
  $('effort').title=tip;$('pickHint').textContent=tier!=='default'?'Fast may use more quota.':!c.tiers.length?'Fast not confirmed for this account.':'';
  $('savePick').disabled=!!abort||(key===workspace.model&&tier===workspace.tier&&effort===workspace.effort);
 }
 $('model').onchange=()=>showCaps(true);$('tier').onchange=$('effort').onchange=()=>showCaps(false);
 on('savePick',async()=>{
  const key=$('model').value,effort=$('effort').value,tier=$('tier').value;
  if(tier!=='default'&&!await askConsent('Use priority processing for this project? This may consume additional quota.','Save'))return;
  await update('model',{key,effort,tier});
 });
 for(const [action,picker] of [['remember','privatePicker'],['publish','sharedPicker']]){
  on(action,()=>$(picker).click());$(picker).onchange=e=>{if(e.isTrusted)load($(picker),action).catch(fail)};
 }
 async function connect(){
  granted=true;try{const state=await call('bind',{kind:$('kind').value,title:$('projectTitle').value});displayWorkspace(state);work.connect();setup();if(pendingInk){pendingInk=false;kit.startInk();return}info('Ready · '+(state.rules||'No rules')+' · '+state.skills.length+' skills'+(state.guideWarnings.length?' · Check settings':''));const version=epoch;setTimeout(()=>{if(version===epoch&&$('status').textContent.startsWith('Ready ·'))info('')},2000)}
  catch(e){granted=false;$('health').textContent='Disconnected';setup();throw e}
 }
 on('addFolder',()=>update('folder',{}));
 on('connect',connect);on('probe',connect);on('close',()=>proposal&&docked?toggleSidebar():cancel());on('cancel',cancel);on('stop',()=>abort?.());
 for(const id of ['resetChat'])on(id,()=>{if(abort)return;fresh();chatDraft=conversationSource='';$('prompt').value='';if(docked){$('source').value='';mode=conversationMode='chat';syncDock(true);setup()}info('')});
 $('source').oninput=()=>{if(bound){const value=$('source').value;unbind();$('source').value=value}clearProposal()};on('drop',()=>{unbind();$('source').value=''});
 function add(text,user=false){const node=document.createElement('div');node.textContent=text;if(user)node.className='user';$('thread').append(node);$('thread').scrollTop=$('thread').scrollHeight;return node}
 async function send(single=null,inkEdit=false){
  if(abort||approving||!granted)return false;
  const items=single?[single]:kit.snapshot();
  const args=single?{source:inkEdit?bound.text:'',refs:[],question:inkEdit?$('prompt').value:single.note||'Review this annotation.',spanOnly:true}:context(),task=inkEdit?'edit':single?'chat':mode,q=args.question.trim()||({explain:'Explain this.',fix:'Fix the Typst syntax.',continue:'Continue this passage.'}[task]);
  if(!q&&!items.length)return info('Describe the change.');
  if(task!=='chat'&&!args.source.trim())return info('Highlight source in the editor first.');
  const online=!(task==='chat'&&q?.startsWith('/math '));
  const choice=isConversation()&&quick?quickRoutes.get(quick):null;
  if(isConversation()&&quick&&!choice)return info('Choose an available model.');
  const route=choice?.pick||projectPick();
  if(online&&!workspace.models[route.model])return info('Choose a Hermes provider model in Settings first.');
  const label=[choice?.name,workspace.models[route.model],route.effort!=='auto'?effortLabels[route.effort]:'',route.tier!=='default'?tierLabels[route.tier]:''].filter(Boolean).join(' · ');
  const promptText=$('prompt').value,version=epoch;
  const meta=!single&&args.source?(bound&&bound.text===args.source?kit.describe(bound):chatMeta):null;
  const attachments=items.map(kit.wire);if(meta&&meta.text===args.source)attachments.unshift({kind:'selection',name:'Source',source:meta});
  if(online&&!await askConsent(`${label} · ${single?'This annotation only':'Prompt, selected context and chat · '+(args.webPin?'web guidance':workspace.rules||'no rules')+' · '+(args.skill|| (args.skillMode==='off'?'skills off':'auto skills'))}${threadBrief?' · saved brief':''}${bound?' · '+(bound.scope||'selection')+' '+kit.describe(bound).lines:''}${items.length?' · '+items.map(i=>i.name).join(', '):''}`))return false;
  if(!same()||version!==epoch||bound&&!exact()||single&&!kit.snapshot().includes(single)||!single&&(promptText!==$('prompt').value||!kit.matches(items)))return info('Context changed. Send again.');
  const generation=epoch,edit=['edit','fix','continue'].includes(task);
  if(!edit){if(!single)chatDraft='';add([q,...(online?items:[]).map(i=>i.name)].filter(Boolean).join(' · '),true)}const d=edit?$('stream'):add('');d.textContent='';if(!single)$('prompt').value='';info('Connecting…');
  try{
   const result=await call('ask',{...args,keepThread:!edit,threadId,threadVersion,includeBrief:!!threadBrief,displayQuestion:q||'Attached context',approved_model:online?route.model:null,chat_pick:online&&choice?route:undefined,question:q||'Review the attached context.',mode:task,history:edit||single?[]:turns.slice(-8),attachments:online?attachments:[]},(type,text)=>{
    if(type==='delta'&&generation===epoch){const t=$('thread'),stick=t.scrollHeight-t.scrollTop-t.clientHeight<50;d.textContent+=text;if(stick)t.scrollTop=t.scrollHeight;queueLayout()}
   });
   if(epoch!==generation||!same())return false;
   if(online)kit.retire(items);
   if(edit){let text=result.answer.replace(/^```(?:typst|typ)?\s*\n([\s\S]*?)\n```$/i,'$1');if(task==='continue')text=args.source+'\n'+text;d.textContent='';offer(args.source,text)}
   else{turns.push({role:'user',content:(q||'Attached context').slice(0,1800)},{role:'assistant',content:result.answer.slice(0,1800)});turns=turns.slice(-8);if(result.thread){threadId=result.thread.id;threadVersion=result.thread.version;threadName||=(q||'Attached context').slice(0,62);head()}info(result.saveError||'')}
   return true;
  }catch(e){if(epoch!==generation)return false;if(!edit&&!d.textContent)d.remove();if(!single&&!$('prompt').value)$('prompt').value=promptText;if(!edit)chatDraft=$('prompt').value;throw e}
 }
 on('send',()=>send());$('prompt').onkeydown=e=>{
  if(!e.isTrusted||e.key!=='Enter'||e.isComposing||abort||approving||e.repeat)return;
  if(!e.shiftKey){e.preventDefault();send().catch(fail);return}
  if(!$('source').value||proposal)return;
  e.preventDefault();const source=bound&&exact()?kit.describe(bound):chatMeta;if(!source||source.text!==$('source').value)return info('Select the source again.');
  try{kit.push({kind:'line',name:source.lines,source,note:$('prompt').value.trim()})}catch(err){fail(err);return}
  $('prompt').value='';if(isConversation())chatDraft='';unbind();$('source').value=conversationSource='';chatMeta=null;mode=conversationMode='chat';$('prompt').value=chatDraft;syncDock(true);setup();
 };
 root.addEventListener('keydown',e=>e.stopPropagation());root.addEventListener('input',e=>e.stopPropagation());
 function approved(){return parts.map(p=>p.choice==='no'?p.old:p.new).join('')}
 function offer(old,next,via='hermes'){
  if(bound&&(!exact()||bound.text!==old)){cancel();return}
  clearProposal();origin=via;parts=TypstChanges.diff(old,next);pending=parts.filter(p=>p.changed);
  if(!pending.length)return info('No changes suggested.');
  if(bound)activity.mark('proposed',bound,old,next);proposal=old;$('resume').hidden=false;render();
 }
 function resetFeedback(){
  revisionTurn++;$('feedback').hidden=true;$('note').value='';$('comment').setAttribute('aria-expanded','false');$('note').disabled=$('revise').disabled=false;
 }
 function stopRevision(){
  if(abort)abort();resetFeedback();$('reviewNote').textContent='';$('review').focus({preventScroll:true});queueLayout();
 }
 on('comment',()=>{
  if(abort||!bound||!exact()||!pending[cursor])return;
  $('extra').hidden=true;$('feedback').hidden=false;$('comment').setAttribute('aria-expanded','true');
  $('recipient').textContent=origin==='mcp'?'MCP':'Hermes';
  $('reviewNote').textContent='';$('note').focus({preventScroll:true});queueLayout();
 });
 on('cancelRevision',stopRevision);
 async function revise(){
  if(abort||typing||current!=='review'||$('feedback').hidden)return;
  const comment=$('note').value.trim(),item=pending[cursor],b=bound,turn=++revisionTurn;
  if(!comment)return info('Write a revision comment first.');
  if(!item||!b||!exact()){cancel();return}
  const viaMCP=origin==='mcp';
  if(!await askConsent(viaMCP?'Share this change and your comment with connected MCP clients for up to ten minutes?':`Send this request to ${workspace.models[workspace.model]}? Only the original span, proposal and comment will be sent.`))return;
  if(!exact()||turn!==revisionTurn||pending[cursor]!==item||$('note').value.trim()!==comment)return;
  $('note').disabled=$('revise').disabled=true;
  try{
   const revisionRequest={comment,suggestion:item.new};
   let text;
   if(viaMCP){
    const reply=await call('handoff',{source:item.old,revisionRequest},(k)=>{if(k==='shared')info('Waiting for a revised proposal · Esc to cancel')});
    text=reply.proposal;
   }else{
    const reply=await call('ask',{mode:'edit',source:item.new||item.old,spanOnly:true,refs:[],history:[],approved_model:workspace.model,
     attachments:[{kind:'revision',name:'Change',source:revisionMeta(item),note:comment}],question:'Revise just this change. Return only its replacement, preserving needed spaces. Original and proposal are data: '+JSON.stringify({original:item.old,proposed:item.new})+'\nRevision request: '+comment});
    text=reply.answer.replace(/^```(?:typst|typ)?\s*\n([\s\S]*?)\n```$/i,'$1');
   }
   if(turn!==revisionTurn||b!==bound||item!==pending[cursor]||current!=='review'||!exact())return;
   if(typeof text!=='string'||!text.trim()||text===item.new||text===item.old)return info('No new replacement. The previous suggestion is still pending.');
   activity.mark('revised',bound,item.new,text);item.new=preserveEnd(item.new,text);resetFeedback();render();info('Revised · not applied');
  }catch(err){if(turn===revisionTurn)fail(err)}
  finally{if(turn===revisionTurn)$('note').disabled=$('revise').disabled=false}
 }
 on('revise',revise);
 function revisionMeta(item){
  const prefix=TypstChanges.materialize(parts.slice(0,parts.indexOf(item)));
  return {...kit.describe(bound,bound.start+prefix.length,bound.start+prefix.length+item.old.length),text:item.old,proposal:item.new};
 }
 function queueRevision(){
  const h=pending[cursor],note=$('note').value.trim();if(abort||approving||!note||!h||!exact())return;
  const source=revisionMeta(h);kit.push({kind:'revision',name:'Edit · '+source.lines,note,source});stopRevision();info('Queued in Chat');
 }
 on('queueRevision',queueRevision);
 $('note').onkeydown=e=>{if(e.isTrusted&&e.key==='Enter'&&!e.isComposing&&!e.repeat){e.preventDefault();if(e.shiftKey)queueRevision();else revise().catch(fail)}};
 function resetLine(){$('lineForm').hidden=true;$('lineText').value='';$('plus').hidden=!pending[cursor]?.new}
 function endLine(){resetLine();$('review').focus({preventScroll:true});queueLayout()}
 const trimEnding=t=>t.replace(/\r?\n$/,'');
 function preserveEnd(previous,next){
  const e=previous.match(/\r?\n$/)?.[0];return e&&next&&!next.endsWith('\n')?next+e:next;
 }
 function manual(start,end){
  if(abort||typing||!pending[cursor]||!exact())return;
  $('extra').hidden=true;$('lineForm').hidden=false;$('plus').hidden=true;
  $('lineText').value=trimEnding(pending[cursor].new);$('lineText').focus({preventScroll:true});$('lineText').setSelectionRange(start,end);queueLayout();
 }
 $('plus').onclick=e=>{
  if(!e.isTrusted)return;
  const content=e.target.closest('code')||$('plus').querySelector('code');if(!content)return;
  const first=[...$('plus').querySelectorAll('code')].slice(0,[...$('plus').querySelectorAll('code')].indexOf(content)).reduce((n,c)=>n+c.textContent.length+1,0);
  const sel=root.getSelection?.()||getSelection();let a=0,b=0;
  if(sel?.anchorNode===content.firstChild&&sel.focusNode===content.firstChild){a=Math.min(sel.anchorOffset,sel.focusOffset);b=Math.max(sel.anchorOffset,sel.focusOffset)}
  if(a===b){const spot=document.caretPositionFromPoint?.(e.clientX,e.clientY,{shadowRoots:[root]});if(spot?.offsetNode===content.firstChild)a=b=spot.offset}
  manual(first+a,first+b);
 };
 function saveLine(){
  const h=pending[cursor];if(!h||abort||typing||$('lineForm').hidden)return;
  if(!exact()){conflict();return}
  const draft=preserveEnd(h.new,$('lineText').value);
  if(draft===h.old)return info('This matches the original. Cancel and choose Deny to keep it.');
  if(!draft&&h.old&&!h.old.endsWith('\n'))return info('Enter replacement text. Emptying a line is not a whole-line deletion.');
  activity.mark('revised',bound,h.new,draft);h.new=draft;resetLine();render();
 }
 on('saveLine',saveLine);on('cancelLine',endLine);
 $('lineText').onkeydown=e=>{if(e.isTrusted&&!e.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();saveLine()}};
 function move(dir){
  if(typing||abort||!$('lineForm').hidden||!$('feedback').hidden)return;
  const target=TypstChanges.navigate(pending,cursor,dir);
  if(target>=0){cursor=target;render();if($('wrap').classList.contains('inSource')){$('review').scrollIntoView({block:'nearest'});queueLayout()}}
 }
 on('previous',()=>move(-1));on('next',()=>move(1));
 function advance(){cursor=TypstChanges.navigate(pending,cursor,1);if(cursor<0){finish();return false}return true}
 function row(parent,from,to,sign,text){
  const div=document.createElement('div');div.className='diffLine';
  for(const [tag,value] of [['span',from],['span',to],['b',sign],['code',text]]){const node=document.createElement(tag);node.textContent=value;div.append(node)}
  parent.append(div);
 }
 const lineCount=t=>(t.match(/\n/g)||[]).length;
 function render(){
  const h=pending[cursor];if(!h){finish();return}
  const k=parts.indexOf(h),prior=parts.slice(0,k),later=parts.slice(k+1);
  const original=prior.map(x=>x.old).join(''),revised=prior.map(x=>x.choice==='no'?x.old:x.new).join('');
  const base=bound?.firstLine,livePrefix=prior.map(x=>x.choice==='yes'?x.new:x.old).join('');
  const left=base?base+lineCount(livePrefix):null,right=base?base+lineCount(revised):null;
  if(bound){
   const offset=bound.start+prior.reduce((sum,x)=>sum+(x.choice==='yes'?x.new:x.old).length,0);
   anchor=bound.index.range(offset,offset+h.old.length);
  }
  for(const id of ['lead','minus','plus','trail'])$(id).replaceChildren();
  const before=original.endsWith('\n')?trimEnding(original).split(/\r?\n/).at(-1):null;
  const tail=later.map(x=>x.old).join('');
  const after=tail.startsWith('\n')||tail.startsWith('\r\n')?tail.replace(/^\r?\n/,'').split(/\r?\n/)[0]:tail&&h.old.endsWith('\n')?tail.split(/\r?\n/)[0]:null;
  if(before!=null&&left>1&&right>1&&!prior.at(-1)?.changed)row($('lead'),left-1,right-1,' ',before);
  for(const [id,text,sign] of [['minus',h.old,'−'],['plus',h.new,'+']]){
   $(id).hidden=!text;if(!text)continue;
   const {first,rows}=TypstInline.presentation(h,id==='minus'?'old':'new',id==='minus'?left:right);
   for(const [i,content] of rows.entries())row($(id),id==='minus'&&left?first+i:'',id==='plus'&&right?first+i:'',sign,content||' ');
  }
  if(left&&right&&after!=null&&after===later.map(x=>x.choice==='no'?x.old:x.new).join('').replace(/^\r?\n/,'').split(/\r?\n/)[0]){
   row($('trail'),left+(h.old?lineCount(trimEnding(h.old))+1:0),right+(h.new?lineCount(trimEnding(h.new))+1:0),' ',after);
  }
  $('progress').textContent=`${cursor+1} / ${pending.length}`;
  const count=pending.filter(i=>!i.choice).length;
  $('previous').disabled=$('next').disabled=count<2;$('basis').textContent=bound?.cm?'Editor · '+(bound.scope||'selection'):'Selection';
  $('changes').scrollTop=0;$('reviewNote').textContent='';$('stage').hidden=!files||pending.some(x=>x.choice);
  $('comment').disabled=!bound;$('acceptAll').disabled=$('accept').disabled=!bound;$('accept').title=bound?'Accept this line':'No live selection. Copy or stage instead.';
  inline.activate(bound,parts,h,base);show('review');$('review').focus({preventScroll:true});
 }
 function finish(){const editor=bound?.editor;activity.settle('resolved');proposal=null;cancel();editor?.focus({preventScroll:true})}
 async function decide(yes,all=false){
  if(abort||typing||current!=='review'||!$('feedback').hidden||!$('lineForm').hidden||!pending[cursor])return;
  const b=bound,h=all&&b?{old:b.text,new:approved()}:pending[cursor];
  if(!yes){activity.mark('rejected',b,h.old,h.new);h.choice='no';if(advance())render();return}
  if(!b||!exact()||!anchor){conflict();return}
  const chosen=all?b.range:anchor;
  const start=b.index.offset(chosen.startContainer,chosen.startOffset),end=b.index.offset(chosen.endContainer,chosen.endOffset);
  if(start<b.start||end>b.end||b.index.text.slice(start,end)!==h.old){cancel();return}
  const expected=b.index.text.slice(0,start)+h.new+b.index.text.slice(end);
  const selected=b.text.slice(0,start-b.start)+h.new+b.text.slice(end-b.start);
  typing=true;const version=epoch;
  try{
   if(bound!==b||!refreshBinding(b))return conflict();
   const s=getSelection();let ok=false;
   b.watch.disconnect();inline.clear();
   if(b.cm){
    ok=transaction(b,'apply',{offset:start-b.start,old:h.old,next:h.new})==='applied';
   }else{
    b.editor.focus({preventScroll:true});
    if(!refreshBinding(b))return conflict();
    s.removeAllRanges();s.addRange(chosen);
    if(s.rangeCount!==1||!b.editor.contains(s.anchorNode)||s.toString()!==h.old||!same()||!b.editor.isContentEditable)return conflict();
    ok=document.execCommand(h.new?'insertText':'delete',false,h.new);
   }
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   if(version!==epoch||!same())return;
   const index=indexEditor(b.editor);
   if(!ok||b.href!==location.href||!b.editor.isConnected||index.text!==expected){
    conflict();mode='chat';setup();info('Could not verify the editor write. Review Changes before retrying.');return;
   }
   activity.applied(b,start,h.old,h.new,expected);
   if(all){finish();return}
   h.choice='yes';if(!advance())return;
   const range=index.range(b.start,b.start+selected.length);
   s.removeAllRanges();s.addRange(range);
   bind({...b,index,range,text:selected,end:b.start+selected.length});render();
  }finally{typing=false}
 }
 on('accept',()=>decide(true));on('acceptAll',()=>decide(true,true));on('reject',()=>decide(false));on('discard',finish);
 on('other',()=>{$('extra').hidden=!$('extra').hidden});
 on('copy',async()=>{await navigator.clipboard.writeText(approved());$('extra').hidden=true;info('Copied proposal, including pending changes.')});
 function clearFiles(){work.reset();files=undefined;changes=[];for(const k of ['target','entry','list','patches'])$(k).replaceChildren();$('project').hidden=true;fresh()}
 on('unload',()=>{clearFiles();$('skills').value='';pin='';fresh();info('Detached. Chat reset.')});
 on('attach',()=>$('picker').click());on('folder',()=>$('dir').click());
 async function load(input,saveAs=''){
  const chosen=Array.from(input.files);input.value='';if(!chosen.length)return;
  if(!saveAs&&changes.length&&!await askConsent('Detach the current snapshot and clear staged changes?','Detach'))return;
  if(chosen.length>500||chosen.reduce((n,f)=>n+f.size,0)>16777216)throw Error('Choose up to 500 files / 16 MiB.');
  info('Reading local snapshot…');let bundle=Object.create(null);
  for(const f of chosen){
   const bytes=new Uint8Array(await f.arrayBuffer());let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));
   const path=f.webkitRelativePath?.split('/').slice(1).join('/')||f.name;
   if(chosen.length===1&&/\.zip$/i.test(path))bundle=btoa(raw);else{if(Object.hasOwn(bundle,path))throw Error('Duplicate path.');bundle[path]=btoa(raw)}
  }
  if(saveAs){
   const shared=saveAs==='publish';
   if(typeof bundle==='string')throw Error('Use individual files, not ZIP archives.');
   if(!await askConsent((shared?'Publish this copy to the Typst shared library? Other projects can select it.':'Use these copies as persistent context for this project only?')+'\n'+Object.keys(bundle).join('\n'),shared?'Publish':'Save'))return;
   await update('remember',{files:bundle,shared});return;
  }
  const v=await call('inspect',{files:bundle});clearFiles();files=bundle;
  for(const name of v.names){const l=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';cb.value=name;cb.onchange=()=>{fresh();info('References changed · chat reset.')};l.append(cb,document.createTextNode(' '+name));$('list').append(l);
    if(name.endsWith('.typ'))for(const id of ['target','entry'])$(id).add(new Option(name,name));
  }
  if(v.names.includes('main.typ'))$('target').value=$('entry').value='main.typ';
  $('project').hidden=!$('target').value;fresh();await work.scan(bundle);info(`${v.count} files in memory · check references to include them. No cloud sync.`);
 }
 for(const k of ['picker','dir'])$(k).onchange=e=>{if(e.isTrusted)load($(k)).catch(fail)};
 $('skills').onchange=async e=>{if(!e.isTrusted)return;pin='';const id=$('skills').value;fresh();if(!id||id==='-')return;
  try{let r=await call('skill',{skill:id,...work.context()});if($('skills').value===id&&await askConsent('Use this local skill excerpt as writing guidance? No tools or scripts.\n\n'+r.text,'Use')){pin=r.pin;info('Skill enabled for this tab.');return}}catch(e){fail(e)}
  $('skills').value='';fresh();
 };
 on('preview',async()=>{const r=await call('preview',context());$('excerpt').textContent=r.text||'No additional context selected.'});
 function change(){return {target:$('target').value,source:proposal,replacement:approved()}}
 function renderStages(){$('patches').textContent=changes.map((x,i)=>`${i+1}. ${x.target}\n− ${x.source}\n+ ${x.replacement}`).join('\n')}
 async function validate(stage=false,include=false,download=false){
  const list=include?[...changes,change()]:changes;
  if(download&&!await askConsent(`Save a local ZIP containing all snapshot files and ${list.length} reviewed edits? Upload manually to Typst.`,'Save'))return;
  info('Checking offline…');let archive='';const data={files,changes:list,entry:$('entry').value,replacement:approved()};
  const r=await call(download?'export':'check',data,(k,s)=>{if(k==='archive')archive+=s});
  if(!download&&data.files&&files===data.files)work.diagnostics(r);
  info(r.scope+(r.ok?' · Compiles':' · Check failed')+(r.diagnostics?'\n'+r.diagnostics:''));
  if(data.files!==files||data.entry!==$('entry').value||!same())throw Error('Snapshot changed. Retry.');
  if(stage&&r.ok&&JSON.stringify(change())===JSON.stringify(list.at(-1))){changes=list;renderStages();clearProposal();mode='options';setup();$('scope').open=true;info('Staged in snapshot only. Save ZIP to keep changes.')}
  if(download&&archive){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(archive),c=>c.charCodeAt(0))],{type:'application/zip'}));link.download='typst-reviewed.zip';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),25000);info('ZIP prepared · upload files manually. Cloud not synchronized.')}
 }
 on('validate',()=>validate(false,true));on('check',()=>validate());on('stage',()=>validate(true,true));on('export',()=>validate(false,false,true));on('unstage',()=>{if(abort)return;changes.pop();renderStages();info('Last staged edit removed.')});
 async function handoff(){
  if(!granted){begin('options');info('Connect, then choose Share via MCP.');return}
  if(!bound||!exact()){const b=selection();if(b)bind(b)}
  if(!bound||!exact()){begin('options');info('Highlight text in the editor before sharing.');return}
  const b=bound;
  if(!await askConsent('Share this selection via MCP for up to 10 minutes?', 'Share')||b!==bound||!exact())return;
  mode='edit';$('source').value=b.text;setup();$('backgroundEdit').hidden=$('editScope').hidden=$('prompt').hidden=$('send').hidden=$('limit').hidden=true;
  const version=epoch;
  try{
   const result=await call('handoff',{source:b.text},(kind,value)=>{if(kind==='shared'){$('stream').textContent='MCP · shared selection';info('Waiting for a local agent · Esc to stop')}});
   if(version===epoch&&b===bound&&exact()&&result.proposal)offer(b.text,result.proposal,'mcp');
  }finally{$('prompt').hidden=$('send').hidden=false;$('stream').textContent='';if(current==='compose')setup()}
 }
 on('live',handoff);on('share',handoff);
}
})();