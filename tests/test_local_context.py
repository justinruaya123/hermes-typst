import unittest,tempfile
from pathlib import Path
from typst_agent.workspace import Workspace
from host.mail import Mail
from host.scope import skill_catalog
class LocalContext(unittest.TestCase):
 def test_selection_by_project_and_detach(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp).resolve();w=Workspace(p/'home',p/'projects',{'openai-codex:a':'Provider'})
   w.bind('a');w.bind('b');d=p/'Notes';d.mkdir();(d/'one.md').write_text('one');(d/'two.pdf').write_bytes(b'two');(d/'SKILL.md').write_text('local');(d/'.secret.md').write_text('private');(d/'link.md').symlink_to(d/'one.md')
   w.attach('a',d);group=w.status('a')['folders'][0];self.assertEqual(sorted(i['name'] for i in group['files']),['SKILL.md','one.md','two.pdf'])
   self.assertFalse(w.refs('a'));self.assertFalse(w.status('b')['folders'])
   with self.assertRaises(ValueError):w.attach('b',d)
   with self.assertRaises(ValueError):w.attach('b',Path(w.status('a')['path']))
   with self.assertRaises(ValueError):w.choose('b',group['id'],['one.md'])
   with self.assertRaises(ValueError):w.choose('a',group['id'],['../one.md'])
   w.choose('a',group['id'],['one.md','SKILL.md']);self.assertEqual(set(w.refs('a').values()),{b'one',b'local'});self.assertFalse(w.refs('b'))
   (d/'later.md').write_text('no');(d/'one.md').write_text('updated');self.assertEqual(set(w.refs('a').values()),{b'updated',b'local'})
   (d/'one.md').unlink();(d/'one.md').symlink_to(d/'later.md')
   with self.assertRaises(ValueError):w.refs('a')
   w.detach('a',group['id']);self.assertFalse(w.refs('a'));self.assertTrue(d.exists())
 def test_skills(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp);s=p/'writing/notes/SKILL.md';s.parent.mkdir(parents=True);s.write_text('---\nname: notes\ndescription: Notes.\n---\nExample');(p/'bad').symlink_to(s.parent)
   self.assertEqual(list(skill_catalog(p)),['notes'])
 def test_only_published_live_passage(self):
  with tempfile.TemporaryDirectory() as tmp:
   box=Mail(Path(tmp));self.addCleanup(box.db.close);box.share('x','hidden')
   with self.assertRaises(ValueError):box.active()
   t=box.share('x','open',live=True);self.assertEqual(box.active()['id'],t)
   t2=box.share('y','other',live=True)
   with self.assertRaises(ValueError):box.active()
   box.revoke(t2,'y');box.stage(t,'draft');self.assertEqual(box.get(t,'x')['proposal'],'draft')
   with self.assertRaises(ValueError):box.active()
