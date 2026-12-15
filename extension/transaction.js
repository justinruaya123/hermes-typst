// Runs in the editor's JS world. No extension APIs, network, storage, or transcript access.
// A DOM range is a locator, never the source of truth for a CodeMirror transaction.
(()=>{
 'use strict';
 if(window!==window.top||location.origin!=='https://typst.app')return;
 const saved=new WeakMap();
 function viewOf(editor){
  const tile=editor.cmTile||editor.firstElementChild?.cmTile;
  const cv=editor.cmView||editor.firstElementChild?.cmView;
  const v=tile?.root?.view||cv?.rootView?.view||cv?.view||editor.closest('.cm-editor')?.cmView?.view;
  return v?.contentDOM===editor&&typeof v.dispatch==='function'&&typeof v.posAtDOM==='function'?v:null;
 }
 document.addEventListener('hermes-typst:range',e=>{
  const el=e.target;let d;try{d=JSON.parse(e.detail)}catch{return}
  if(!el?.matches?.('.cm-content[contenteditable="true"]')||!el.isConnected||!d||typeof d.ticket!=='string'||!/^\/project\/[\w-]+\/?$/.test(location.pathname))return;
  try{
   const v=viewOf(el);if(!v)return;
   if(d.op==='probe'){e.preventDefault();return}
   const doc=v.state.doc;
   if(d.op==='bind'){
    const {text}=d;const at=path=>path.reduce((node,k)=>node.childNodes[k],el);
    const range=document.createRange();range.setStart(at(d.a),d.i);range.setEnd(at(d.b),d.j);
    if(!range||!el.contains(range.startContainer)||!el.contains(range.endContainer)||typeof text!=='string'||text.length>32000)return;
    const from=v.posAtDOM(range.startContainer,range.startOffset),to=v.posAtDOM(range.endContainer,range.endOffset);
    if(from<0||to<from||doc.sliceString(from,to)!==text)return;
    saved.set(el,{v,doc,from,to,ticket:d.ticket,url:location.href});
    el.dispatchEvent(new CustomEvent('hermes-typst:line',{detail:JSON.stringify({ticket:d.ticket,line:doc.lineAt(from).number})}));
    e.preventDefault();return;
   }
   const b=saved.get(el);
   if(!b||b.ticket!==d.ticket||b.v!==v||b.doc!==doc||b.url!==location.href)return;
   if(d.op==='surround'){
    if(!Number.isSafeInteger(d.offset)||!Number.isSafeInteger(d.size)||d.offset<0||d.size<0||d.offset+d.size>b.to-b.from)return;
    const at=b.from+d.offset,end=at+d.size;
    const left=doc.sliceString(Math.max(0,at-16000),at),right=doc.sliceString(end,Math.min(doc.length,end+10000));
    el.dispatchEvent(new CustomEvent('hermes-typst:surround',{detail:JSON.stringify({ticket:b.ticket,left,right})}));return;
   }
   if(d.op==='locate'){
    // Only resolve the immutable binding. Never search the new viewport by text.
    const line=doc.lineAt(b.from),pos=v.domAtPos(b.from),node=pos.node;
    const row=(node.nodeType===1?node:node.parentElement)?.closest('.cm-line');
    if(!row||row.parentElement!==el||v.posAtDOM(node,pos.offset)!==b.from||v.posAtDOM(row,0)!==line.from)return;
    const i=Array.prototype.indexOf.call(el.children,row);
    el.dispatchEvent(new CustomEvent('hermes-typst:location',{detail:JSON.stringify({ticket:d.ticket,i,column:b.from-line.from})}));
    e.preventDefault();return;
   }
   if(d.op==='measure'){v.requestMeasure();return}
   if(d.op==='check'){e.preventDefault();return}
   if(d.op!=='apply'||!Number.isSafeInteger(d.offset)||d.offset<0||typeof d.old!=='string'||typeof d.next!=='string'||d.next.length>32000)return;
   const from=b.from+d.offset,to=from+d.old.length;
   if(to>b.to||doc.sliceString(from,to)!==d.old||v.state.readOnly||v.composing||!el.isContentEditable)return;
   saved.delete(el);
   const tr=v.state.update({changes:{from,to,insert:d.next},selection:{anchor:from+d.next.length},userEvent:'input.hermes'});
   if(!tr.docChanged||tr.newDoc.sliceString(from,from+d.next.length)!==d.next||tr.newDoc.length!==doc.length+d.next.length-d.old.length||v.state.doc!==doc)return;
   let matches=true;tr.changes.iterChanges((a,z)=>{if(a<from||z>to)matches=false});if(!matches)return;
   v.dispatch(tr);
   if(v.state.doc.eq(tr.newDoc)){e.preventDefault()}
  }catch{/* A missing acknowledgement means stop. */}
 },true);
})();