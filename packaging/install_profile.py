"""Additive, profile-only local deployment. No writes to the default agent."""
from pathlib import Path
import shutil,sys,os,subprocess
from hermes_constants import get_hermes_home
root=Path(__file__).resolve().parents[1]
home=get_hermes_home().resolve()
if home.name!='typst' or home.parent.name!='profiles' or not (home/'config.yaml').is_file():sys.exit('Run under the created typst profile.')
os.umask(0o077)
dest=home/'plugins/typst-companion'
if dest.exists() and not (dest/'.typst-owned').is_file():sys.exit('Refusing to overwrite unrelated plugin')
dest.mkdir(exist_ok=True,parents=True);(dest/'.typst-owned').touch()
for name in ['plugin.yaml','__init__.py','workspace.py']:
    shutil.copy2(root/'typst_agent'/name,dest/name)
for name in ('productivity/exam-preparation','creative/humanizer','research/grounded-citations'):
    origin=home.parent.parent/'skills'/name;target=home/'skills'/name
    if origin.is_dir() and not target.exists():shutil.copytree(origin,target,ignore=shutil.ignore_patterns('__pycache__','.git','*.pyc','.env'))
for sub in ('default','Shared'):
    (Path.home()/'Documents/Typst'/sub).mkdir(mode=0o700,parents=True,exist_ok=True)
runtime=dest/'runtime'
(runtime/'host').mkdir(parents=True,exist_ok=True)
for name in ('__init__.py','mcp_server.py','mail.py','assistant.py','gate.py'):
    shutil.copy2(root/'host'/name,runtime/'host'/name)
launcher=dest/'mcp'
import shlex
launcher.write_text('#!/bin/sh\nset -eu\numask 077\ncd "$(dirname "$0")/runtime"\nexec '+shlex.quote(sys.executable)+' -s -B -m host.mcp_server\n')
launcher.chmod(0o700)
print(dest)
