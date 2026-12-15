"""Project-local completed chat text. Never persist a selection, file, draft, or audio payload."""
import json,secrets,time,subprocess,re
from pathlib import Path
from .assistant import UserError

def init(db):
    db.execute('CREATE TABLE IF NOT EXISTS discussions(pid TEXT, tid TEXT, revision INTEGER, version INTEGER, modified REAL, messages TEXT, exported TEXT, PRIMARY KEY(pid,tid))')

def listing(w,state):
    with w.db() as db:
        init(db)
        return [dict(id=r['tid'],version=r['version'],time=r['modified'],title=json.loads(r['messages'])[0]['content'][:70],archived=r['revision']!=state['revision']) for r in db.execute('SELECT * FROM discussions WHERE pid=? ORDER BY modified DESC LIMIT 100',(state['pid'],))]

def read_thread(w,state,key):
    with w.db() as db:
        init(db);r=db.execute('SELECT * FROM discussions WHERE pid=? AND tid=?',(state['pid'],key)).fetchone()
        if not r:raise UserError('Thread unavailable in this project.')
        return dict(id=key,version=r['version'],messages=json.loads(r['messages']),archived=r['revision']!=state['revision'],exported=r['exported'])

def record(w,state,key,version,q,answer):
    pid=state['pid']
    with w.db() as db:
        init(db)
        if w.row(db,pid)['revision']!=state['revision']:raise UserError('Scope changed. Reconnect.')
        row=db.execute('SELECT * FROM discussions WHERE pid=? AND tid=?',(pid,key)).fetchone()
        if key is not None and (not row or row['version']!=version or row['revision']!=state['revision']):raise UserError('Thread changed. Reopen History.')
        if not row:
            if version!=0:raise UserError('Reopen History.')
            if db.execute('SELECT count(*) FROM discussions WHERE pid=?',(pid,)).fetchone()[0]>=100:raise UserError('Thread limit reached.')
            key=secrets.token_hex(16)
        messages=json.loads(row['messages']) if row else []
        messages.extend([{'role':'user','content':q},{'role':'assistant','content':answer}]);raw=json.dumps(messages,ensure_ascii=False)
        if len(raw.encode())>350000:raise UserError('Thread full. Start a new thread.')
        db.execute('INSERT OR REPLACE INTO discussions VALUES(?,?,?,?,?,?,NULL)',(pid,key,state['revision'],version+1,time.time(),raw))
        return dict(id=key,version=version+1)

def export_thread(w,state,key,version):
    from persistence_assembly import open_persistence,profile_scope
    from persistence.conversation.sessions import NewSession
    from persistence.conversation.messages import NewMessage
    t=read_thread(w,state,key)
    if t['version']!=version or t['archived']:raise UserError('Reopen the current thread first.')
    with w.db() as db:
        if w.row(db,state['pid'])['revision']!=state['revision']:raise UserError('Scope changed.')
        row=db.execute('SELECT exported FROM discussions WHERE pid=? AND tid=? AND version=?',(state['pid'],key,version)).fetchone()
        if not row:raise UserError('Thread changed.')
        store=open_persistence(profile_scope(home=w.home))
        try:
            if row[0]:
                existing=store.sessions.get(row[0])
                if not existing or existing.cwd!=state['path']:raise UserError('Hermes session missing or moved.')
                return row[0]
            sid='typst-'+secrets.token_hex(16)
            store.sessions.create(NewSession(sid,'desktop',model=state['model'].split(':',1)[-1],cwd=state['path'],profile_name='typst'))
            store.messages.append_batch(sid,[NewMessage(m['role'],m['content']) for m in t['messages']])
            if [(m.role,m.content) for m in store.messages.read_conversation(sid)]!=[(m['role'],m['content']) for m in t['messages']]:raise UserError('Hermes copy could not be verified.')
            store.sessions.set_title(sid,'Typst · '+' '.join(t['messages'][0]['content'].split())[:52]+' · '+sid[-6:])
            db.execute('UPDATE discussions SET exported=? WHERE pid=? AND tid=?',(sid,state['pid'],key));return sid
        finally:store.close()

def open_desktop(sid=None):
    if sid is not None and not re.fullmatch(r'typst-[a-f0-9]{32}',sid):raise UserError('Invalid session.')
    app=Path.home()/'.hermes/hermes-agent/apps/desktop/release/mac-arm64/Hermes.app'
    if not app.is_dir():app=Path('/Applications/Hermes.app')
    if not app.is_dir():raise UserError('Open Hermes Desktop manually.')
    url='hermes://open/'+sid+'?profile=typst' if sid else 'hermes://launch'
    if subprocess.run(['/usr/bin/open','-a',str(app),url],timeout=10,capture_output=True).returncode:raise UserError('Open Hermes Desktop manually.')
