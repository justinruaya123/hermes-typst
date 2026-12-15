"""Project index and versioned briefs for completed text in native Hermes sessions."""
import json
import os
import re
import secrets
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path

from .assistant import UserError, bounded


_CHANGED = 'Thread changed. Reopen History.'
_UNSAFE = 'Hermes history is not a completed text conversation. Check it in Desktop.'
_MEDIA = re.compile(r'data:[^,\s]{0,200};base64,|\[The user attached (?:an image:|an audio file at:|a video at:)', re.I)


def _plain(text):
    return isinstance(text, str) and not _MEDIA.search(text)


def _cached(raw):
    messages = json.loads(raw)
    if not isinstance(messages, list) or len(messages) % 2:
        raise UserError(_UNSAFE)
    for i, m in enumerate(messages):
        if (not isinstance(m, dict) or set(m) != {'role', 'content'}
                or m['role'] != ('assistant' if i % 2 else 'user') or not _plain(m['content'])):
            raise UserError(_UNSAFE)
    return messages


def init(db):
    # Only the companion's workspace schema lives here. Keep old links and snapshots.
    db.execute('CREATE TABLE IF NOT EXISTS discussions(pid TEXT, tid TEXT, revision INTEGER, '
               'version INTEGER, modified REAL, messages TEXT, exported TEXT, PRIMARY KEY(pid,tid))')
    columns = {r[1] for r in db.execute('PRAGMA table_info(discussions)')}
    if 'brief' not in columns:
        db.execute("ALTER TABLE discussions ADD COLUMN brief TEXT NOT NULL DEFAULT ''")
    if 'head' not in columns:
        db.execute('ALTER TABLE discussions ADD COLUMN head INTEGER')


def _scope(w, db, state):
    current = w.row(db, state['pid'])
    if current['revision'] != state['revision'] or current['path'] != state['path']:
        raise UserError('Scope changed. Reconnect.')
    init(db)


def listing(w, state):
    with w.db() as db:
        _scope(w, db, state)
        rows = db.execute('SELECT * FROM discussions WHERE pid=? ORDER BY modified DESC LIMIT 100',
                          (state['pid'],))
        result = []
        for row in rows:
            try:
                messages = _cached(row['messages'])
                title = messages[0]['content'][:70] if messages else (row['brief'][:70] or 'New thread')
            except ValueError:
                title = 'Unavailable thread'
            result.append(dict(id=row['tid'], version=row['version'], time=row['modified'],
                               title=title, archived=row['revision'] != state['revision']))
        return result


def _load(db, state, key):
    if not isinstance(key, str):
        raise UserError('Thread unavailable in this project.')
    row = db.execute('SELECT * FROM discussions WHERE pid=? AND tid=?', (state['pid'], key)).fetchone()
    if not row:
        raise UserError('Thread unavailable in this project.')
    return dict(id=key, version=row['version'], messages=_cached(row['messages']),
                archived=row['revision'] != state['revision'], exported=row['exported'],
                brief=row['brief'], head=row['head'])


def _target(db, state, key, version):
    if type(version) is not int:
        raise UserError(_CHANGED)
    if key is not None:
        t = _load(db, state, key)
        if t['archived'] or version != t['version']:
            raise UserError(_CHANGED)
        return t
    if version != 0:
        raise UserError(_CHANGED)
    if db.execute('SELECT count(*) FROM discussions WHERE pid=?', (state['pid'],)).fetchone()[0] >= 100:
        raise UserError('Thread limit reached.')
    return dict(id=secrets.token_hex(16), version=0, messages=[], archived=False,
                exported=None, brief='', head=None)


def _encode(messages):
    raw = json.dumps(messages, ensure_ascii=False)
    if len(raw.encode()) > 350000:
        raise UserError('Thread full. Start a new thread.')
    return raw


def _save(db, state, t):
    db.execute('INSERT OR REPLACE INTO discussions '
               '(pid,tid,revision,version,modified,messages,exported,brief,head) VALUES(?,?,?,?,?,?,?,?,?)',
               (state['pid'], t['id'], state['revision'], t['version'], time.time(),
                _encode(t['messages']), t['exported'], t['brief'], t['head']))


@contextmanager
def _session(w, state, t, messages):
    from persistence import PersistenceError, SessionId
    from persistence.conversation.sessions import NewSession
    from persistence_assembly import open_persistence, profile_scope, store_exists

    scope = profile_scope(home=w.home)
    sid = t['exported']
    if sid is not None and (not re.fullmatch(r'typst-[a-f0-9]{32}', sid) or not store_exists(scope)):
        raise UserError('Hermes session unavailable.')
    try:
        with open_persistence(scope) as store:
            if sid is None:
                sid = SessionId('typst-' + secrets.token_hex(16))
                store.sessions.create(NewSession(sid, 'desktop', model=state['model'].split(':', 1)[-1],
                                                cwd=state['path'], profile_name='typst'))
                title = ' '.join(messages[0]['content'].split())[:52]
                store.sessions.set_title(sid, f'Typst · {title} · {sid[-6:]}')
            lease = dict(session_id=sid, holder=f'pid={os.getpid()}:turn={secrets.token_hex(16)}')
            if not store.coordination.try_acquire_turn_lease(**lease):
                raise UserError('Hermes is still working. Reopen History when finished.')
            try:
                session = store.sessions.get(sid)
                if (not session or session.cwd != state['path'] or session.profile_name != 'typst'
                        or session.source != 'desktop' or session.parent_session_id or session.archived
                        or session.hidden or store.coordination.get_compression_lock_holder(session_id=sid)):
                    raise UserError('Hermes session unavailable or moved.')
                yield store, sid, lease['holder']
            finally:
                store.coordination.release_turn_lease(**lease)
    except PersistenceError as exc:
        raise UserError('Hermes session unavailable. Reopen History.') from exc


