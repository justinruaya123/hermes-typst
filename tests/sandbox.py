"""Invoke a real editor test against disposable project state. Never clone credentials."""
import os,shutil,sys,subprocess,tempfile,socket,time,secrets,json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
real=Path.home();profile=real/'.hermes/profiles/typst';exe=sys.executable
with tempfile.TemporaryDirectory(prefix='test-typst-') as tmp:
    home=Path(tmp).resolve();site=home/'repo';site.mkdir()
    for name in ('host','tests','packaging','extension','typst_agent'):
        shutil.copytree(root/name,site/name,ignore=shutil.ignore_patterns('local.js','__pycache__'))
    # Stop at the provider boundary. Even a broken Send guard cannot run a model here.
    assistant=site/'host/assistant.py'
    source=assistant.read_text();marker='    from hermes_cli.runtime_provider import resolve_runtime_provider'
    if source.count(marker)!=1:raise RuntimeError('Check sandbox model isolation before running.')
    fence="    import time\n    if question=='Complete selected placeholder':\n        text=str(prompt)\n        if selection!='TODO: Fill up answer' or 'seven digits' not in text or 'Hence $x=1$.' not in text or 'UNRELATED' in text:raise UserError('Unexpected edit context')\n        raise UserError('Verified bounded edit context')\n    time.sleep(4)\n    raise UserError('Offline test: no provider request')\n"
    assistant.write_text(source.replace(marker,fence+marker))
    (site/'.superpowers').mkdir()
    if '--cm' in sys.argv:
        subprocess.run([str(root/'node_modules/.bin/esbuild'),'tests/codemirror.mjs','--bundle','--outfile='+str(site/'.superpowers/cm.js')],cwd=root,check=True)
    (site/'extension/local.js').write_text('const LOCAL_KEY='+json.dumps(secrets.token_hex(32))+';')
    h=home/'.hermes/profiles/typst';h.mkdir(parents=True)
    # Exercise the skill picker without touching anyone's installed skills.
    for name in ('sympy','typst'):
        skill=h/'skills'/name/'SKILL.md';skill.parent.mkdir(parents=True)
        skill.write_text(f'---\nname: {name}\ndescription: Use for {name} examples.\n---\nUse concise notation.\n')
    env={**os.environ,'TYPST_PYTHON':exe,'HOME':str(home),'HERMES_HOME':str(h),'HERMES_DISABLE_MCP':'1'}
    for k,v in [('plugins.enabled','["typst-companion"]'),('model.provider','openai-codex'),('model.default','gpt-5')]:
        subprocess.run([exe,'-m','hermes_cli.main','config','set',k,v],env=env,cwd=site,check=True,stdout=-3)
    subprocess.run([exe,'packaging/install_profile.py'],env=env,cwd=site,check=True,stdout=subprocess.DEVNULL)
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
            status=subprocess.run([shutil.which('uv') or 'uv','run','--with','playwright','python','-u','tests/browser.py',*sys.argv[1:]],cwd=site,env={**os.environ,'TEST_PYTHON':exe})
            if (site/'.superpowers/clarify.png').exists():
                (root/'.superpowers').mkdir(exist_ok=True)
                shutil.copy2(site/'.superpowers/clarify.png',root/'.superpowers/clarify.png')
            if (site/'.superpowers/revised.png').exists():
                (root/'.superpowers').mkdir(exist_ok=True)
                shutil.copy2(site/'.superpowers/revised.png',root/'.superpowers/revised.png')
            (root/'.superpowers').mkdir(exist_ok=True)
            for shot in ('queue.png','ink.png','sidebar.png','night.png','prefs.png','selection.png','inline-cm.png','scrolled.png','thinking.png'):
                if (site/'.superpowers'/shot).exists():shutil.copy2(site/'.superpowers'/shot,root/'.superpowers'/shot)
            sys.exit(status.returncode)
    finally:task.terminate();task.wait(10)