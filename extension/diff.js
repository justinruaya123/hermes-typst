// Match complete source lines. Keep shared separators outside the editable span.
const TypstChanges=(()=>{
 const lines=s=>s.match(/[^\n]*\n|[^\n]+$/g)||[];
 const ending=s=>s.match(/\r?\n$/)?.[0]||'';
 function diff(source,draft){
  if(source===draft)return [{old:source,new:draft,changed:false}];
  const a=lines(source),b=lines(draft),w=b.length+1,out=[];
  const emit=(old,next)=>{if(old||next)out.push({old,new:next,changed:old!==next})};
  function block(left,right){
   // A new final line needs a separator. Do not leave an invalid half-change at EOF.
   const n=Math.min(left.length,right.length);
   for(let k=0;k<Math.max(left.length,right.length);k++){
    let x=left[k]||'',y=right[k]||'';
    if(k===n-1&&left.length!==right.length&&(!ending(x)||!ending(y))){
     const l=left.slice(k).join(''),r=right.slice(k).join('');
     if(l.startsWith(r+'\n')||r.startsWith(l+'\n')){const common=l.length<r.length?l:r;emit(common,common);emit(l.slice(common.length),r.slice(common.length))}
     else emit(l,r);
     return;
    }
    const e=ending(x);
    if(e&&e===ending(y)&&x!==e&&y!==e){emit(x.slice(0,-e.length),y.slice(0,-e.length));emit(e,e)}
    else emit(x,y);
   }
  }
  // Bound memory for extreme selections; paired lines remain independently actionable.
  if(a.length*b.length>1800000){block(a,b);return out}
  const score=new Uint16Array((a.length+1)*w);
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
   const k=i*w+j;score[k]=a[i]===b[j]?1+score[k+w+1]:Math.max(score[k+w],score[k+1]);
  }
  let i=0,j=0;
  while(i<a.length||j<b.length){
   if(i<a.length&&j<b.length&&a[i]===b[j]){emit(a[i++],b[j++]);continue}
   const start=i,from=j;
   while((i<a.length||j<b.length)&&a[i]!==b[j]){
    if(j===b.length||(i<a.length&&score[(i+1)*w+j]>=score[i*w+j+1]))i++;else j++;
   }
   block(a.slice(start,i),b.slice(from,j));
  }
  return out;
 }
 const materialize=parts=>parts.map(p=>p.changed&&p.choice==='yes'?p.new:p.old).join('');
 function navigate(changes,cursor,dir){
  for(let n=1;n<=changes.length;n++){
   const i=(cursor+dir*n+changes.length)%changes.length;
   if(!changes[i].choice)return i;
  }
  return -1;
 }
 return {diff,materialize,navigate};
})();
if(typeof module!=='undefined')module.exports=TypstChanges;
