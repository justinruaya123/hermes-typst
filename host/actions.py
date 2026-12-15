"""Local-only activity and bounded, immutable review checkpoints."""
import json,re,time
from .assistant import UserError,bounded


def dispatch(w,state,request):
    pid=state['pid'];op=request['op']
    with w.db() as db:
        if w.row(db,pid)['revision']!=state['revision']:raise UserError('Scope changed.')
        db.execute('CREATE TABLE IF NOT EXISTS edit_log(pid TEXT, id TEXT, stamp REAL, revision INTEGER, info TEXT, patch TEXT, PRIMARY KEY(pid,id))')
        if op=='edits':
            rows=db.execute('SELECT info, stamp FROM edit_log WHERE pid=? AND revision=? ORDER BY stamp DESC LIMIT 100',(pid,state['revision']))
            return {'items':[dict(json.loads(r[0]),time=r[1]) for r in rows]}
        if op=='patch':
            row=db.execute('SELECT info,patch FROM edit_log WHERE pid=? AND revision=? AND id=?',(pid,state['revision'],bounded(request.get('eventId'),80))).fetchone()
            if not row:raise UserError('Checkpoint not found in this project revision.')
            return {**json.loads(row[0]),**json.loads(row[1])}
        evt=request.get('event');
        if not isinstance(evt,dict):raise UserError('Malformed event.')
        info={k:bounded(evt.get(k,''),size) for k,size in [('id',80),('job',80),('thread',80),('action',20),('file',360),('lines',80),('scope',24)]}
        if not re.fullmatch(r'[a-zA-Z0-9_-]+',info['id']) or info['action'] not in ('accepted','reverted','rejected','cancelled','revised','conflict','failed','proposed','completed','staged','started'):
            raise UserError('Invalid activity.')
        patch={k:bounded(evt.get(k,''),32000) for k in ('old','next')};start=evt.get('start',0)
        if type(start)!=int or start<0:raise UserError('Invalid offset.')
        digest=bounded(evt.get('hash',''),64)
        if digest and not re.fullmatch('[a-f0-9]{64}',digest):raise UserError('Invalid fingerprint.')
        patch.update(start=start,hash=digest)
        info['checkpoint']=bool(digest and info['file'] and info['action'] in ('accepted','reverted','completed'))
        db.execute('INSERT OR IGNORE INTO edit_log VALUES(?,?,?,?,?,?)',(pid,info['id'],time.time(),state['revision'],json.dumps(info),json.dumps(patch)))
        return {'id':info['id']}
