import base64,io,unittest
from PIL import Image
from host import assistant
from agent.codex_responses_adapter import _chat_messages_to_responses_input

class Media(unittest.TestCase):
    def test_inline_image_and_anchor_reach_provider_format(self):
        buf=io.BytesIO();Image.new('RGB',(24,30),'red').save(buf,'PNG')
        img={'kind':'ink','name':'p. 3','data':base64.b64encode(buf.getvalue()).decode(),'note':'fix label', 'box':[.1,.2,.4,.6],'source':{'file':'chapter.typ','lines':'42–45','text':'#let size = 10pt'}}
        payload=assistant.multimodal('check',[img,{'kind':'file','name':'ref.txt','data':'aGVsbG8='}])
        items=_chat_messages_to_responses_input([{'role':'user','content':payload}]);raw=str(items)
        for token in ['input_image','data:image/','chapter.typ','42–45','fix label','hello','10pt','p. 3']:
            self.assertIn(token,raw)
        self.assertEqual(raw.count('input_image'),1)
    def test_bounds_and_bad_images(self):
        for bad in [[{'kind':'image','data':'http://invalid','name':'a'}],[{'kind':'file','name':'x.exe','data':'aGVsbG8='}],[{'kind':'line','name':'ref','source':{'text':'a'*12001}}], ['a']*14]:
            with self.assertRaises(ValueError):assistant.multimodal('test',bad)
