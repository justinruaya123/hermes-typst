import unittest,tempfile,asyncio
from pathlib import Path
from typst_agent.workspace import Workspace
from host.native import dispatch
from host import relay

class Edits(unittest.TestCase):
 def setUp(self):
  d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);p=Path(d.name).resolve();self.w=Workspace(p/'profile',p/'projects',{'openai-codex:test':'test'})
  self.w.bind('a');self.w.bind('b')
 def call(self,op,pid='a',**kw):return dispatch(dict(op=op,grant=True,url='https://typst.app/project/'+pid,revision=1,**kw),lambda *_:None,self.w)
 def test_no_cross_project_log_or_patch_in_history(self):
  event={'action':'accepted','file':'notes.typ','lines':'L2','old':'private line','next':'corrected','start':0,'hash':'f'*64,'id':'A-1'}
  self.call('logEdit',event=event);self.call('logEdit',event=event)
  self.assertEqual(self.call('edits','b')['items'],[])
  items=self.call('edits')['items'];self.assertEqual(len(items),1);self.assertNotIn('private line',str(items))
  self.assertEqual(self.call('patch',eventId='A-1')['old'],'private line')
  with self.assertRaises(ValueError):self.call('patch','b',eventId='A-1')
 def test_slots(self):
  async def check():
   slots=relay.turn_slots()
   async with slots:
    self.assertFalse(slots.locked())
    async with slots:self.assertTrue(slots.locked())
   self.assertFalse(slots.locked())
  asyncio.run(check())
