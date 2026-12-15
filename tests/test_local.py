import unittest
from host.relay import signature,valid
class Local(unittest.TestCase):
 def test_role_and_challenge(self):
  key='123'*22;mac=signature(key,'server','a','b')
  self.assertTrue(valid(mac,key,'server','a','b'))
  self.assertFalse(valid(mac,key,'client','a','b'))
  self.assertFalse(valid(mac,key,'server','c','b'))
  self.assertFalse(valid(mac,'another','server','a','b'))
