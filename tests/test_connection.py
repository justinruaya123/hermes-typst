import tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from typst_agent.workspace import Workspace
from host.native import dispatch

class Connection(unittest.TestCase):
 def setUp(self):
  temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
  self.root=Path(temp.name).resolve();self.w=Workspace(self.root/'profile',self.root/'docs',{'openai-codex:f':'Provider'})
  self.path=Path(self.w.bind('a')['path']);self.w.bind('b');self.root.joinpath('docs/AGENTS.md').write_text('NEVER_PARENT')
 def call(self,op,pid='a',**kw):
  return dispatch(dict(op=op,grant=True,url='https://typst.app/project/'+pid,revision=1,**kw),lambda *_:None,self.w)
 def skill(self,root,name,body):
  f=root/name/'SKILL.md';f.parent.mkdir(parents=True,exist_ok=True);f.write_text('---\nname: '+name+'\ndescription: Use for sample notation.\n---\n'+body);return f
 @patch('host.guidance.is_project_root_trusted',return_value=True)
 def test_scoped(self,_trust):
  (self.path/'AGENTS.md').write_text('ONLY_A')
  self.skill(self.w.home/'skills/writing','typst','PROFILE_BODY')
  self.skill(self.path/'.agents/skills','proofs','LOCAL_BODY')
  self.skill(self.path/'.hermes/skills','other','UNRELATED_BODY')
  a=self.call('bind');self.assertEqual(a['skills'],['other','proofs','typst']);self.assertNotIn('proofs',self.call('bind','b')['skills'])
  req=dict(question='/proofs verify',mode='edit',source='= Title',guidePin=a['guidePin'])
  txt=self.call('preview',**req)['text']
  for s in ['ONLY_A','PROFILE_BODY','LOCAL_BODY']:self.assertIn(s,txt)
  for s in ['NEVER_PARENT','UNRELATED_BODY']:self.assertNotIn(s,txt)
  with patch('host.native.infer',side_effect=RuntimeError('provider boundary')) as boundary:
   with self.assertRaises(RuntimeError):self.call('ask',approved_model='openai-codex:f',**req)
   self.assertIn('LOCAL_BODY',boundary.call_args.kwargs['guidance'])
   (self.path/'AGENTS.override.md').write_text('REPLACED')
   with self.assertRaisesRegex(ValueError,'changed'):self.call('ask',approved_model='openai-codex:f',**req)
   self.assertEqual(boundary.call_count,1)
  t=self.call('preview')['text'];self.assertIn('REPLACED',t);self.assertNotIn('ONLY_A',t)
  self.assertNotIn('REPLACED',self.call('preview',spanOnly=True)['text'])
 def test_safe(self):
  (self.path/'AGENTS.md').symlink_to(self.root/'docs/AGENTS.md')
  (self.path/'.agents').symlink_to(self.root/'docs');s=self.call('bind');self.assertTrue(s['guideWarnings']);self.assertNotIn('NEVER_PARENT',self.call('preview')['text'])
 def test_fresh_project(self):
  a=self.call('bind');self.assertTrue((self.path/'AGENTS.md').is_file());self.assertTrue((self.path/'.agents/skills').is_dir());self.assertEqual(a['guidePin'],self.call('bind')['guidePin'])
 def test_threads(self):
  from host.threads import record,read_thread,export_thread
  s=self.w.status('a');ref=record(self.w,s,None,0,'Question','Answer');sid=ref['id']
  self.assertEqual(read_thread(self.w,s,sid)['messages'][1]['content'],'Answer')
  with self.assertRaises(ValueError):read_thread(self.w,self.w.status('b'),sid)
  with self.assertRaises(ValueError):record(self.w,s,sid,0,'stale','no')
  dest=export_thread(self.w,s,sid,1);self.assertEqual(dest,export_thread(self.w,s,sid,1))
  from persistence_assembly import open_persistence,profile_scope
  db=open_persistence(profile_scope(home=self.w.home))
  try:
   self.assertEqual([m.content for m in db.messages.read_conversation(dest)],['Question','Answer']);self.assertEqual(db.sessions.get(dest).cwd,str(self.path))
  finally:db.close()
 def test_untrusted_and_quarantined(self):
  self.skill(self.path/'.hermes/skills','sample','PROJECT_BODY')
  self.skill(self.w.home/'skills','sample','PROFILE_BODY')
  from host.guidance import Guide
  with patch('host.guidance.is_project_root_trusted',return_value=False):
   a=self.call('bind');self.assertEqual(a['skillScopes']['sample'],'profile');self.assertTrue(a['guideWarnings'])
  with patch('host.guidance.is_project_root_trusted',return_value=True),patch('host.guidance.is_quarantined_project_skill',return_value=True):
   a=self.call('bind');self.assertEqual(a['skillScopes']['sample'],'profile');self.assertTrue(a['guideWarnings'])
  with patch('host.guidance.is_project_root_trusted',return_value=True):
   a=self.call('bind');self.assertEqual(a['skillScopes']['sample'],'project')
 def test_turn_and_handoff(self):
  self.call('bind');result=self.call('ask',question='/math factor 1 0 -4',mode='chat',keepThread=True)
  ref=result['thread'];params={'threadId':ref['id'],'threadVersion':ref['version']}
  self.assertEqual(self.call('history')['threads'][0]['id'],ref['id']);self.assertEqual(self.call('history','b')['threads'],[])
  with patch('host.threads.open_desktop') as launch:
   with self.assertRaises(ValueError):self.call('desktop',**params)
   launch.assert_not_called()
   out=self.call('desktop',**params,confirmed=True);launch.assert_called_once_with(out['session']);self.assertTrue(out['session'].startswith('typst-'))
 def test_full_payload(self):
  self.skill(self.w.home/'skills','typst','PROFILE_TEST')
  a=self.call('bind');data=self.call('preview',mode='edit',source='= Example',guidePin=a['guidePin'])
  from host.assistant import guided_prompt,messages,multimodal
  from agent.codex_responses_adapter import _chat_messages_to_responses_input
  prompt,h=messages('edit','Make concise','= Example','',[])
  wire=_chat_messages_to_responses_input([{'role':'user','content':multimodal(guided_prompt(prompt,data['text']),[])}])
  for token in ['PROFILE_TEST','AGENTS.md','Make concise','= Example']:self.assertIn(token,str(wire))
