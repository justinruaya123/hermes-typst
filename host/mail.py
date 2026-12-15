"""Explicit handoff only. Never sends selections to MCP automatically."""
from pathlib import Path
import secrets,sqlite3,time
from .assistant import UserError,bounded
class Mail:
    def __init__(self,root=None):
        root=root or Path.home()/'.hermes/profiles/typst/plugin-data/typst-companion/mail'
        root.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.db=sqlite3.connect(root/'drafts.sqlite')
        self.db.row_factory=sqlite3.Row
        self.db.execute('PRAGMA secure_delete=ON')
        self.db.execute('CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY, project TEXT, source TEXT, proposal TEXT, expires REAL)')
        with self.db:self.db.execute('DELETE FROM grants WHERE expires<=?',(time.time(),))
        self.db.execute('CREATE TABLE IF NOT EXISTS live(id TEXT PRIMARY KEY,heartbeat REAL)')
        self.db.execute('CREATE TABLE IF NOT EXISTS revisions(id TEXT PRIMARY KEY,comment TEXT,suggestion TEXT)')
        with self.db:
            self.db.execute('DELETE FROM live WHERE id NOT IN (SELECT id FROM grants)')
            self.db.execute('DELETE FROM revisions WHERE id NOT IN (SELECT id FROM grants)')
    def details(self,key):
        row=self.db.execute('SELECT comment,suggestion FROM revisions JOIN grants USING(id) WHERE id=? AND expires>?',(key,time.time())).fetchone()
        return dict(row) if row else None
    def active(self):
        rows=self.db.execute('SELECT grants.* FROM grants JOIN live USING(id) WHERE expires>? AND heartbeat>? AND proposal is NULL LIMIT 2',(time.time(),time.time()-8)).fetchall()
        if len(rows)!=1:raise UserError('Share exactly one active Typst selection or provide its ticket.')
        return dict(rows[0])
    def beat(self,key):
        with self.db:self.db.execute('INSERT OR REPLACE INTO live VALUES(?,?)',(key,time.time()))
    def share(self,project,source,live=False,revision=None):
        key=secrets.token_urlsafe(18)
        bounded(source,12000)
        if revision is not None:
            if not live or not isinstance(revision,dict):raise UserError('Invalid revision.')
            note=bounded(revision.get('comment'),2000).strip()
            suggested=bounded(revision.get('suggestion'),12000)
            if not note or source==suggested:raise UserError('Provide a change and comment.')
        elif not source.strip():raise UserError('Select text to share.')
        with self.db:
            self.db.execute('INSERT INTO grants VALUES(?,?,?,NULL,?)',(key,project,source,time.time()+600))
            if revision is not None:self.db.execute('INSERT INTO revisions VALUES(?,?,?)',(key,note,suggested))
            if live:self.db.execute('INSERT INTO live VALUES(?,?)',(key,time.time()))
        return key
    def get(self,key,project=None):
        row=self.db.execute('SELECT * FROM grants WHERE id=? AND expires>?',(key,time.time())).fetchone()
        if not row or (project and row['project']!=project):raise UserError('Selection expired or unavailable.')
        return dict(row)
    def stage(self,key,proposal):
        if not bounded(proposal,12000).strip():raise UserError('Empty proposal.')
        with self.db:
            if not self.db.execute('UPDATE grants SET proposal=? WHERE id=? AND expires>? AND proposal IS NULL',(proposal,key,time.time())).rowcount:raise UserError('Expired or already staged.')
    def revoke(self,key,project):
        with self.db:
            if self.db.execute('DELETE FROM grants WHERE id=? AND project=?',(key,project)).rowcount:
                self.db.execute('DELETE FROM revisions WHERE id=?',(key,))
                self.db.execute('DELETE FROM live WHERE id=?',(key,))