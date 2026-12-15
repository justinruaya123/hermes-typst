import io,unittest,zipfile,base64
from host.snapshot import snapshot,export

def package(names):
 b=io.BytesIO()
 with zipfile.ZipFile(b,'w') as z:
  for name in names:z.writestr(name,b'hello')
 return base64.b64encode(b.getvalue()).decode()
class Snapshot(unittest.TestCase):
 def test_escape(self):
  for paths in [['../x.typ'],['a/./../x'],['/x'],['a.typ','A.typ'],['.env'],['a\\x.typ'],['x.exe'],['a/.git/config'],['a.typ','a.typ/b.typ']]:
   with self.assertRaises(ValueError):snapshot(package(paths))
 def test_roundtrip(self):
  f=snapshot(package(['a/main.typ','plot.png']));self.assertEqual(f,{'a/main.typ':b'hello','plot.png':b'hello'})
  self.assertEqual(snapshot(export(f)),f)
