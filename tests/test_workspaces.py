import unittest, tempfile
from pathlib import Path
from typst_agent.workspace import Workspace

class Scope(unittest.TestCase):
 def setUp(self):
  d=tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup);self.base=Path(d.name).resolve()
  self.w=Workspace(self.base/'home',self.base/'projects',{'openai-codex:a':'A','openai-codex:b':'B'})
 def test_separation(self):
  w=self.w
  a=w.bind('ABC','Same','default');b=w.bind('abc','Same','default')
  self.assertNotEqual(a['path'],b['path']);self.assertEqual(Path(a['path']).parent.name,'default')
  self.assertEqual(a,w.bind('ABC','Renamed'))
  self.assertEqual(a['path'],w.bind('ABC','Same')['path'])
  w.add('ABC',{'notes.typ':b'private'},False);self.assertEqual(w.refs('abc'),{})
  w.add('abc',{'notes.typ':b'other'},False)
  w.add('ABC',{'style.typ':b'shared'},True);self.assertEqual(len(w.refs('abc')),1)
  file=w.status('abc')['shared'][0]['id'];w.elect('abc',[file]);self.assertEqual(set(w.refs('abc').values()),{b'other',b'shared'})
  w.elect('abc',[]);self.assertEqual(list(w.refs('abc').values()),[b'other'])
  w.model('ABC','openai-codex:b');self.assertEqual(w.status('abc')['model'],'openai-codex:a')
  with self.assertRaises(ValueError):w.model('abc','evil')
  with self.assertRaises(ValueError):w.elect('abc',['not-a-grant'])
 def test_escape_and_replace(self):
  with self.assertRaises(ValueError):self.w.bind('../x','Hi')
  a=self.w.bind('p','../../../')
  self.assertTrue(Path(a['path']).is_relative_to(self.base/'projects'))
  with self.assertRaises(ValueError):self.w.add('p',{'../no':b'a'},False)
  self.w.add('p',{'a.txt':b'a'},False)
  path=next(Path(a['path']).rglob('a.txt')); path.unlink();path.symlink_to(self.base/'bad');(self.base/'bad').write_bytes(b'outside')
  with self.assertRaises(ValueError):self.w.refs('p')
 def test_different_dedicated_projects(self):
  a=self.w.bind('a','Thesis');b=self.w.bind('b','Thesis');self.assertNotEqual(a['path'],b['path'])
  self.assertTrue(Path(a['path']).is_dir());self.assertNotEqual(a['hermes'],b['hermes'])