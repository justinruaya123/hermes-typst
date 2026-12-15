"""Checks the live connection without sending user material or running a model."""
import json,hmac,uuid,os,sys,subprocess
from pathlib import Path
from websockets.sync.client import connect
root=Path(__file__).resolve().parents[1]
key=json.loads((root/'extension/local.js').read_text().split('=',1)[1].strip().rstrip(';'))
origin='chrome-extension://pdcpjijhmoklpfgahbbnfejagikpdakk'
with connect('ws://127.0.0.1:49733/v1/typst',origin=origin,open_timeout=4) as ws:
    c=str(uuid.uuid4());ws.send(c);m=json.loads(ws.recv(timeout=5))
    def sign(role):return hmac.digest(key.encode(),f"{role}:{c}:{m['challenge']}".encode(),'sha256').hex()
    if not hmac.compare_digest(sign('server'),m['proof']):sys.exit('Invalid server')
    ws.send(sign('client'))
    if ws.recv(timeout=4)!='ready':sys.exit('Handshake failed')
    ws.send(json.dumps(dict(grant=True,url='https://typst.app/project/Doctor',op='hello')))
    report=json.loads(ws.recv(timeout=10));print('Authenticated relay:',report)
    if not report.get('value',{}).get('chat'):sys.exit(1)
print('PDF reader executable:',os.access(root/'host/readpdf',os.X_OK));subprocess.run(['/opt/homebrew/bin/typst','--version'],check=True)
