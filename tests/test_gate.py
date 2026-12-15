import unittest
from host import gate
class Grants(unittest.TestCase):
    def test_route(self):
        self.assertEqual(gate.project('https://typst.app/project/Test_1234?file=2'),'Test_1234')
        for url in ['http://typst.app/project/abc','https://typst.app.other.invalid/project/f','https://typst.app/project/a/b','https://typst.app/project/..','https://typst.app/']:
            with self.assertRaises(ValueError):gate.project(url)
    def test_unavailable(self):
        self.assertFalse(gate.capabilities(False,False,False)['chat'])
        self.assertFalse(gate.capabilities(True,True,False)['chat'])
        self.assertFalse(gate.capabilities(True,True,True)['sync'])
