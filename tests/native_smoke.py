import json,struct,subprocess,sys
from pathlib import Path
req={'op':'ask','mode':'chat','question':'/math factor 1 0 -4','grant':True,'url':'https://typst.app/project/LocalTest'}
if len(sys.argv)>1:req.update(json.loads(sys.argv[1]))
if req['op']=='ask':
 setup=json.dumps({**req,'op':'bind','kind':'default','title':'Local smoke test'}).encode()
 child=subprocess.run(['packaging/run','chrome-extension://pdcpjijhmoklpfgahbbnfejagikpdakk/'],input=struct.pack('<I',len(setup))+setup,capture_output=True,timeout=25,check=True)
 state=json.loads(child.stdout[4:])['value'];req['revision']=state['revision'];assert state['model'].startswith('openai-codex:')
x=json.dumps(req).encode();p=subprocess.run(['packaging/run','chrome-extension://pdcpjijhmoklpfgahbbnfejagikpdakk/'],input=struct.pack('<I',len(x))+x,capture_output=True,timeout=145)
if p.returncode:print(p.stderr.decode()[-600:]);sys.exit(1)
raw=p.stdout;events=[]
while raw:
 n=struct.unpack('<I',raw[:4])[0];events.append(json.loads(raw[4:4+n]));raw=raw[n+4:]
print('events:',len(events),'deltas:',sum(x['kind']=='delta' for x in events),str(events[-1])[:400]);assert events[-1]['kind']=='done'
if req['op']=='ask':assert ''.join(e['value'] for e in events if e['kind']=='delta').strip()==events[-1]['value']['answer']