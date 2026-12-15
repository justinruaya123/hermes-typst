import json
import tempfile
import unittest
from pathlib import Path

from persistence.conversation.messages import NewMessage
from persistence_assembly import open_persistence, profile_scope
from host import threads
from typst_agent.workspace import Workspace


class Continuity(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.w = Workspace(root/'profiles/typst', root/'docs', {'openai-codex:f': 'Example'})
        self.a = self.w.bind('a')
        self.store = self.enterContext(open_persistence(profile_scope(home=self.w.home)))

    def start(self):
        key = threads.record(self.w, self.a, None, 0, 'Q', 'A')['id']
        return key, threads.export_thread(self.w, self.a, key, 1)

    def test_one_session_both_directions(self):
        key = threads.record(self.w, self.a, None, 0, 'Q', 'A')['id']
        sid = threads.read_thread(self.w, self.a, key)['exported']
        self.assertTrue(sid)
        self.assertEqual(self.store.sessions.get(sid).profile_name, 'typst')
        self.store.messages.append_batch(sid, [NewMessage('user', 'Desktop', api_content='private'),
            NewMessage('assistant', 'private', tool_calls=({'id': 't', 'type': 'function',
                'function': {'name': 'lookup', 'arguments': '{}'}},)),
            NewMessage('tool', 'private', tool_call_id='t'),
            NewMessage('assistant', 'Reply', reasoning='private')])
        with self.assertRaises(ValueError):
            threads.record(self.w, self.a, key, 1, 'late', 'answer')
        with self.assertRaises(ValueError):
            threads.save_brief(self.w, self.a, key, 1, 'late')
        t = threads.read_thread(self.w, self.a, key)
        self.assertEqual([m['content'] for m in t['messages']], ['Q', 'A', 'Desktop', 'Reply'])
        self.assertNotIn('private', str(t))
        self.assertEqual(t['version'], 2)
        self.assertEqual(threads.read_thread(self.w, self.a, key), t)
        self.assertEqual(threads.record(self.w, self.a, key, 2, 'Next', 'Done'), dict(id=key, version=3))
        self.assertEqual(threads.export_thread(self.w, self.a, key, 3), sid)
        self.assertEqual([m.content for m in self.store.messages.read_transcript(sid)],
                         ['Q', 'A', 'Desktop', 'private', 'private', 'Reply', 'Next', 'Done'])

    def test_busy_rewritten_or_moved_session_is_not_extended(self):
        key, sid = self.start()
        lease = dict(session_id=sid, holder='desktop')
        self.assertTrue(self.store.coordination.try_acquire_turn_lease(**lease))
        with self.assertRaises(ValueError):
            threads.record(self.w, self.a, key, 1, 'race', 'answer')
        self.store.coordination.release_turn_lease(**lease)
        first = self.store.messages.read_transcript(sid)[0]
        self.store.messages.set_user_message_content(sid, first.id, 'changed')
        with self.assertRaises(ValueError):
            threads.read_thread(self.w, self.a, key)
        self.store.messages.set_user_message_content(sid, first.id, 'Q')
        self.store.sessions.update_cwd(sid, self.w.bind('b')['path'])
        with self.assertRaises(ValueError):
            threads.read_thread(self.w, self.a, key)
        self.assertEqual(len(self.store.messages.read_transcript(sid)), 2)

    def test_incomplete_and_non_text_turns_stay_out(self):
        key, sid = self.start()
        self.store.messages.append(sid, NewMessage('user', 'pending'))
        with self.assertRaises(ValueError):
            threads.read_thread(self.w, self.a, key)
        self.store.messages.append_batch(sid, [NewMessage('assistant', 'done'),
            NewMessage('user', [{'type': 'image_url', 'image_url': {'url': 'private'}}]),
            NewMessage('assistant', 'caption')])
        with self.assertRaises(ValueError):
            threads.export_thread(self.w, self.a, key, 1)
        self.assertEqual(threads.listing(self.w, self.a)[0]['version'], 1)

    def test_inline_media_never_enters_text_history(self):
        key, sid = self.start()
        self.store.messages.append_batch(sid, [NewMessage('user', 'data:image/png;base64,AAAA'),
                                               NewMessage('assistant', 'caption')])
        with self.assertRaises(ValueError):
            threads.read_thread(self.w, self.a, key)

    def test_brief_before_chat_and_archived_scope(self):
        t = threads.save_brief(self.w, self.a, None, 0, 'π'*4000)
        key = t['id']
        self.assertEqual(t['messages'], [])
        self.assertEqual(t, threads.read_thread(self.w, self.a, key))
        self.assertEqual(threads.listing(self.w, self.a)[0]['id'], key)
        threads.record(self.w, self.a, key, 1, 'Q', 'A')
        self.assertEqual(threads.read_thread(self.w, self.a, key)['brief'], 'π'*4000)
        for version, text in [(1, 'stale'), (2, 'x'*4001), (2, None)]:
            with self.assertRaises(ValueError):
                threads.save_brief(self.w, self.a, key, version, text)
        cleared = threads.save_brief(self.w, self.a, key, 2, '')
        self.assertEqual((cleared['brief'], cleared['version']), ('', 3))
        self.assertEqual([m.content for m in self.store.messages.read_transcript(cleared['exported'])], ['Q', 'A'])
        self.w.elect('a', [])
        fresh = self.w.status('a')
        self.assertTrue(threads.read_thread(self.w, fresh, key)['archived'])
        for state in [self.a, fresh, self.w.bind('b')]:
            with self.assertRaises(ValueError):
                threads.save_brief(self.w, state, key, 3, 'wrong project or scope')

    def test_unlinked_legacy_history_survives_upgrade(self):
        old = [{'role': 'user', 'content': 'old'}, {'role': 'assistant', 'content': 'reply'}]
        with self.w.db() as db:
            db.execute('CREATE TABLE discussions(pid TEXT, tid TEXT, revision INTEGER, version INTEGER, '
                       'modified REAL, messages TEXT, exported TEXT, PRIMARY KEY(pid,tid))')
            db.execute('INSERT INTO discussions VALUES(?,?,?,?,?,?,NULL)', ('a', 'old', 1, 1, 1, json.dumps(old)))
        self.assertEqual(threads.read_thread(self.w, self.a, 'old')['messages'], old)
        threads.record(self.w, self.a, 'old', 1, 'new', 'response')
        t = threads.read_thread(self.w, self.a, 'old')
        self.assertTrue(t['exported'])
        self.assertEqual([m.content for m in self.store.messages.read_transcript(t['exported'])],
                         ['old', 'reply', 'new', 'response'])
