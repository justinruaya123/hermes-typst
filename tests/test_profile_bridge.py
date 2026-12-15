import unittest,tempfile
from pathlib import Path
from typst_agent.workspace import Workspace
from host.native import dispatch
class Access(unittest.TestCase):
 def test_profile_enforces_scope_not_browser(self):
  with tempfile.TemporaryDirectory() as base:
   p=Path(base).resolve();w=Workspace(p/'agent',p/'docs',{'openai-codex:f':'Online'})
   def call(pid,op,**kw):return dispatch(dict(grant=True,url='https://typst.app/project/'+pid,op=op,**kw),lambda *a:None,workspace=w)
   a=call('a','bind',title='Alpha');b=call('b','bind',title='Beta')
   c=call('a','remember',files={'x.typ':'YWxwaGE='},revision=a['revision'])
   self.assertNotIn('alpha',call('b','preview',revision=b['revision'])['text'])
   self.assertIn('alpha',call('a','preview',revision=c['revision'])['text'])
   with self.assertRaises(ValueError):call('a','preview',revision=a['revision'])
   d=call('a','model',key='openai-codex:f',revision=c['revision'])
   with self.assertRaises(ValueError):call('a','ask',revision=d['revision'],question='hello')
   self.assertEqual(call('b','bind')['model'],'openai-codex:f')
   with w.db() as db:db.execute("UPDATE binding SET model='mlx' WHERE pid='b'")
   w2=Workspace(p/'agent',p/'docs',{'openai-codex:f':'Online'})
   self.assertEqual(w2.status('b')['model'],'openai-codex:f')
   self.assertGreater(w2.status('b')['revision'],1)
   with self.assertRaises(ValueError):w2.model('b','mlx')