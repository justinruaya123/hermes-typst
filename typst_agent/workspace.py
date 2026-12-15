"""The allowlist, never contents of a parent directory, defines project context."""
import hashlib,os,re,sqlite3,stat,json
from pathlib import Path
from contextlib import contextmanager
from hermes_cli import projects_db

def digest(data):return hashlib.sha256(data).hexdigest()

def hidden_path(path):return any(part.startswith('.') for part in path.parts)

def folder(p):
    if p.resolve()!=p.absolute():raise ValueError('No linked folders.')
    p.mkdir(mode=0o700,parents=True,exist_ok=True)
    return p

class Workspace:
    def __init__(self,home:Path,root:Path,models,capabilities=None):
        self._capabilities=capabilities or {}
        self.home=folder(home.resolve());self.root=folder(root.absolute());self.models={k:v for k,v in models.items() if k.startswith('openai-codex:')}
        self.preferred=next(iter(self.models),'')
        self.store=folder(self.home/'plugin-data'/'typst-companion')/'workspace.sqlite'
        with self.db() as db:
            db.execute('CREATE TABLE IF NOT EXISTS binding(pid TEXT PRIMARY KEY,path TEXT UNIQUE,hermes TEXT,model TEXT NOT NULL,revision INTEGER DEFAULT 1)')
            db.execute('CREATE TABLE IF NOT EXISTS files(owner TEXT,ident TEXT,name TEXT,sha TEXT,PRIMARY KEY(owner,ident))')
            db.execute('CREATE TABLE IF NOT EXISTS elected(pid TEXT,ident TEXT,PRIMARY KEY(pid,ident))')
            db.execute('CREATE TABLE IF NOT EXISTS folders(pid TEXT,ident TEXT,base TEXT UNIQUE,chosen TEXT,PRIMARY KEY(pid,ident))')
            columns={r[1] for r in db.execute('PRAGMA table_info(binding)')}
            if 'effort' not in columns:db.execute("ALTER TABLE binding ADD COLUMN effort TEXT NOT NULL DEFAULT 'auto'")
            if 'tier' not in columns:db.execute("ALTER TABLE binding ADD COLUMN tier TEXT NOT NULL DEFAULT 'default'")
            # Old projects are migrated explicitly; stale tabs must reconnect.
            db.execute("UPDATE binding SET model=?,revision=revision+1 WHERE model='mlx' OR (model='' AND ?!='')",(self.preferred,self.preferred))
    @contextmanager
    def db(self):
        db=sqlite3.connect(self.store);db.row_factory=sqlite3.Row
        try:
            with db:
                db.execute('BEGIN IMMEDIATE');yield db
        finally:db.close()
    def bind(self,pid,title='',kind='own'):
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}',pid) or kind not in ('own','default'):raise ValueError('Bad project.')
        with self.db() as db:
            if not db.execute('SELECT 1 FROM binding WHERE pid=?',(pid,)).fetchone():
                name=' '.join(re.sub(r'[^\w -]',' ',title).split())[:52] or 'Untitled'
                suffix=digest(pid.encode())[:14]
                base=folder(self.root/'default') if kind=='default' else self.root
                path=folder(base/(name+'-'+suffix))
                with projects_db.connect_closing(self.home/'projects.db') as conn:
                    existing=projects_db.find_by_primary_path(conn,str(path))
                    hid=existing.id if existing else projects_db.create_project(conn,name=name,primary_path=str(path),slug='typst-'+suffix)
                db.execute('INSERT INTO binding(pid,path,hermes,model) VALUES(?,?,?,?)',(pid,str(path),hid,self.preferred))
            return self.row(db,pid)
    def row(self,db,pid):
        r=db.execute('SELECT * FROM binding WHERE pid=?',(pid,)).fetchone()
        if not r:raise ValueError('Connect the project first.')
        path=Path(r['path'])
        if path.parent not in (self.root,self.root/'default') or not path.name.endswith('-'+digest(pid.encode())[:14]):raise ValueError('Project mismatch.')
        folder(path);return dict(r)
    @property
    def capabilities(self):
        if callable(self._capabilities):self._capabilities=self._capabilities(self.models)
        return self._capabilities
    def validate_pick(self,key,effort,tier):
        if key not in self.models:raise ValueError('Unknown model.')
        caps=self.capabilities.get(key,{})
        if effort!='auto' and effort not in caps.get('efforts',[]):raise ValueError('Unsupported reasoning level.')
        if tier!='default' and tier not in caps.get('tiers',[]):raise ValueError('Unsupported speed tier.')
    def model(self,pid,key,effort='auto',tier='default'):
        self.validate_pick(key,effort,tier)
        with self.db() as db:
            self.row(db,pid)
            db.execute('UPDATE binding SET model=?,effort=?,tier=?,revision=revision+1 WHERE pid=?',(key,effort,tier,pid))
    def elect(self,pid,ids):
        if not isinstance(ids,list) or len(ids)>10 or not all(isinstance(x,str) for x in ids):raise ValueError('Invalid grant.')
        with self.db() as db:
            self.row(db,pid)
            if not set(ids)<={r[0] for r in db.execute("SELECT ident FROM files WHERE owner='*'")}:raise ValueError('Unknown reference.')
            db.execute('DELETE FROM elected WHERE pid=?',(pid,));db.executemany('INSERT INTO elected VALUES(?,?)',[(pid,i) for i in set(ids)])
            db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))
    def add(self,pid,files,shared):
        if not files or len(files)>10 or sum(map(len,files.values()))>16*1024*1024:raise ValueError('Choose up to ten files, 16 MiB.')
        with self.db() as db:
            row=self.row(db,pid);owner='*' if shared else pid
            base=folder(self.root/'Shared') if shared else Path(row['path'])
            for name,data in files.items():
                if not re.fullmatch(r'[\w -][\w .()-]{0,130}\.(?:txt|typ|md|bib|csv|pdf|json)',name,re.I) or name!=name.strip():raise ValueError('Choose an individual reference file.')
                sha=digest(data);ident=digest(name.encode()+bytes(1)+data)[:24]
                dest=folder(base/'References'/ident)/name
                if not dest.exists():
                    with dest.open('xb') as f:f.write(data)
                if dest.is_symlink() or dest.stat().st_nlink!=1 or dest.stat().st_size!=len(data) or digest(dest.read_bytes())!=sha:raise ValueError('Reference conflict.')
                db.execute('INSERT OR IGNORE INTO files VALUES(?,?,?,?)',(owner,ident,name,sha))
                if shared:db.execute('INSERT OR IGNORE INTO elected VALUES(?,?)',(pid,ident))
            db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))
    def status(self,pid):
        with self.db() as db:
            return {**self.row(db,pid),'models':self.models,'folders':self.folders(db,pid),'private':[dict(r) for r in db.execute('SELECT ident AS id,name FROM files WHERE owner=?',(pid,))],
                'shared':[dict(r) for r in db.execute("SELECT ident AS id,name,EXISTS(SELECT 1 FROM elected e WHERE e.pid=? AND e.ident=f.ident) AS checked FROM files f WHERE owner='*' ORDER BY name",(pid,))]}
    def forget(self,pid,ident):
        with self.db() as db:
            self.row(db,pid);db.execute('DELETE FROM files WHERE owner=? AND ident=?',(pid,ident));db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))
    def refs(self,pid):
        files={};total=0
        with self.db() as db:
            row=self.row(db,pid)
            for r in db.execute("SELECT * FROM files WHERE owner=? OR (owner='*' AND ident IN (SELECT ident FROM elected WHERE pid=?)) ORDER BY owner,name",(pid,pid)):
                shared=r['owner']=='*';base=folder(self.root/'Shared') if shared else Path(row['path'])
                path=base/'References'/r['ident']/r['name']
                if not path.is_relative_to(base) or path.resolve()!=path or not path.is_file():raise ValueError('Reference moved or linked.')
                with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW),'rb') as f:
                    meta=os.fstat(f.fileno());total+=meta.st_size
                    if not stat.S_ISREG(meta.st_mode) or meta.st_nlink!=1 or total>16*1024*1024 or len(files)>=12:raise ValueError('Too many references or unsafe file.')
                    data=f.read(16*1024*1024+1)
                if digest(data)!=r['sha']:raise ValueError('Reference changed since approval.')
                files[('Shared' if shared else 'Project')+'/'+r['ident'][:7]+'/'+r['name']]=data
            for item in db.execute('SELECT * FROM folders WHERE pid=?',(pid,)):
                base=Path(item['base']);allowed=self.entries(base)
                for name in json.loads(item['chosen']):
                    if name not in allowed:raise ValueError('Local reference changed. Review folder permissions.')
                    path=base/name
                    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW),'rb') as f:
                        meta=os.fstat(f.fileno());total+=meta.st_size
                        if not stat.S_ISREG(meta.st_mode) or meta.st_nlink!=1 or total>16777216 or len(files)>=12:raise ValueError('Local reference exceeds limits.')
                        data=f.read(16777217)
                        if len(data)!=meta.st_size:raise ValueError('File changed during read.')
                        files['Local/'+item['ident']+'/'+name]=data
        return files
    @staticmethod
    def entries(base):
        if base.resolve()!=base or not base.is_dir():return []
        result=[]
        for parent,dirs,files in os.walk(base,followlinks=False):
            root=Path(parent);depth=len(root.relative_to(base).parts)
            dirs[:]=sorted(d for d in dirs if depth<4 and not d.startswith('.') and d not in ('node_modules','venv','build','__pycache__') and not (root/d).is_symlink())
            for name in sorted(files):
                p=root/name;rel=str(p.relative_to(base))
                if name.startswith('.') or p.suffix.lower() not in {'.md','.pdf','.txt','.typ','.csv','.bib'}:continue
                if any(bad in rel.casefold() for bad in ('credential','password','secret','private_key')):continue
                if p.is_symlink() or not p.is_file() or p.stat().st_nlink!=1 or p.stat().st_size>16777216 or len(rel)>240:continue
                result.append(rel)
                if len(result)>=250:return result
        return result
    def folders(self,db,pid):
        items=[]
        for r in db.execute('SELECT * FROM folders WHERE pid=?',(pid,)):
            path=Path(r['base']);chosen=set(json.loads(r['chosen']));names=self.entries(path)
            items.append({'id':r['ident'],'path':str(path),'files':[{'name':n,'checked':n in chosen} for n in names],'missing':bool(chosen-set(names))})
        return items
    def attach(self,pid,path):
        base=Path(path).expanduser();user=Path.home()
        if not base.is_absolute() or not base.is_dir() or base.resolve()!=base or base in (user,user/'Documents',user/'Downloads',user/'Desktop') or user.is_relative_to(base) or hidden_path(base):raise ValueError('Pick a specific folder.')
        if base.is_relative_to(self.root) or self.root.is_relative_to(base) or base.is_relative_to(self.home):raise ValueError('Use an external reference folder.')
        with self.db() as db:
            self.row(db,pid)
            if db.execute('SELECT count(*) FROM folders WHERE pid=?',(pid,)).fetchone()[0]>=6:raise ValueError('At most six local folders.')
            for r in db.execute('SELECT base FROM folders'):
                p=Path(r[0]);
                if p.is_relative_to(base) or base.is_relative_to(p):raise ValueError('Overlapping project folder.')
            db.execute('INSERT INTO folders VALUES(?,?,?,?)',(pid,digest(str(base).encode())[:15],str(base),'[]'))
            db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))
    def choose(self,pid,ident,names):
        with self.db() as db:
            row=db.execute('SELECT base FROM folders WHERE pid=? AND ident=?',(pid,ident)).fetchone()
            if not row or not isinstance(names,list) or len(names)>12 or not all(isinstance(n,str) for n in names) or not set(names)<=set(self.entries(Path(row[0]))):raise ValueError('Invalid folder grant.')
            db.execute('UPDATE folders SET chosen=? WHERE pid=? AND ident=?',(json.dumps(sorted(set(names))),pid,ident))
            db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))
    def detach(self,pid,ident):
        with self.db() as db:
            db.execute('DELETE FROM folders WHERE pid=? AND ident=?',(pid,ident))
            db.execute('UPDATE binding SET revision=revision+1 WHERE pid=?',(pid,))