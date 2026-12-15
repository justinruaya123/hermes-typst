import unittest
from host.scope import compile_project,select_context
class Context(unittest.TestCase):
 def test_isolation(self):
  files={'main.typ':b'alpha','other.typ':b'avoid','AGENTS.md':b'do not read'}
  c=select_context(files,['main.typ'],'alpha')
  self.assertIn('alpha',c);self.assertNotIn('avoid',c);self.assertNotIn('do not read',c)
  with self.assertRaises(ValueError):select_context(files,['absent.typ'],'')
 def test_compile(self):
  self.assertTrue(compile_project({'main.typ':b'#include "a.typ"','a.typ':b'= Chapter'},'main.typ')['ok'])
  self.assertFalse(compile_project({'main.typ':b'#let a = ('},'main.typ')['ok'])
 def test_rank(self):
  text='fallback. '*1300+'\n\nInclude KL divergence in latent model.'
  self.assertIn('KL divergence',select_context({'x.typ':text.encode()},['x.typ'],'KL divergence'))
