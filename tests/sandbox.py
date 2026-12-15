"""Invoke a real editor test against disposable project state. Never clone credentials."""
import os,shutil,sys,subprocess,tempfile,socket,time,secrets,json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
real=Path.home();profile=real/'.hermes/profiles/typst';exe=sys.executable
with tempfile.TemporaryDirectory(prefix='test-typst-') as tmp:
    home=Path(tmp).resolve();site=home/'repo';site.mkdir()
    for name in ('host','tests','packaging','extension'):
        shutil.copytree(root/name,site/name,ignore=shutil.ignore_patterns('local.js','__pycache__'))
    (site/'.superpowers').mkdir()
    if '--cm' in sys.argv:
        subprocess.run([str(root/'node_modules/.bin/esbuild'),'tests/codemirror.mjs','--bundle','--outfile='+str(site/'.superpowers/cm.js')],cwd=root,check=True)
    (site/'extension/local.js').write_text('const LOCAL_KEY='+json.dumps(secrets.token_hex(32))+';')
    h=home/'.hermes/profiles/typst';h.mkdir(parents=True)
    shutil.copytree(profile/'plugins/typst-companion',h/'plugins/typst-companion')
    for name in ('__init__.py','workspace.py','plugin.yaml'):
        shutil.copy2(root/'typst_agent'/name,h/'plugins/typst-companion'/name)
    shutil.copytree(profile/'skills',h/'skills',ignore=shutil.ignore_patterns('.hub'))
    env={**os.environ,'TYPST_PYTHON':exe,'HOME':str(home),'HERMES_HOME':str(h),'HERMES_DISABLE_MCP':'1'}
    for k,v in [('plugins.enabled','["typst-companion"]'),('model.provider','openai-codex'),('model.default','gpt-6.2-sol-900k')]:
        subprocess.run([exe,'-m','hermes_cli.main','config','set',k,v],env=env,cwd=site,check=True,stdout=-3)
    # Only the explicit handoff test uses the active MCP mailbox, never a real project.
    if '--handoff' in sys.argv:
        target=h/'plugin-data/typst-companion/mail';target.parent.mkdir(exist_ok=True,parents=True);(profile/'plugin-data/typst-companion/mail').mkdir(parents=True,exist_ok=True,mode=0o700);target.symlink_to(profile/'plugin-data/typst-companion/mail')
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    for name in ('host/relay.py','extension/worker.js'):
        f=site/name;f.write_text(f.read_text().replace('49733',str(port)))
    task=subprocess.Popen([exe,'-m','host.relay'],env=env,cwd=site)
    try:
        time.sleep(1);assert task.poll() is None
        if '--native' in sys.argv:
            subprocess.run([exe,'tests/native_smoke.py'],env=env,cwd=site,check=True)
        else:
            status=subprocess.run([str(real/'.local/bin/uv'),'run','--with','playwright','python','-u','tests/browser.py',*sys.argv[1:]],cwd=site,env={**os.environ,'TEST_PYTHON':exe})
            if (site/'.superpowers/clarify.png').exists():
                (root/'.superpowers').mkdir(exist_ok=True)
                shutil.copy2(site/'.superpowers/clarify.png',root/'.superpowers/clarify.png')
            if (site/'.superpowers/revised.png').exists():
                (root/'.superpowers').mkdir(exist_ok=True)
                shutil.copy2(site/'.superpowers/revised.png',root/'.superpowers/revised.png')
            (root/'.superpowers').mkdir(exist_ok=True)
            for shot in ('queue.png','ink.png','sidebar.png','night.png','prefs.png','selection.png','inline-cm.png','scrolled.png'):
                if (site/'.superpowers'/shot).exists():shutil.copy2(site/'.superpowers'/shot,root/'.superpowers'/shot)
            sys.exit(status.returncode)
    finally:task.terminate();task.wait(10)