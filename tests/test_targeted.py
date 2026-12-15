import unittest
from host import assistant

class Targeted(unittest.TestCase):
 def test_replacement_contract(self):
  for mode in ('edit','fix'):
   request=assistant.system(mode)
   self.assertIn('style',request)
   self.assertIn('TODO',request)
   self.assertIn('only the selected',request)
 def test_reject_request_for_material_as_source(self):
  with self.assertRaisesRegex(assistant.UserError,'context'):
   assistant.check_edit('TODO: fill', '// Please attach the problem statement and an example.',{})
  self.assertEqual(assistant.check_edit('TODO: fill','Use $x$ here.',{}),'Use $x$ here.')
 def test_outside_scope_and_wrapped_answer(self):
  frame={'before':'#item([Question?], answer: answer[\n  ','after':'\n])','examples':['Thus $x=1$.']}
  for bad in ['answer: answer[Use $x$.]', '#item([Question?], answer: answer[\n  changed\n])','// I need more context.']:
   with self.assertRaises(assistant.UserError):assistant.check_edit('TODO',bad,frame)
  with self.assertRaises(assistant.UserError):assistant.edit_frame({'examples':['a'*7000]})
