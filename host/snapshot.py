"""In-memory snapshot. No direct writes to project directories or cloud."""
import base64,io,re,stat,unicodedata,zipfile
from pathlib import PurePosixPath
from .assistant import UserError,bounded

TEXT={'.typ','.bib','.md','.txt','.csv','.yaml','.yml','.json','.toml'}
ASSETS={'.jpg','.jpeg','.png','.svg','.webp','.pdf','.ttf','.otf','.gif'}
LIMIT=16*1024*1024
SKILL_PATH = re.compile(r'(?:(?:\.agents|\.hermes)/)?skills/([a-zA-Z0-9_-]{1,64})/SKILL\.md')

def validate(files):
    if not files or len(files)>500 or sum(map(len,files.values()))>LIMIT:raise UserError('Select up to 500 files / 16 MiB.')
    names=set()
    for filename,data in files.items():
        key=unicodedata.normalize('NFC',bounded(filename,400)).casefold()
        parts = key.split('/')
        if filename.startswith('.') and SKILL_PATH.fullmatch(filename):
            parts = parts[1:]  # Only this exact, case-sensitive root may be hidden.
        if ('\\' in key or ':' in key or not key.isprintable()
                or any(not p or p.startswith('.') or p != p.strip() for p in parts)):
            raise UserError('Unsafe filename. Import cancelled.')
        if PurePosixPath(key).suffix not in TEXT|ASSETS or any(part in key for part in ('credentials','secret','password','private_key','token.json')):raise UserError('Unsupported or private file. Choose only relevant project files.')
        if key in names or any(key.startswith(n+'/') or n.startswith(key+'/') for n in names):raise UserError('Ambiguous paths.')
        names.add(key)
    return files

def snapshot(encoded):
    if isinstance(encoded,dict):return validate({k:base64.b64decode(v,validate=True) for k,v in encoded.items()})
    raw=base64.b64decode(bounded(encoded,24000000),validate=True)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist()
        if len(infos)>600 or sum(i.file_size for i in infos)>LIMIT:raise UserError('Archive too large.')
        files={}
        for f in infos:
            if f.orig_filename != f.filename:raise UserError('Unsafe archive member.')
            if f.is_dir():continue
            if f.filename in files or stat.S_ISLNK(f.external_attr>>16) or f.flag_bits&1 or f.compress_type not in (0,8):raise UserError('Unsafe archive member.')
            files[f.filename]=z.read(f)
    return validate(files)

def export(files):
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
        for path,data in validate(files).items():z.writestr(path,data)
    return base64.b64encode(b.getvalue()).decode('ascii')
