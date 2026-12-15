import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from typst_agent.workspace import Workspace
from host.native import dispatch


class Clarify(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        self.default, self.alt = 'openai-codex:one', 'openai-codex:two'
        self.models = {self.default:'One',self.alt:'Two'}
        self.w = Workspace(root/'home',root/'projects',self.models,{self.alt:{'efforts':['high'],'tiers':['priority']}})
        self.a = self.w.bind('A')
        self.w.bind('B')
        self.pick = dict(model=self.alt,effort='high',tier='priority')

    def call(self,op,**data):
        return dispatch(dict(op=op,url='https://typst.app/project/A',revision=self.a['revision'],grant=True,**data),lambda *_:None,self.w)

    def test_named_routes_are_atomic_and_project_private(self):
        rows=[dict(name='High',**self.pick)]
        self.call('shortcuts',items=rows,version=0)
        for bad in [rows+[dict(name='HIGH',**self.pick)], [dict(rows[0],model='local')], [dict(rows[0],tier='unverified')]]:
            with self.assertRaises(ValueError):self.call('shortcuts',items=bad,version=1)
        with self.assertRaises(ValueError):self.call('shortcuts',items=[],version=0)
        a=self.call('bind');self.assertEqual(a['shortcuts'],rows);self.assertEqual(a['revision'],self.a['revision'])
        b=dispatch(dict(op='bind',grant=True,url='https://typst.app/project/B'),lambda *_:None,self.w)
        self.assertEqual(b['shortcuts'],[])

    def test_per_turn_override_cannot_modify_edits_or_bypass_consent(self):
        data=dict(mode='explain',question='Why?',source='example',approved_model=self.alt,chat_pick=self.pick)
        with patch('host.native.infer',return_value='test only') as infer:
            for bad in [dict(mode='edit'),dict(approved_model=self.default),dict(chat_pick=dict(self.pick,model='mlx')),dict(chat_pick=dict(self.pick,effort='unknown'))]:
                with self.assertRaises(ValueError):self.call('ask',**{**data,**bad})
            infer.assert_not_called()
            self.call('ask',**data)
            self.assertEqual(infer.call_args.kwargs,self.pick)
        self.assertEqual(self.w.status('A')['model'],self.default)
        self.assertEqual(self.w.status('A')['revision'],self.a['revision'])
