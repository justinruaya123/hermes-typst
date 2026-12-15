// Read only on an explicit edit request. These excerpts never define a write range.
const TypstSurround=(()=>{
 const macro=/^[ \t]*#(?:[\w-]+\.)*([\w-]+)\s*\(/gm;
 const answer=/(?:\b(?:answer|solution|explanation|proof)\s*:\s*(?:#?[\w.-]+\s*)?|#(?:answer|solution|proof|explanation)\s*)\[/gi;
 function closed(text,start){
  let depth=1;
  for(let i=start;i<text.length;i++){
   if(text[i]==='\\'){i++;continue}
   if(text[i]==='[')depth++;
   if(text[i]===']'&&!--depth)return i;
  }
  return -1;
 }
 function extract(left,right){
  const start=left.length,all=left+'\u0000'+right;
  const matches=[...all.matchAll(macro)];
  const heads=[...all.matchAll(/^=+\s+.+$/gm)];
  const current=matches.filter(m=>m.index<start).reverse();
  const owner=current.find(m=>/question|problem|mcq|exercise|item|quiz|choice|^q$|exam/i.test(m[1]))||current[0];
  const section=heads.filter(m=>m.index<start).at(-1)?.index??0;
  const end=heads.find(m=>m.index>start)?.index??all.length;
  const inBlock=owner&&owner.index>=section&&start-owner.index<=5600;
  const begin=inBlock?owner.index:Math.max(section,start-2000);
  const limit=Math.min(end,matches.find(m=>m.index>start&&(!inBlock||m[1]===owner[1]))?.index??all.length,start+1801);
  const examples=[];
  const openings=[...all.matchAll(answer)];
  const inside=openings.some(m=>m.index>=begin&&m.index<start&&closed(left,m.index+m[0].length)<0);
  const candidates=[];
  for(const m of openings){
   const from=m.index+m[0].length,to=closed(all,from);
   if(to<0||to-from>1400||(m.index<=start&&to>=start))continue;
   const body=all.slice(from,to).trim();
   if(!body||/\b(?:TODO|FIXME|TBD|placeholder)\b|^\s*\/\//i.test(body))continue;
   const parent=matches.filter(x=>x.index<m.index).at(-1);
   candidates.push({body,rank:Math.abs(m.index-start)+(m.index>start?26001:0)+(owner&&parent?.[1]!==owner[1]?50000:0)})
  }
  if(inside||openings.some(m=>m.index>=begin&&m.index<limit)){
   for(const {body} of candidates.sort((a,b)=>a.rank-b.rank)){
    if(!examples.includes(body))examples.push(body);if(examples.length===2)break;
   }
  }
  return {before:left.slice(begin),after:all.slice(start+1,limit),examples};
 }
 function read(b,offset=0,size=b.text.length){
  let frame=null;
  if(b.cm){
   const receive=e=>{try{const d=JSON.parse(e.detail);if(d.ticket===b.ticket&&typeof d.left==='string'&&typeof d.right==='string')frame=extract(d.left.slice(-16000),d.right.slice(0,10000))}catch{}};
   b.editor.addEventListener('hermes-typst:surround',receive);
   try{b.editor.dispatchEvent(new CustomEvent('hermes-typst:range',{bubbles:true,detail:JSON.stringify({ticket:b.ticket,op:'surround',offset,size})}))}
   finally{b.editor.removeEventListener('hermes-typst:surround',receive)}
  }
  const at=b.start+offset;
  return frame||extract(b.index.text.slice(Math.max(0,at-16000),at),b.index.text.slice(at+size,at+size+10000));
 }
 return {extract,read};
})();
if(typeof module!=='undefined')module.exports=TypstSurround;
