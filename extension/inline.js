// In-flow review rows: reserve space on each source line, outside editable text.
// All controls live on the same scrolling surface; no proposed text goes into the document.
const TypstInline=(()=>{
 const count=s=>(s.match(/\n/g)||[]).length;
 const trim=s=>s.replace(/\r?\n$/,'');
 function presentation(h,side,first){
  const s=h[side];
  if(!s)return {first,rows:[]};
  // A final insertion/deletion sometimes owns the separator after an unchanged line.
  const sep=!h[side==='old'?'new':'old']&&/^\r?\n./s.test(s);
  const content=sep?s.replace(/^\r?\n/,''):trim(s);
  return {first:sep?first+1:first,rows:content.split(/\r?\n/)}
 }
 function offsets(parts,first){
  let old=first,next=first,pos=0;
  return parts.map(h=>{
   const src=h.choice==='yes'?h.new:h.old,dst=h.choice==='no'?h.old:h.new;
   const current={h,old,next,pos};old+=count(src);next+=count(dst);pos+=src.length;return current
  })
 }
 function mount({el,$,row,select,queueLayout}){
  const changes=$('review'),wrap=$('wrap'),others=$('inlineOthers'),css=el.style.cssText;
  let active=null,lines=[],entries=[],touched=[],scroller=null,watch=null;
  const token='h'+crypto.randomUUID().replaceAll('-',''),sheet=new CSSStyleSheet();
  let rules=[];
  const observer=new ResizeObserver(()=>{if(active)queueLayout()});
  function restore(){
   for(const [node,key,val,priority,ours] of touched.reverse())if(node.style.getPropertyValue(key)===ours){
    if(val)node.style.setProperty(key,val,priority);else node.style.removeProperty(key)
   }
   touched=[];rules=[];sheet.replaceSync('');
  }
  function style(node,key,value){
   // The editor owns all attributes on .cm-line and resets them during redraws.
   if(node.classList.contains('cm-line')){
    const i=Array.prototype.indexOf.call(node.parentElement.children,node)+1;
    rules.push(`.${token} > .cm-content > .cm-line:nth-child(${i}){${key}:${value} !important}`);return
   }
   const prior=node.style.getPropertyValue(key),priority=node.style.getPropertyPriority(key);
   node.style.setProperty(key,value,'important');touched.push([node,key,prior,priority,node.style.getPropertyValue(key)])
  }
  function clear(){
   if(!active)return;
   active=null;observer.disconnect();watch?.disconnect();watch=null;restore();others.replaceChildren();lines=[];entries=[];
   wrap.classList.remove('inSource');el.style.cssText=css;
   if(scroller&&el.parentNode===scroller)document.documentElement.append(el);
   scroller.classList.remove(token);document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet);
   scroller=null;changes.style.removeProperty('width');changes.style.removeProperty('max-width');changes.removeAttribute('data-line')
  }
  function activate(b,parts,h,base){
   clear();const surface=b?.editor.closest('.cm-scroller');
   if(!surface||!base||!b.editor.classList.contains('cm-content'))return;
   const items=offsets(parts,base).filter(x=>x.h.changed&&!x.h.choice);
   const kids=[...b.editor.children].filter(x=>x.classList.contains('cm-line'));
   const first=count(b.index.text.slice(0,b.start));
   for(const item of items){
    const src=presentation(item.h,'old',item.old),dst=presentation(item.h,'new',item.next);
    const index=first+src.first-base,line=kids[index];if(!line){entries=[];return}
    item.old=src.first;item.next=dst.first;item.rows=dst.rows;
    item.source=kids.slice(index,index+src.rows.length);
    // Put space below the previous line, so native numbers stay next to their text.
    const before=!item.h.old&&item.h.new.endsWith('\n')&&(b.start+item.pos===0||b.index.text[b.start+item.pos-1]==='\n');
    item.before=before&&index===0;
    item.slot=before&&index>0?kids[index-1]:item.source.at(-1)||line;
    entries.push(item)
   }
   const target=entries.find(x=>x.h===h);if(!target){entries=[];return}
   active=target;scroller=surface;lines=kids;
   scroller.classList.add(token);document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
   if(getComputedStyle(scroller).position==='static')style(scroller,'position','relative');
   el.style.setProperty('position','absolute','important');el.style.setProperty('inset','0','important');el.style.setProperty('z-index','1000','important');
   scroller.append(el);wrap.classList.add('inSource');
   const face=getComputedStyle(b.editor);
   wrap.style.setProperty('--line-font',`${face.fontSize}/${face.lineHeight} ${face.fontFamily}`);
   for(const [i,item] of entries.entries()){
    const node=item===active?changes:document.createElement('div');item.node=node;
    if(item!==active){
     node.className='pendingRow';node.tabIndex=0;node.setAttribute('role','button');node.title='Review this change';
     if(item.h.new)item.rows.forEach((line,j)=>row(node,'',item.next+j,'+',line||' '));
     else {node.classList.add('removed');row(node,'',item.old,'−','Delete this line')}
     node.onmousedown=e=>e.preventDefault();node.onclick=e=>{if(e.isTrusted)select(item.h)};
     node.onkeydown=e=>{if(e.isTrusted&&['Enter',' '].includes(e.key)){e.preventDefault();select(item.h)}};others.append(node)
    }
    node.dataset.line=String(item.h.new?item.next:item.old);node.setAttribute('aria-label',`Review line ${item.old}, proposed line ${item.next}`);
    observer.observe(node);
   }
   watch=new MutationObserver(()=>queueLayout());watch.observe(b.editor,{childList:true,subtree:true});observer.observe(scroller);
  }
  function suspend(){
   changes.style.visibility='hidden';
   if(!active)return;
   for(const e of entries)e.node.style.visibility='hidden';
   restore();lines=[];
  }
  function layout(b,parts,h,base){
   if(!active)return false;
   if(!scroller.isConnected||!b.editor.isConnected){clear();return false}
   const kids=[...b.editor.children].filter(x=>x.classList.contains('cm-line'));
   if(kids.length!==lines.length||kids.some((x,i)=>x!==lines[i])){activate(b,parts,h,base);if(!active)return false}
   const region=scroller.getBoundingClientRect();
   const gutter=scroller.querySelector('.cm-lineNumbers')?.getBoundingClientRect();
   const origin=el.getBoundingClientRect();
   const left=Math.max(region.left,gutter?.left||b.editor.getBoundingClientRect().left);
   const width=Math.max(0,region.left+scroller.clientWidth-left);
   const color=wrap.classList.contains('dark')?'rgba(166,48,60,.32)':'rgba(232,77,72,.16)';
   const pad=Math.max(24,gutter?.width||0,10+8*Math.max(...entries.map(e=>String(e.next).length)));wrap.style.setProperty('--number-width',pad+'px');
   for(const {node} of entries)Object.assign(node.style,{left:left-origin.left+'px',width:width+'px',maxWidth:width+'px'});
   const sizes=entries.map(e=>e.node.offsetHeight);
   if(entries.some((e,i)=>e.height!==sizes[i])){
    restore();if(getComputedStyle(scroller).position==='static')style(scroller,'position','relative');
    const pads=new Map();
    entries.forEach((e,i)=>{
     e.height=sizes[i];
     if(e.h.old)for(const line of e.source){style(line,'background-color',color);style(line,'box-shadow','inset 2px 0 #d35c55')}
     if(!pads.has(e.slot))pads.set(e.slot,{top:0,bottom:0});const group=pads.get(e.slot);
     const dir=e.before?'top':'bottom';e.shift=group[dir];group[dir]+=e.height;e.group=group;
    });
    for(const [line,group] of pads){const st=getComputedStyle(line);
     for(const d of ['top','bottom'])if(group[d])style(line,'padding-'+d,(parseFloat(st.getPropertyValue('padding-'+d))||0)+group[d]+'px')
    }
    sheet.replaceSync(rules.join("\n"));
    b.editor.dispatchEvent(new CustomEvent('hermes-typst:range',{bubbles:true,detail:JSON.stringify({ticket:b.ticket,op:'measure'})}));
   }
   for(const e of entries){
    const box=e.slot.getBoundingClientRect(),y=(e.before?box.top:box.bottom-e.group.bottom)+e.shift;
    e.node.style.top=y-origin.top+'px';
    e.node.style.visibility=width>40&&y+e.height>region.top&&y<region.bottom&&y+e.height>0&&y<innerHeight?'':'hidden';
   }
   return true
  }
  return {activate,layout,clear,suspend};
 }
 return {mount,offsets,presentation};
})();
if(typeof module!=='undefined')module.exports=TypstInline;