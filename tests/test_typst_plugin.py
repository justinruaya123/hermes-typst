import unittest
from typst_agent import polynomial,register
class Plugin(unittest.TestCase):
 def test_exact_calculus(self):
  self.assertEqual(polynomial([1,0,-1],'derivative'),'2*x')
  self.assertEqual(polynomial([1,0,-1],'factor'),'(x - 1)*(x + 1)')
  with self.assertRaises(ValueError):polynomial(['x**7'],'factor')
 def test_no_unbounded_computation(self):
  with self.assertRaises(ValueError):polynomial([1]*120,'roots')
