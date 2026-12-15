"""Use in-memory browser grants, not arbitrary filesystem paths."""
import re,subprocess,tempfile,hashlib
from pathlib import Path
from .assistant import UserError
from .snapshot import validate,TEXT

OFFLINE=['/usr/bin/sandbox-exec','-p','(version 1)(allow default)(deny network*)']
def skill_root():
    return (Path.home()/'.hermes/profiles/typst/skills').resolve()

def skill_catalog(root=None):
    root=(root or skill_root()).resolve();found={}
    for file in sorted(root.rglob('SKILL.md')):
        if file.resolve()!=file or not file.is_file() or file.stat().st_size>100000 or file.stat().st_nlink!=1:continue
        if any(x.startswith('.') for x in file.relative_to(root).parts):continue
        name=file.parent.name
        if re.fullmatch('[a-zA-Z0-9_-]{1,64}',name):found.setdefault(name,file)
    return found

def skill(name):
    path=skill_catalog().get(name)
    if not path:raise UserError('Skill not available in the Typst profile.')
    text=path.read_text();return {'text':text[:3200],'pin':hashlib.sha256(text.encode()).hexdigest()}

def pages(path,data):
    if path.lower().endswith('.pdf'):
        proc=subprocess.run([*OFFLINE,str(Path(__file__).with_name('readpdf'))],input=data,capture_output=True,timeout=12)
        if proc.returncode or not proc.stdout.strip():raise UserError('PDF needs selectable text. No OCR.')
        return proc.stdout.decode('utf8','replace').split('\f')[:200]
    if Path(path).suffix.lower() not in TEXT:raise UserError('Not a text reference.')
    return [data.decode('utf-8-sig')[:500000]]

def select_context(files,names,query):
    if not isinstance(names,list) or len(names)>12:raise UserError('Choose up to 12 references.')
    terms=set(re.findall(r'\w{2,}',query.casefold()))
    output=[]
    for name in names:
        if name not in files:raise UserError('File no longer available.')
        parts=[]
        for i,text in enumerate(pages(name,files[name])):
            for start in range(0,len(text),900):
                section=text[start:start+1000];score=len(terms & set(re.findall(r'\w{2,}',section.casefold())))
                tag=name+(f' p.{i+1}' if name.lower().endswith('.pdf') else '')
                parts.append((score,f'[{tag}]\n{section}'))
        best=sorted(parts,key=lambda x:-x[0]);output.append('\n'.join(s for _,s in best[:4])[:min(3700,9200//max(1,len(names)))])
    return '\n\n'.join(output)

def compile_project(files,main):
    validate(files)
    if main not in files or not main.endswith('.typ'):raise UserError('Select a .typ entry file.')
    with tempfile.TemporaryDirectory() as folder:
        root=Path(folder)/'source'
        for name,blob in files.items():
            file=root/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(blob)
        cmd=[*OFFLINE,'/opt/homebrew/bin/typst','compile','--diagnostic-format','short','--root',str(root),'--package-path',folder+'/packages',str(root/main),folder+'/preview.pdf']
        result=subprocess.run(cmd,timeout=30,capture_output=True,cwd=root,env={'HOME':str(Path.home()),'PATH':'/usr/bin:/bin','TMPDIR':folder})
        return {'ok':result.returncode==0,'diagnostics':result.stderr.decode('utf8','replace').replace(str(root)+'/','')[:1300]}