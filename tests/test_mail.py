import tempfile,unittest
from pathlib import Path
from host.mail import Mail
class Sharing(unittest.TestCase):
 def test_revocation_replay_and_isolation(self):
  with tempfile.TemporaryDirectory() as root:
   m=Mail(Path(root));self.addCleanup(m.db.close);ticket=m.share('first','α')
   self.assertEqual(m.get(ticket)['source'],'α')
   with self.assertRaises(ValueError):m.get(ticket,'other')
   m.stage(ticket,'beta')
   with self.assertRaises(ValueError):m.stage(ticket,'x')
   self.assertEqual(m.get(ticket,'first')['proposal'],'beta');m.revoke(ticket,'first')
   with self.assertRaises(ValueError):m.get(ticket)
 def test_revision_scope_and_expiry(self):
  with tempfile.TemporaryDirectory() as root:
   box=Mail(Path(root));self.addCleanup(box.db.close)
   key=box.share('project','',live=True,revision={'comment':'Use point units','suggestion':'14'})
   self.assertEqual(box.details(key),{'comment':'Use point units','suggestion':'14'})
   self.assertEqual(box.active()['source'],'')
   box.stage(key,'14pt')
   with self.assertRaises(ValueError):box.stage(key,'15pt')
   box.revoke(key,'project');self.assertIsNone(box.details(key))
   with self.assertRaises(ValueError):box.share('project','x',live=True,revision={'comment':'','suggestion':'13'})
   with self.assertRaises(ValueError):box.share('project','x',live=True,revision={'comment':'x'*2001,'suggestion':'13'})