def _transcript(store, sid):
    # Stored content, not model replay (which may substitute API prompts). Never
    # copy tool arguments, results, reasoning, metadata or multimodal parts.
    from persistence.conversation.messages import TranscriptRead
    messages, ids = [], []
    for m in store.messages.read_transcript(sid, TranscriptRead(tool_preview_chars=1)):
        waiting = len(messages) % 2 == 1
        if waiting and (m.role == 'tool' or (m.role == 'assistant' and m.tool_calls)):
            continue
        if (m.role != ('assistant' if waiting else 'user') or m.display_kind or m.compressed_summary
                or m.tool_calls or m.tool_call_id or m.tool_name or not _plain(m.content)
                or (waiting and (not m.content.strip() or m.finish_reason not in (None, 'stop', 'completed', 'end_turn')))):
            raise UserError(_UNSAFE)
        messages.append(dict(role=m.role, content=m.content))
        ids.append(m.id)
    if len(messages) % 2:
        raise UserError(_UNSAFE)
    return messages, ids


def _sync(w, state, t, *, turn=(), refresh=False):
    """Under the workspace write transaction, fence the native check/append too.

    Only a read may advance the cached prefix from Desktop. A late reply must
    never be appended to a conversation the editor hasn't seen.
    """
    from persistence.conversation.messages import NewMessage
    expected = [*t['messages'], *turn]
    _encode(expected)  # Reject oversized turns before creating or extending a session.
    with _session(w, state, t, expected) as (store, sid, holder):
        current, ids = _transcript(store, sid)
        prefix = t['messages'] if t['exported'] else []
        n = len(prefix)
        if current[:n] != prefix or (t['head'] is not None and (not n or ids[n-1] != t['head'])):
            raise UserError('Hermes history was rewritten. Check it in Desktop.')
        if len(current) > n:
            if not refresh:
                raise UserError(_CHANGED)
            t['version'] += (len(current) - n) // 2
        elif len(expected) > n:
            batch = [NewMessage(m['role'], m['content']) for m in expected[n:]]
            store.messages.append_batch(sid, batch, turn_lease_holder=holder)
            current, ids = _transcript(store, sid)
            if current != expected:
                raise UserError('Hermes history could not be verified.')
        if not ids:
            raise UserError(_UNSAFE)
        advanced = t['head'] != ids[-1]
        t.update(exported=sid, messages=current, head=ids[-1])
        return advanced


def read_thread(w, state, key):
    with w.db() as db:
        _scope(w, db, state)
        t = _load(db, state, key)
        if t['exported'] and not t['archived']:
            if _sync(w, state, t, refresh=True):
                _save(db, state, t)
        t.pop('head')
        return t


def record(w, state, key, version, q, answer):
    if not _plain(q) or not _plain(answer) or not answer.strip():
        raise UserError(_UNSAFE)
    turn = [dict(role='user', content=q), dict(role='assistant', content=answer)]
    with w.db() as db:
        _scope(w, db, state)
        t = _target(db, state, key, version)
        _sync(w, state, t, turn=turn)
        t['version'] += 1
        _save(db, state, t)
        return dict(id=t['id'], version=t['version'])


def save_brief(w, state, key, version, text):
    bounded(text, 4000)
    with w.db() as db:
        _scope(w, db, state)
        t = _target(db, state, key, version)
        if t['exported']:
            _sync(w, state, t)
        t['brief'] = text
        t['version'] += 1
        _save(db, state, t)
        t.pop('head')
        return t


def export_thread(w, state, key, version):
    with w.db() as db:
        _scope(w, db, state)
        t = _target(db, state, key, version)
        if not t['messages']:
            raise UserError('Complete a turn before opening this thread in Desktop.')
        if _sync(w, state, t):
            _save(db, state, t)
        return t['exported']


def open_desktop(sid=None):
    if sid is not None and not re.fullmatch(r'typst-[a-f0-9]{32}',sid):raise UserError('Invalid session.')
    app=Path.home()/'.hermes/hermes-agent/apps/desktop/release/mac-arm64/Hermes.app'
    if not app.is_dir():app=Path('/Applications/Hermes.app')
    if not app.is_dir():raise UserError('Open Hermes Desktop manually.')
    url='hermes://open/'+sid+'?profile=typst' if sid else 'hermes://launch'
    if subprocess.run(['/usr/bin/open','-a',str(app),url],timeout=10,capture_output=True).returncode:raise UserError('Open Hermes Desktop manually.')