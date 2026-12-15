import tempfile, unittest
from pathlib import Path
from typst_agent.workspace import Workspace
from host.assistant import request_options

class Picker(unittest.TestCase):
 def test_per_project(self):
  with tempfile.TemporaryDirectory() as tmp:
   home=Path(tmp).resolve();key='openai-codex:example';models={key:'Example'}
   caps={key:{'efforts':['low','high'],'tiers':['priority'],'context':872000}}
   w=Workspace(home/'home',home/'projects',models,caps)
   a=w.bind('a');w.bind('b');w.model('a',key,'high','priority')
   reopened=Workspace(home/'home',home/'projects',models,caps)
   self.assertEqual(reopened.status('a')['effort'],'high');self.assertEqual(reopened.status('a')['tier'],'priority')
   self.assertGreater(reopened.status('a')['revision'],a['revision']);self.assertEqual(reopened.status('b')['tier'],'default')
   with self.assertRaises(ValueError):w.model('a',key,'max','priority')
   with self.assertRaises(ValueError):w.model('a',key,'high','ultrafast')
 def test_route(self):
  self.assertEqual(request_options('high','priority'),{'reasoning_config':{'enabled':True,'effort':'high'},'service_tier':'priority'})
  self.assertEqual(request_options('auto','default'),{'service_tier':'default'})
