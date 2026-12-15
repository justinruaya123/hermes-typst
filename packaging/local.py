from pathlib import Path
import json,plistlib,os,secrets,subprocess,sys
root=Path(__file__).resolve().parent.parent
os.umask(0o077)
label='local.hermes.typst-companion'
agent=Path.home()/'Library/LaunchAgents'/(label+'.plist')
home='gui/'+str(os.getuid())
key=root/'extension/local.js'
spec={'Label':label,'ProgramArguments':[sys.executable,'-s','-B','-m','host.relay'],'WorkingDirectory':str(root),'RunAtLoad':True,'KeepAlive':{'SuccessfulExit':False},'ThrottleInterval':15,'LimitLoadToSessionType':'Aqua','EnvironmentVariables':{'PATH':'/usr/bin:/bin:/opt/homebrew/bin','HOME':str(Path.home())}}
if agent.exists() and plistlib.loads(agent.read_bytes()).get('WorkingDirectory')!=str(root):sys.exit('Unrelated service; refusing to change it.')
if '--remove' in sys.argv:
    if agent.exists():
        subprocess.run(['launchctl','bootout',home,str(agent)],check=False);agent.unlink()
    sys.exit('Service unregistered. Remove the extension in Brave. Model and data remain.')
(root/'packaging/.python').write_text(sys.executable+'\n')
if not key.exists():key.write_text('const LOCAL_KEY='+json.dumps(secrets.token_hex(32))+';\n')
agent.parent.mkdir(exist_ok=True,parents=True)
if not agent.exists():agent.write_bytes(plistlib.dumps(spec))
if subprocess.run(['launchctl','print',home+'/'+label],capture_output=True).returncode:
    subprocess.run(['launchctl','bootstrap',home,str(agent)],check=True)
print('Local service:',label)