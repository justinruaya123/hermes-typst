import unittest
from host.native import dispatch
class Bounds(unittest.TestCase):
 def test_no_implicit_grant(self):
  for r in [{'op':'ask'},{'op':'unknown','grant':True},{'op':'ask','grant':True,'url':'https://example.com'}]:
   with self.assertRaises(ValueError):dispatch({'url':'https://typst.app/project/test',**r},lambda *a:None)
 def test_portable_snapshot_result(self):
  r=dispatch(dict(op='inspect',grant=True,url='https://typst.app/project/test',files={'main.typ':'aGk='}),lambda *a:None)
  self.assertEqual(r['names'],['main.typ'])
