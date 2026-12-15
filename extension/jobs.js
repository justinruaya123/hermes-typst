// Background work never owns a connection to the live editor. It returns a candidate.
const TypstJobs=(()=>{
 const active=j=>['queued','generating','ready','reviewing'].includes(j.state);
 function matches(a,b){return !!(a&&b)&&['file','href','version','start','end','text','line'].every(k=>a[k]===b[k])}
 function advance(j,patch){
  const end=patch.start+patch.old.length;
  if(end<=j.start){const n=patch.next.length-patch.old.length;return {...j,start:j.start+n,end:j.end+n}}
  return patch.start>=j.end?{...j}:null;
 }
 function create(limit=2,notify=()=>{}){
  const items=[];let running=0,closed=false;
  const done=(j,state)=>{j.state=state;notify(j)};
  function pump(){
   if(closed)return;
   for(const j of items){
    if(running>=limit)break;
    if(j.state!=='queued')continue;
    running++;done(j,'generating');
    Promise.resolve().then(()=>j.signal.aborted?null:j.run(j.signal)).then(answer=>{
     if(!j.signal.aborted){j.answer=answer;done(j,'ready')}
    },error=>{if(!j.signal.aborted){j.error=String(error.message||error);done(j,'failed')}}).finally(()=>{running--;delete j.run;pump()});
   }
  }
  function add(data,run){
   if(closed)throw Error('Project closed.');
   if(items.filter(active).length>=10)throw Error('Review a pending change first.');
   for(const other of items.filter(active)){
    if(other.file!==data.file)continue;
    if(other.version!==data.version)throw Error('Source changed. Review earlier edits first.');
    if(data.start<other.end&&data.end>other.start)throw Error('Overlapping edit. Finish that review first.');
   }
   const control=new AbortController(),j={...data,control,signal:control.signal,run,state:'queued'};
   items.push(j);notify(j);pump();return j;
  }
  function settle(id,state){const j=items.find(x=>x.id===id);if(j){j.control.abort();delete j.run;done(j,state)}}
  return {items,add,settle,cancel:id=>settle(id,'cancelled'),close(){closed=true;for(const j of items)j.control.abort();items.length=0}};
 }
 return {create,matches,advance,active};
})();
if(typeof module!=='undefined')module.exports=TypstJobs;
