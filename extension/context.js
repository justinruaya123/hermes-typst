// One closed shadow root per project. Nothing in this module writes Typst source.
const TypstContext=(()=>{
 const styles=`
 #compose,#review,#menu,#tools{z-index:4}#tray{min-width:0}#bank{display:flex;flex-wrap:wrap;gap:5px;max-height:118px;overflow:auto}#bank:empty{display:none}#tray button{font-size:12px;padding:4px 6px}
 .piece{display:inline-flex;max-width:100%;align-items:center;border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--hover)}.piece button:first-child{min-width:0;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}.piece img{height:26px;width:38px;object-fit:cover;vertical-align:middle;margin-right:4px}
 #itemEdit{max-height:32vh;overflow:auto;border-bottom:1px solid var(--line);padding:4px}#itemEdit img{max-width:100%;max-height:16vh;display:block;margin:auto}#itemEdit pre{font:12px/1.4 monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:12vh;overflow:auto}
 #inkGlass,#inkMarks,#lineMarks{position:fixed;inset:0;pointer-events:none;overflow:hidden}#inkGlass{touch-action:none;pointer-events:auto;cursor:crosshair;z-index:7}#inkGlass canvas,#inkMarks canvas{position:absolute;pointer-events:none}
 #inkBar,#lineCard{position:fixed;background:var(--bg);border:1px solid var(--line);border-radius:7px;pointer-events:auto;padding:5px;box-shadow:0 2px 8px #1625301c;z-index:8;max-width:calc(100vw - 16px)}#inkBar{width:min(365px,95vw)}#lineCard{width:395px}#inkBar .row,#lineCard .row{gap:3px;flex-wrap:wrap}#inkBar button,#lineCard button{font-size:12px;padding:4px 7px}#inkBar button[aria-pressed=true]{background:var(--hover);color:var(--accent)}#inkBar input,#lineCard textarea{width:100%;padding:6px;border:0;font:13px/1.5 system-ui;background:var(--bg);color:var(--fg)}#inkBar small,#lineCard small{font-size:11px;overflow-wrap:anywhere}#inkFeedback:empty{display:none}.rangeShade{position:absolute;pointer-events:none;background:#f2c53538;border-left:3px solid #daab2f}.rangeShade.saved{background:#f2c53512;border-left-color:#d9a020}
 .rangePin{position:fixed;pointer-events:auto;background:var(--bg);font-size:12px;max-width:330px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;color:var(--fg);border:1px solid var(--line);border-radius:4px;padding:4px 6px}
 #compose.docked #tray{flex:none}#tray .row{justify-content:flex-start}#compose.docked #thread{overflow:auto}#compose.docked #body{overflow:auto}#tray.over{outline:1px solid var(--accent)}#itemEdit:not([hidden])+.row{display:none}
 `;
 const make=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
 const button=(label,fn)=>{const b=make('button',label);b.type='button';b.onclick=e=>{if(e.isTrusted)fn()};return b};
 const distance=(a,b)=>Math.abs(a-b);
 const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
 const center=r=>r.top+r.height/2;
 const rectOf=n=>n.getBoundingClientRect();
 function visibleLines(editor){return [...editor.children].filter(n=>n.classList.contains('cm-line'))}
 function numberFor(line){
  if(!line)return null;
  const r=rectOf(line),numbers=line.closest('.cm-editor')?.querySelectorAll('.cm-lineNumbers .cm-gutterElement,.cm-gutters .cm-gutterElement')||[];
  const found=[...numbers].filter(n=>/^\d+$/.test(n.textContent.trim())&&rectOf(n).height&&distance(rectOf(n).top,r.top)<4);
  return found.length&&new Set(found.map(n=>n.textContent.trim())).size===1?Number(found[0].textContent.trim()):null;
 }
 function fileName(editor){
  const node=editor.closest('[data-file-path]')||document.querySelector('[role=tab][aria-selected=true],[data-file-path][aria-current=true],.file.active,.file.selected');
  const names=new Set([...document.querySelectorAll('h1 span,h1 b,h2 span,header strong,header b,[class*=breadcrumb] :is(b,strong,span),[aria-current=page],nav strong,body strong')].filter(x=>rectOf(x).top>=0&&rectOf(x).top<115&&rectOf(x).width&&!x.closest('[contenteditable]')).map(x=>x.textContent.trim()).filter(x=>/^[^<>\n]{1,200}\.typ$/i.test(x)));
  for(const h of document.querySelectorAll('h1,h2,[role=heading]'))if(rectOf(h).top>=0&&rectOf(h).top<112&&!h.closest('[contenteditable]')){const t=h.lastChild?.textContent?.trim();if(t&&/^[^<>\n]{1,200}\.typ$/i.test(t))names.add(t)}
  for(const val of [node?.dataset.filePath,node?.title,node?.textContent,editor.ariaLabel,names.size===1?[...names][0]:null,document.title]){
   const m=val?.trim().match(/(?:^|\s)([^\n|<>]{1,210}?\.typ)(?:$|\s)/i);if(m)return m[1].trim();
  }
  return '';
 }
 function describe(b,start=b.start,end=b.end){
  const text=b.index.text.slice(start,end),prefix=b.index.text.slice(0,start),local=prefix.split('\n').length;
  const rows=visibleLines(b.editor),n=numberFor(rows[local-1]);
  const last=local+text.replace(/\n$/,'').split('\n').length-1;
  const endN=numberFor(rows[last-1]);const exact=n&&endN;
  const first=exact?n:local,final=exact?endN:last;
  return {file:fileName(b.editor)||undefined,lines:(exact?'L':'visible L')+first+(final!==first?'–'+final:''),location:`${exact?'gutter':'rendered source only'} · column ${prefix.length-prefix.lastIndexOf('\n')} · offsets ${start}:${end} (rendered UTF-16)`,text};
 }
 function mount(api){
  const {$,root,el,listen,same,info,queueLayout,selection,indexEditor}=api;
  const shell=make('div');shell.innerHTML=`<div id="lineMarks"></div><div id="inkMarks"></div>
  <div id="lineCard" hidden><textarea id="rangeNote" rows="2" maxlength="2000" placeholder="Comment…"></textarea><div class="row"><small id="rangeName"></small><span class="spacer"></span><button id="rangeCancel">Cancel</button><button id="rangeQueue" title="Shift+Enter">Queue</button><button id="rangeSend" class="primary" title="Enter">Send</button></div></div>
  <div id="inkGlass" hidden></div><div id="inkBar" hidden><div class="row"><button id="boxTool">Box</button><button id="penTool">Pen</button><button id="inkUndo">Undo</button><span class="spacer"></span><button id="inkDone">Done</button></div><input id="inkNote" maxlength="2000" placeholder="Note…" aria-label="PDF annotation note"><div class="row"><small id="inkSource"></small><span class="spacer"></span><button id="inkQueue" title="Shift+Enter">Queue</button><button id="inkSend" class="primary" title="Enter">Send now</button></div><small id="inkFeedback" role="status"></small></div>`;
  $('wrap').append(shell);
  let bank=[],editing=null,ink=null,line=null,drag=null,disposed=false,frame=0,sequence=0;
  const safe=()=>!disposed&&same();
  const listenTo=(id,fn)=>$(id).onclick=e=>{if(e.isTrusted&&safe())Promise.resolve().then(fn).catch(err=>warn(err.message))};
  function warn(message){if(ink)$('inkFeedback').textContent=message;else if(line)$('rangeName').textContent=message;else info(message)}
  const wire=item=>{const {kind,name,source,data,box,note}=item;return {kind,name,source,data,box,note}};
  const snapshot=()=>bank.slice();
  function validate(list){if(list.length>11||list.reduce((n,x)=>n+(x.data?.length||0),0)>18000000)throw Error('Queue full. Send or remove items first.')}
  function push(x){if(!safe())return;validate([...bank,x]);bank.push(x);render();return x}
  function retire(batch){if(!safe())return;bank=bank.filter(x=>!batch.includes(x));if(batch.includes(editing))endEdit();render()}
  function endEdit(){editing=null;$('itemEdit').replaceChildren();$('itemEdit').hidden=true}
  function editItem(x){
   if(editing){$('itemNote')?.focus();return}
   const form=$('itemEdit');form.hidden=false;editing=x;
   if(x.thumb){const img=make('img');img.src=x.thumb;form.append(img)}
   if(x.source){form.append(make('small',[x.source.file,x.source.lines].filter(Boolean).join(' · ')),make('pre',x.source.text))}
   const field=make('textarea');field.rows=2;field.id='itemNote';field.maxLength=2000;field.value=x.note||'';field.placeholder='Note…';
   function save(){bank=bank.map(y=>y===x?{...x,note:field.value.trim()}:y);endEdit();render()}
   field.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Escape'){e.preventDefault();endEdit()}else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save()}};
   form.append(field,button('Cancel',endEdit),button('Save',save));field.focus();queueLayout()
  }
  function render(){
   $('bank').replaceChildren();for(const x of bank){const wrap=make('div');wrap.className='piece';const open=button(x.name,()=>editItem(x));open.title=[x.name,x.source?.file,x.source?.lines,x.note].filter(Boolean).join(' · ');
    if(x.thumb){const img=make('img');img.src=x.thumb;open.prepend(img)}
    const remove=button('×',()=>retire([x]));remove.ariaLabel='Remove '+x.name;wrap.append(open,remove);$('bank').append(wrap)
   }
   $('badge').textContent=bank.length?String(bank.length):'';$('badge').title=bank.length?bank.length+' queued':'';queueLayout();redraw()
  }
  const encode=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Cannot read file.'));r.readAsDataURL(file)});
  async function attachFiles(files){
   for(const file of files){
    if(!file.size||file.size>5800000||file.name.startsWith('.')||file.name.length>180)throw Error('Choose a nonempty file under 5.8 MB.');
    const image=/^image\/(jpeg|png|webp)$/.test(file.type);
    if(!image&&!/\.(pdf|typ|txt|bib|md|json|csv|yaml|yml|toml)$/i.test(file.name))throw Error('Choose PNG, JPEG, WebP, PDF or text.');
    let url;
    if(image){const pic=await createImageBitmap(file);try{const scale=Math.min(1,1800/Math.max(pic.width,pic.height));const c=make('canvas');c.width=Math.max(1,Math.round(pic.width*scale));c.height=Math.max(1,Math.round(pic.height*scale));const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(pic,0,0,c.width,c.height);url=c.toDataURL('image/jpeg',.91)}finally{pic.close()}}
    else url=await encode(file);
    push({kind:image?'image':'file',name:file.name,thumb:image?url:null,data:url.split(',')[1]});
   }
  }
  listenTo('addItem',()=>$('chatFiles').click());$('chatFiles').onchange=e=>{const files=[...e.target.files];e.target.value='';attachFiles(files).catch(e=>warn(e.message))};
  for(const id of ['tray','composer','thread']){
   $(id).ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();$('tray').classList.add('over')}};
   $(id).ondragleave=()=>$('tray').classList.remove('over');
   $(id).ondrop=e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();e.stopPropagation();$('tray').classList.remove('over');attachFiles([...e.dataTransfer.files]).catch(e=>warn(e.message))};
  }
  $('prompt').onpaste=e=>{if(!e.clipboardData.files.length)return;e.preventDefault();attachFiles([...e.clipboardData.files]).catch(e=>warn(e.message))};
  function sourceFor(){const b=selection();return b?describe(b):api.anchor()}
  function mark(r,saved=false){const n=make('i');n.className='rangeShade'+(saved?' saved':'');Object.assign(n.style,{left:r.left+'px',top:r.top+'px',height:r.height+'px',width:r.width+'px'});$('lineMarks').append(n)}
  function paintLine(l,saved,item){
   if(l.file&&fileName(l.editor)!==l.file)return;
   if(!l.first.isConnected||!l.last.isConnected||l.first.textContent!==l.startText||l.last.textContent!==l.endText)return;
   const a=rectOf(l.first),b=rectOf(l.last),bound=rectOf(l.editor.closest('.cm-editor')||l.editor);
   const top=Math.max(a.top,bound.top,0),bottom=Math.min(b.bottom,bound.bottom,innerHeight);
   if(bottom<=top)return;
   mark({top,left:bound.left,width:bound.width,height:bottom-top},saved);
   if(saved&&item&&!line&&!drag&&!api.reviewing()){
    const pin=button('✎',()=>{if(api.busy()||ink)return;api.open();editItem(item)});pin.className='rangePin';pin.title=item.name+' · '+item.note;pin.ariaLabel='Edit '+item.name;
    Object.assign(pin.style,{left:Math.max(3,bound.left-2)+'px',top:Math.max(top,bottom-19)+'px',width:'18px',height:'18px',minHeight:'0',padding:'0',fontSize:'11px'});$('lineMarks').append(pin)
   }
   if(!saved&&l===line){const card=$('lineCard');card.style.left=clamp(a.left,6,innerWidth-card.offsetWidth-6)+'px';card.style.top=clamp(bottom+card.offsetHeight<innerHeight?bottom+2:top-card.offsetHeight-3,4,innerHeight-card.offsetHeight-4)+'px'}
  }
  function openLine(b,first,last){
   if(!api.ready()){api.requestAccess();return}
   const meta=describe(b);api.release();
   line={editor:b.editor,file:meta.file,first,last,startText:first.textContent,endText:last.textContent,source:meta};$('rangeName').textContent=meta.lines;$('lineCard').hidden=false;$('rangeNote').value='';redraw();$('rangeNote').focus({preventScroll:true});
  }
  function highlight(b){if(!b)return;const closest=n=>(n.nodeType===1?n:n.parentElement).closest('.cm-line')||b.editor;openLine(b,closest(b.range.startContainer),closest(b.range.endContainer))}
  function closeLine(){line=null;drag=null;$('lineCard').hidden=true;redraw()}
  async function submitLine(now){if(!line||api.busy())return;
   const note=$('rangeNote').value.trim();if(!note){$('rangeNote').focus();return}
   const item={kind:'line',name:line.source.lines,note,source:line.source,range:line};push(item);closeLine();api.open();if(now)await api.immediate(item)
  }
  listenTo('rangeSend',()=>submitLine(true));listenTo('rangeQueue',()=>submitLine(false));listenTo('rangeCancel',closeLine);
  function matchRow(editor,y){return visibleLines(editor).find(row=>{const r=rectOf(row);return r.height&&r.top<=y&&r.bottom>y})}
  listen(document,'pointerdown',e=>{
   if(!e.isTrusted||!safe()||e.button!==0||ink||api.reviewing()||api.busy())return;
   const gutter=e.target.closest?.('.cm-drag-gutter,.cm-lineNumbers');if(!gutter)return;
   const editor=gutter.closest('.cm-editor')?.querySelector('.cm-content[contenteditable=true]');if(!editor)return;
   const first=matchRow(editor,e.clientY);if(!first)return;
   e.preventDefault();e.stopImmediatePropagation();if(line){$('rangeNote').focus();return}if(!api.ready()){api.requestAccess();return}
   drag={id:e.pointerId,editor,first,last:first,startText:first.textContent,endText:first.textContent};gutter.setPointerCapture(e.pointerId);redraw()
  });
  function rangeDrag(){if(!drag)return;const all=visibleLines(drag.editor),a=all.indexOf(drag.first),b=all.indexOf(drag.last);if(a<0||b<0)return;return a>b?{...drag,first:drag.last,last:drag.first,startText:drag.endText,endText:drag.startText}:drag}
  listen(document,'pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const row=matchRow(drag.editor,e.clientY);if(row){drag.last=row;drag.endText=row.textContent;redraw()}});
  listen(document,'pointercancel',()=>{drag=null;redraw()});
  listen(document,'pointerup',e=>{
   if(!drag||e.pointerId!==drag.id)return;e.preventDefault();e.stopImmediatePropagation();const d=rangeDrag();drag=null;redraw();if(!d)return;
   const {editor,first,last}=d,rows=visibleLines(editor),head=rows.indexOf(first),tail=rows.indexOf(last);
   const left=numberFor(first),right=numberFor(last);if(left&&right&&right-left!==tail-head)return warn('Select a contiguous visible range.');
   const start=rows.slice(0,head).reduce((n,r)=>n+r.textContent.length+1,0),text=rows.slice(head,tail+1).map(r=>r.textContent).join('\n');
   if(!text.trim()||text.length>12000)return warn('Select 1–12,000 characters.');
   const index=indexEditor(editor);if(index.text.slice(start,start+text.length)!==text)return warn('Source moved. Reselect the lines.');
   openLine({editor,index,start,end:start+text.length},first,last)
  });
  // Draw only on a page surface. Never request browser-wide capture permissions.
  function pages(){return [...document.querySelectorAll('canvas,svg,img')].filter(n=>{
   if(n.closest('.cm-editor,header,nav,button,[role=toolbar]')||n.ownerSVGElement)return false;
   const r=rectOf(n);return r.width>=180&&r.height>=140&&r.left<innerWidth&&r.top<innerHeight&&r.right>0&&r.bottom>0&&getComputedStyle(n).visibility!=='hidden'
  })}
  function pageLabel(n){const node=n.closest('[data-page-number],[data-page],[aria-label*="Page "]');const raw=node?.dataset.pageNumber||node?.dataset.page||node?.ariaLabel?.match(/Page (\d+)/i)?.[1];return raw&&/^\d+$/.test(raw)?'p. '+raw:'PDF'}
  const point=(r,e)=>[clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)];
  function bounds(strokes){let x=1,y=1,right=0,bottom=0;for(const s of strokes)for(const [u,v] of s.points){x=Math.min(u,x);y=Math.min(v,y);right=Math.max(u,right);bottom=Math.max(v,bottom)}return [x,y,right-x,bottom-y]}
  function trace(g,paths,w,h){g.strokeStyle='#e14922';g.lineWidth=Math.max(2,w/245);g.lineJoin=g.lineCap='round';for(const path of paths){
   g.beginPath();if(path.type==='box'){const [x,y,a,b]=bounds([path]);g.rect(x*w,y*h,a*w,b*h)}else for(const [x,y] of path.points)g.lineTo(x*w,y*h);g.stroke()
  }}
  function overlay(entry,active){
   const n=entry.surface;if(!n?.isConnected||pageLabel(n)!==entry.label)return;
   const r=rectOf(n);if(r.bottom<=0||r.top>=innerHeight||!r.width)return;
   const v=make('canvas');let a=Math.max(0,r.left),b=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
   for(let par=n.parentElement;par;par=par.parentElement){const style=getComputedStyle(par);if(/auto|hidden|scroll|clip/.test(style.overflow)){const p=rectOf(par);a=Math.max(a,p.left);right=Math.min(right,p.right);b=Math.max(b,p.top);bottom=Math.min(bottom,p.bottom)}}
   if(right<=a||bottom<=b)return;
   v.width=(right-a)*2;v.height=(bottom-b)*2;Object.assign(v.style,{left:a+'px',top:b+'px',width:(right-a)+'px',height:(bottom-b)+'px'});
   const c=v.getContext('2d');c.scale(2,2);c.translate(r.left-a,r.top-b);trace(c,entry.paths,r.width,r.height);$(active?'inkGlass':'inkMarks').append(v)
  }
  function redraw(){if(frame||!safe())return;frame=requestAnimationFrame(()=>{
   frame=0;$('lineMarks').replaceChildren();$('inkMarks').replaceChildren();$('inkGlass').replaceChildren();
   for(const x of bank){if(x.kind==='ink')overlay(x,false);if(x.range)paintLine(x.range,true,x)}
   if(ink)overlay(ink,true);const l=rangeDrag()||line;if(l)paintLine(l,false);
  })}
  listen(window,'resize',redraw);listen(document,'scroll',redraw);
  const observer=new MutationObserver(()=>{if(bank.length||ink||line)redraw()});observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  function mode(tool){if(!ink)return;ink.tool=tool;for(const name of ['box','pen'])$(name+'Tool').setAttribute('aria-pressed',String(tool===name))}
  function endInk(){ink=null;$('inkBar').hidden=$('inkGlass').hidden=true;$('inkNote').value='';redraw()}
  function startInk(){
   if(ink||line||api.busy())return;if(api.reviewing())return warn('Finish the pending diff before drawing.');
   if(!api.ready())return api.requestAccess();
   const pick=selection(),source=pick?describe(pick):null;const reopen=$('compose').classList.contains('docked');
   if(!api.prepareInk())return;
   $('inkSend').textContent=pick?'Suggest edit':'Send';if(pick)pick.file=source.file;
   api.shrink();ink={source,pick,reopen,paths:[],tool:'box',surface:null};$('inkSource').title=$('inkSource').textContent=source?[source.file,source.lines].filter(Boolean).join(' · '):'';
   $('inkBar').hidden=$('inkGlass').hidden=false;$('inkNote').hidden=true;$('inkFeedback').textContent='';
   Object.assign($('inkBar').style,{right:'12px',top:'57px'});mode('box');syncInk();
  }
  function syncInk(){if(!ink)return;const empty=!ink.paths.length;$('inkNote').hidden=empty;$('inkUndo').disabled=$('inkQueue').disabled=$('inkSend').disabled=empty||!!ink.saving;redraw()}
  listenTo('drawPDF',startInk);listenTo('inkDone',()=>{const reopen=ink?.reopen;endInk();if(reopen)api.open()});listenTo('boxTool',()=>mode('box'));listenTo('penTool',()=>mode('pen'));
  listenTo('inkUndo',()=>{if(!ink||ink.saving)return;ink.paths.pop();if(!ink.paths.length)ink.surface=null;syncInk()});
  const glass=$('inkGlass');
  glass.onpointerdown=e=>{
   if(!ink||ink.saving||ink.path||!e.isTrusted||!e.isPrimary||e.button!==0)return;e.preventDefault();
   const visible=pages().filter(n=>{const r=rectOf(n);return r.left<=e.clientX&&r.right>=e.clientX&&r.top<=e.clientY&&r.bottom>=e.clientY});
   const n=visible.at(-1);if(!n)return warn('Draw on a visible PDF page. If unavailable, paste a screenshot into Chat.');
   if(ink.surface&&n!==ink.surface)return warn('Queue this page before marking another.');
   $('inkFeedback').textContent='';ink.surface=n;ink.label=pageLabel(n);const r=rectOf(n);ink.path={type:ink.tool,points:[point(r,e)],id:e.pointerId};ink.paths.push(ink.path);glass.setPointerCapture(e.pointerId);
  };
  glass.onpointermove=e=>{if(!ink?.path||ink.path.id!==e.pointerId)return;const path=ink.path;if(path.type==='box')path.points.length=1;if(path.points.length<8000)path.points.push(point(rectOf(ink.surface),e));redraw()};
  glass.onpointerup=e=>{if(!ink?.path||ink.path.id!==e.pointerId)return;glass.onpointermove(e);const path=ink.path;ink.path=null;const [x,y,w,h]=bounds([path]);
   if(path.type==='box'&&(w<.008||h<.008)||w+h<.005){ink.paths.pop();if(!ink.paths.length)ink.surface=null;syncInk();return}
   syncInk();const r=rectOf(ink.surface),bottom=r.top+(y+h)*r.height,bar=$('inkBar');
   bar.style.top=clamp(bottom+bar.offsetHeight+10<innerHeight?bottom+6:r.top+y*r.height-bar.offsetHeight-6,5,innerHeight-bar.offsetHeight-6)+'px';
   bar.style.right=clamp(innerWidth-r.right,8,innerWidth-bar.offsetWidth-8)+'px';if(path.type==='box')$('inkNote').focus({preventScroll:true})
  };
  glass.onpointercancel=()=>{if(ink?.path){ink.path=null;ink.paths.pop();syncInk()}};
  async function imageOf(n){
   if(n.localName!=='svg')return n;
   const clone=n.cloneNode(true);clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
   const r=rectOf(n);clone.setAttribute('width',String(r.width*2));clone.setAttribute('height',String(r.height*2));if(!clone.hasAttribute('viewBox'))clone.setAttribute('viewBox',`0 0 ${r.width} ${r.height}`);
   const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(clone));await img.decode();return img;
  }
  async function submitInk(now){
   const item=ink;if(!item?.paths.length||item.path||item.saving||api.busy())return;
   const n=item.surface;if(!n.isConnected||pageLabel(n)!==item.label)return warn('Page changed. Mark it again.');
   const r=rectOf(n),raw=bounds(item.paths),note=$('inkNote').value.trim();
   const pad=item.paths.some(p=>p.type==='box')?0:.07;
   const x=Math.max(0,raw[0]-pad),y=Math.max(0,raw[1]-pad),w=Math.min(1,raw[0]+raw[2]+pad)-x,h=Math.min(1,raw[1]+raw[3]+pad)-y;
   item.saving=true;syncInk();
   try{
    const image=await imageOf(n);if(!safe()||item!==ink||!n.isConnected)return;
    const scale=Math.min(2,1700/Math.max(w*r.width,h*r.height)),canvas=make('canvas');canvas.width=Math.max(1,Math.round(w*r.width*scale));canvas.height=Math.max(1,Math.round(h*r.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    const W=canvas.width/w,H=canvas.height/h;ctx.translate(-x*W,-y*H);ctx.drawImage(image,0,0,W,H);trace(ctx,item.paths,W,H);
    const url=canvas.toDataURL('image/jpeg',.93);
    const attachment=push({kind:'ink',name:item.label+' · '+(++sequence),note,box:[x,y,w,h],source:item.source,thumb:url,data:url.split(',')[1],surface:n,label:item.label,paths:item.paths});
    endInk();if(now&&item.pick){await api.quickEdit(item.pick,attachment);return}api.open();if(now)await api.immediate(attachment)
   }catch(e){warn(e.name==='SecurityError'?'Preview inaccessible. Paste a screenshot instead.':e.message)}finally{if(ink===item){item.saving=false;syncInk()}}
  }
  listenTo('inkSend',()=>submitInk(true));listenTo('inkQueue',()=>submitInk(false));
  listen(document,'keydown',e=>{
   if(!e.isTrusted||e.isComposing||e.repeat||!safe()||api.busy())return;
   if(editing&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();endEdit();return}
   if(!ink&&!line)return;
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(ink){const reopen=ink?.reopen;endInk();if(reopen)api.open()}else closeLine();return}
   if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(root.activeElement===$('rangeNote')||root.activeElement===$('inkNote')||ink&&root.activeElement===null)){
    e.preventDefault();e.stopImmediatePropagation();(ink?submitInk:submitLine)(!e.shiftKey).catch(e=>warn(e.message))
   }
  });
  return {startInk,restore:items=>{validate(items);bank=items.slice();render()},push,describe,fileName,snapshot,wire,retire,highlight,matches:rows=>rows.length===bank.length&&rows.every((x,i)=>x===bank[i]),interacting:()=>!!(drag||line||ink||editing),dispose(){disposed=true;observer.disconnect();cancelAnimationFrame(frame);bank=[];line=ink=drag=editing=null;shell.remove()}};
 }
 return {styles,mount};
})();