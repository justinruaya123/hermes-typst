import base64, tempfile,unittest
from pathlib import Path
from host.native import dispatch
from typst_agent.workspace import Workspace

def pack(files):return {p:base64.b64encode(v.encode()).decode() for p,v in files.items()}
class ReviewCase(unittest.TestCase):
 def setUp(self):
  temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup);root=Path(temp.name).resolve();self.w=Workspace(root/'profile',root/'projects',{'openai-codex:test':'test'});self.state=self.do('bind')
 def do(self,op,**kw):
  return dispatch(dict(grant=True,revision=1,url='https://typst.app/project/Unique',op=op,**kw),lambda *_:None,self.w)
 def test_guidance_revision(self):
  snap=pack({'AGENTS.md':'Use careful notation.', 'main.typ':'= Intro','chapter.typ':'Exercise text'})
  scan=self.do('workspace',files=snap);self.assertIn('AGENTS.md',scan['paths']);pin=scan['digest']
  self.assertNotIn('Use careful notation.',self.do('preview',files=snap)['text'])
  result=self.do('preview',files=snap,webPin=pin,guidePin=self.state['guidePin'],question='@file:chapter.typ')
  self.assertIn('Use careful notation.',result['text']);self.assertIn('Exercise text',result['text'])
  snap.update(pack({'AGENTS.md':'Changed remotely.'}))
  with self.assertRaises(ValueError):self.do('preview',files=snap,webPin=pin)
 def test_brief_routing(self):
  row=self.do('brief',brief='Keep citations intact.',threadVersion=0);kw=dict(threadId=row['id'],threadVersion=row['version'])
  self.assertIn('Keep citations intact.',self.do('preview',**kw)['text'])
  self.assertNotIn('Keep citations intact.',self.do('preview',spanOnly=True,**kw)['text'])
  self.assertNotIn('Keep citations intact.',self.do('preview')['text'])
 def test_multifile_compile_and_duplicate_rejection(self):
  from host.batch import edits
  source={'main.typ':b'#include "chapter.typ"','chapter.typ':b'= Example'}
  entries=['main.typ','chapter.typ'];answer='[{"target":"main.typ","replacement":"= Heading"},{"target":"chapter.typ","replacement":"= Lesson"}]'
  changes=edits(answer,source,entries);self.assertEqual(len(changes),2);self.assertTrue(self.do('check',files=pack({k:v.decode() for k,v in source.items()}),entry='main.typ',changes=changes)['ok'])
  with self.assertRaises(ValueError):edits(answer,source,['main.typ'])
  with self.assertRaises(ValueError):edits(answer.replace('chapter.typ','main.typ'),source,entries)
