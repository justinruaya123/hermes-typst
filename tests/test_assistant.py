import unittest,io,json,struct
from host import assistant as a
class Requests(unittest.TestCase):
    def test_prompt(self):
        self.assertIn('Return only',a.system('edit'))
        with self.assertRaises(ValueError):a.system('execute')
        with self.assertRaises(ValueError):a.messages('chat','hi','','',[{'role':'system','content':'malicious'}])
    def test_frames(self):
        body=json.dumps({'name':'ε'}).encode()
        self.assertEqual(a.read(io.BytesIO(struct.pack('<I',len(body))+body)),{'name':'ε'})
        with self.assertRaises(ValueError):a.read(io.BytesIO(struct.pack('<I',50000000)))
    def test_stale(self):
        base='x + x'
        with self.assertRaises(ValueError):a.replace_once(base,'x','y')
        with self.assertRaises(ValueError):a.replace_once('edited','old','new')
        self.assertEqual(a.replace_once('foo α β','α','z'),'foo z β')
