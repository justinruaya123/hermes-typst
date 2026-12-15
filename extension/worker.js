importScripts('local.js');
// Extension-only transport. Browser identity wins over page-supplied fields.
const route = /^\/project\/[A-Za-z0-9_-]{1,100}\/?$/;
chrome.commands.onCommand.addListener(async (name,tab)=>{
  if(tab?.id && (name==='ask'||name==='edit')) await chrome.tabs.sendMessage(tab.id,{action:name==='ask'?'toggle':'Edit'}).catch(()=>{});
});
const menuActions=['Edit','Explain','Fix','Continue','Chat'];
chrome.runtime.onInstalled.addListener(()=>{
 chrome.contextMenus.removeAll(()=>{
  const scope={documentUrlPatterns:['https://typst.app/project/*'],contexts:['selection','editable']};
  chrome.contextMenus.create({...scope,id:'hermes',title:'Hermes'});
  for(const action of menuActions)chrome.contextMenus.create({...scope,parentId:'hermes',id:action,title:({Edit:'Suggest edits',Explain:'Explain selection',Fix:'Fix Typst syntax',Continue:'Continue from selection',Chat:'Ask Hermes…'})[action]});
 });
});
chrome.contextMenus.onClicked.addListener((event,tab)=>{
 if(tab?.id && menuActions.includes(event.menuItemId))chrome.tabs.sendMessage(tab.id,{action:event.menuItemId},{frameId:0}).catch(()=>{});
});
async function proof(role,c,s){
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(LOCAL_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(`${role}:${c}:${s}`)));
 return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
chrome.runtime.onConnect.addListener(port=>{
 const s=port.sender;
 if(port.name!=='companion'||s.id!==chrome.runtime.id||s.frameId!==0||!s.tab?.id||s.origin!=='https://typst.app')return port.disconnect();
 let sent=false,closed=false,socket;
 const fail=()=>{if(!closed){closed=true;port.postMessage({kind:'error',value:'Local Hermes unavailable. Run the companion doctor.'});socket?.close()}};
 port.onDisconnect.addListener(()=>{closed=true;socket?.close()});
 port.onMessage.addListener(async msg=>{
  if(sent)return;sent=true;
  try{
   const tab=await chrome.tabs.get(s.tab.id),url=new URL(tab.url);
   if(url.origin!=='https://typst.app'||!route.test(url.pathname)||msg.project!==url.pathname||msg.grant!==true)return fail();
   if(closed)return;
   const client=crypto.randomUUID();let phase=0;
   socket=new WebSocket('ws://127.0.0.1:49733/v1/typst');socket.onopen=()=>socket.send(client);socket.onclose=fail;socket.onerror=fail;
   socket.onmessage=async({data})=>{
    if(closed)return;
    try{
     if(phase===0){phase=-1;const {proof:mac,challenge}=JSON.parse(data);if(mac!==await proof('server',client,challenge))return fail();const answer=await proof('client',client,challenge);phase=1;socket.send(answer);return}
     if(phase===1&&data==='ready'){phase=2;socket.send(JSON.stringify({...msg,url:url.origin+url.pathname}));return}
     if(phase!==2)return fail();const event=JSON.parse(data);port.postMessage(event);if(['done','error'].includes(event.kind)){closed=true;socket.close()}
    }catch{fail()}
   };
  }catch{fail()}
 });
});
