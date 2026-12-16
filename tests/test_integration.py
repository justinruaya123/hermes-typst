import base64,tempfile,unittest,io,zipfile
from host.native import dispatch
from host.snapshot import snapshot
class Roundtrip(unittest.TestCase):
 def test_project(self):
  b=io.BytesIO()
  with zipfile.ZipFile(b,'w') as z:
   z.writestr('main.typ','#include "notes/a.typ"');z.writestr('notes/a.typ','= Sample heading');z.writestr('fig.png',bytes(range(256)))
  req={'grant':True,'op':'export','url':'https://typst.app/project/Sample1','files':base64.b64encode(b.getvalue()).decode(),'entry':'main.typ','changes':[{'target':'notes/a.typ','source':'= Sample heading','replacement':'= Probability'},{'target':'main.typ','source':'#include','replacement':'= Course\n#include'}]}
  chunks=[];result=dispatch(req,lambda k,v:chunks.append(v));self.assertTrue(result['ok'])
  files=snapshot(''.join(chunks));self.assertEqual(files['notes/a.typ'],b'= Probability');self.assertEqual(files['fig.png'],bytes(range(256)));self.assertTrue(files['main.typ'].startswith(b'= Course'))
  with self.assertRaises(ValueError):dispatch({**req,'changes':req['changes']*2},lambda *a:None)
 def test_rejected_skill(self):
  with self.assertRaises(ValueError):dispatch(dict(url='https://typst.app/project/abc',grant=True,op='preview',skill='unavailable-example',pin='old'),lambda *a:None)