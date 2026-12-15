"""Register only this extension ID, never install a browser profile policy."""
from pathlib import Path
import base64,hashlib,json,subprocess,os,sys
root=Path(__file__).resolve().parent.parent
os.umask(0o077)
manifest=json.loads((root/'extension/manifest.json').read_text())
key=base64.b64decode(manifest['key']);eid=hashlib.sha256(key).hexdigest()[:32].translate(str.maketrans('0123456789abcdef','abcdefghijklmnop'))
name='local.hermes.typst_companion'
config={'name':name,'type':'stdio','path':str(root/'packaging/run'),'description':'Local Typst Companion','allowed_origins':[f'chrome-extension://{eid}/']}
dest=Path.home()/'Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts'/(name+'.json')
if dest.exists() and json.loads(dest.read_text())!=config:sys.exit('Another host owns this name. No change.')
if '--remove' in sys.argv:
    if dest.exists():dest.unlink()
    sys.exit('Registration removed. Remove the extension in Brave. Your files and model remain.')
if '--check' not in sys.argv:
    (root/'packaging/.python').write_text(sys.executable+'\n')
    subprocess.run(['clang','-fobjc-arc','-framework','Foundation','-framework','PDFKit',str(root/'host/pdf.m'),'-o',str(root/'host/readpdf')],check=True)
    dest.parent.mkdir(parents=True,exist_ok=True)
    if not dest.exists():dest.write_text(json.dumps(config,indent=2))
if not dest.exists() or json.loads(dest.read_text())!=config:sys.exit('No verified native registration')
print('Registered:',dest,'\nBrave extension:',root/'extension',eid)