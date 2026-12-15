"""Real unpacked extension in a disposable Brave profile; isolated synthetic editor, real native host."""
import tempfile,sys,json,time,io,zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1];EXT=ROOT/'extension'
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
    c=pw.chromium.launch_persistent_context(tmp,executable_path='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',headless=True,device_scale_factor=2,ignore_default_args=['--disable-extensions'],args=['--disable-sync','--disable-extensions-except='+str(EXT),'--load-extension='+str(EXT)])
    page=c.pages[0];page.on('pageerror',lambda e:print('browser error',str(e)[:250]));page.set_viewport_size(dict(width=1100,height=790))
    original='#let bodySize = 10pt\n#let headingSize = 16pt\n#let accent = rgb("314860")\n#let gutter = 12pt\n#let lineGap = 4pt'
    before='// Chapter layout\n'+original+'\n#set text(size: bodySize)'
    fixture='<html><meta charset="utf-8"><style>body{margin:0;color:#23272f;font:14px system-ui;background:#f6f7f9}header{display:flex;padding:12px 18px;gap:6px;border-bottom:1px solid #d8dee6}header button{border:0;background:none}main{white-space:pre;font:14px/24px Menlo,monospace} .cm-editor{background:white;box-sizing:border-box;display:flex;flex-direction:column;width:680px;height:710px;padding:90px 26px 0 46px}</style><body><header><button>Help</button><button>Share</button><button aria-label="Download PDF" id="fixture-download">↓</button></header><div class="cm-editor"><main contenteditable="true">'+before+'</main></div></body></html>'
    fixture=fixture.replace('<main contenteditable=', '<main data-file-path="notes.typ" contenteditable=').replace('</body>', '<canvas data-page-number="3" width="420" height="550" style="position:absolute;left:688px;top:100px;width:380px;height:510px;background:white"></canvas><script>const ct=document.querySelector("canvas").getContext("2d");ct.fillStyle="white";ct.fillRect(0,0,420,550);ct.fillStyle="black";ct.font="24px serif";ct.fillText("Visual reviewer",50,90)</script></body>')
    page.route('**/*',lambda r:r.fulfill(content_type='text/html',body=fixture))
    page.goto('https://typst.app/project/FixtureOne');page.wait_for_timeout(1400)
    print('extensions',[w.url for w in c.service_workers])
    assert page.locator('main').inner_text()==before
    assert page.locator('hermes-typst').count()==1,'No Hermes button on a project'
    dialogs=[]
    def respond(d):
        dialogs.append(d.message)
        if d.message.startswith('Send this request'):d.dismiss()
        else:d.accept()
    page.on('dialog',respond);cd=c.new_cdp_session(page)
    def elem(id):
        tree=cd.send('DOM.getDocument',{'depth':-1,'pierce':True})['root']
        def traverse(n):
            a=n.get('attributes',[])
            if dict(zip(a[::2],a[1::2])).get('id')==id:return n['nodeId']
            for child in n.get('children',[])+n.get('shadowRoots',[]):
                v=traverse(child)
                if v:return v
        node=traverse(tree);assert node,id
        return cd.send('DOM.resolveNode',{'nodeId':node})['object']['objectId']
    def get(id,expr='this.innerText'):
        return cd.send('Runtime.callFunctionOn',{'objectId':elem(id),'functionDeclaration':'function(){return '+expr+'}','returnByValue':True})['result'].get('value')
    def click(id):
        x,y=get(id,'(()=>{this.scrollIntoView({block:"nearest"});let r=this.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()');assert x*y>0,id;page.mouse.click(x,y);page.wait_for_timeout(130)
    def wait(id,part,limit=65):
        for i in range(limit*4):
            if part in get(id):return
            if i>4 and 'changed' in get('status'):break
            page.wait_for_timeout(250)
        raise AssertionError((id,part,get('status'),get(id)[:250]))
    def select(a,b):
        page.locator("main").click(position={"x":2,"y":7})
        page.evaluate('([a,b])=>{let n=document.querySelector("main");n.focus();getSelection().setBaseAndExtent(n.firstChild,a,n.firstChild,b)}',[a,b])
        page.wait_for_timeout(360)
    main=page.locator('main');top=main.bounding_box()['y']
    assert page.locator('.cm-editor hermes-typst').count()==0,'Old dock still mounted inside source'
    assert page.locator('header button:first-child + hermes-launch').count()==1
    assert page.locator('#fixture-download + hermes-clarify').count()==1,'Missing Clarify beside Download'
    select(before.index(original),before.index(original)+len(original))
    assert not get('tools','this.hidden');assert get('tools','this.getBoundingClientRect().bottom')<=page.evaluate('getSelection().getRangeAt(0).getClientRects()[0].top')+2
    click('edit');assert 'New project' in get('intro'),'No workspace choice'
    click('projectTitle');page.keyboard.press('Meta+a');page.keyboard.insert_text('Companion test');click('connect');wait('status','Ready',25)
    assert get('source','this.value')==original,get('source','this.value')
    if '--ui' in sys.argv:
        click('cancel');before_box=page.evaluate('[document.body.clientWidth,document.querySelector("main").getBoundingClientRect().x,document.querySelector("canvas").getBoundingClientRect().x]')
        click('clarifyToggle');page.wait_for_timeout(250)
        after_box=page.evaluate('[document.body.clientWidth,document.querySelector("main").getBoundingClientRect().x,document.querySelector("canvas").getBoundingClientRect().x]');assert before_box==after_box,(before_box,after_box)
        assert get('compose',"!this.querySelector('#dockContext') && !this.querySelector('#drawPDF')"), 'remove sticky selection and toolbar duplicate'
        assert get('drawPDF',"this.nextElementSibling.id==='clarifyToggle'")
        assert get('composer',"getComputedStyle(this).borderTopWidth==='1px' && getComputedStyle(this).borderTopLeftRadius==='14px'"),'Composer missing top border'
        click('clarifyToggle');click('drawPDF');assert get('inkBar','!this.hidden') and get('compose','this.hidden')
        click('inkDone');page.wait_for_timeout(200)
        if get('compose','this.hidden'):click('clarifyToggle')
        assert get('guideStatus',"this.textContent.includes('AGENTS.md') && this.textContent.includes('typst')")
        click('prompt');page.keyboard.insert_text('/math factor 1 0 -4');click('send');wait('thread','(x - 2)*(x + 2)',25);page.wait_for_timeout(450)
        click('prompt');page.keyboard.insert_text('return here');click('reset');assert not get('thread','this.textContent') and not get('prompt','this.value')
        click('history');wait('threadList','/math',15);click('backChat');assert not get('thread','this.textContent');click('history');wait('threadList','/math',15)
        xy=get('threadList','(()=>{let r=this.querySelector("button[data-saved]").getBoundingClientRect();return [r.left+12,r.top+10]})()');page.mouse.click(*xy)
        wait('thread','(x - 2)*(x + 2)',18)
        assert get('prompt','this.value')=='return here';click('desktopLive');assert 'Hermes' in get('consentText');click('declineSend');assert get('prompt','this.value')=='return here';click('reset')
        select(0,9);click('drawPDF');page.wait_for_timeout(220);assert 'Suggest edit' in get('inkSend','this.textContent')
        page.mouse.move(741,145);page.mouse.down();page.mouse.move(925,237,steps=8);page.mouse.up();page.wait_for_timeout(320)
        click('inkNote');page.keyboard.insert_text('Quick edit');page.keyboard.press('Enter');wait('consentText','annotation only',6)
        assert get('compose',"this.dataset.view")=="edit" and get('source','this.value')==before[:9] and main.inner_text()==before
        click('declineSend');click('cancel');click('clarifyToggle');assert get('bank','this.children.length')==1
        click('reset');print('Quick edit targets selected source; decline kept annotation and original source')
        print('History, restore draft, new thread, native Live confirmation, independent annotate OK')
        assert not get('promptTools',"this.innerText.includes('Use selection')")
        click('prompt');page.keyboard.insert_text('Keep this draft')
        select(0,17);assert not get('tools','this.hidden') and 'Add to chat' in get('tools'), 'selection strip must stay live in the sidebar'
        page.screenshot(path=str(ROOT/'.superpowers/selection.png'))
        click('addChat');assert get('compose',"this.classList.contains('docked')") and get('prompt','this.value')=='Keep this draft'
        assert get('bank','this.children.length')==1 and get('consent','this.hidden') and not get('thread','this.textContent')
        select(before.index(original),before.index(original)+len(original));click('addChat');assert get('bank','this.children.length')==2
        assert get('bank','this.lastChild.firstChild.title.includes("notes.typ")')
        select(0,9);click('edit');assert get('source','this.value')==before[:9] and not get('compose',"this.classList.contains('docked')")
        click('cancel');click('clarifyToggle');assert get('prompt','this.value')=='Keep this draft';click('clarifyToggle')
        select(0,9);click('addChat');assert get('compose',"this.classList.contains('docked')") and get('bank','this.children.length')==3
        assert get('prompt','this.value')=='Keep this draft' and main.inner_text()==before
        print('Contextual Add to chat: both sidebar states, multi-select, no send, quick edit and draft preservation OK')
        assert get('title','this.offsetWidth')==0 and get('quickModel','this.offsetWidth')>0
        assert get('clarifyToggle','this.getAttribute("aria-expanded")')=='true'
        for key in ['reset','close','addChat','popOut','send','addItem','drawPDF','clarifyToggle','lineNote','other','previous','next','inkUndo']:
            assert get(key,'!!(this.getAttribute("aria-label") || this.innerText.trim())'),key
        for width in [1440,1024,768,375]:
            page.set_viewport_size(dict(width=width,height=785));page.wait_for_timeout(130)
            assert get('compose','this.scrollWidth<=this.clientWidth+1'),width
            for key in ['prompt','send','desktopLive','addItem','popOut','reset','close']:
                assert get(key,'this.offsetWidth>0 && this.getBoundingClientRect().right<=innerWidth+1 && this.getBoundingClientRect().bottom<=innerHeight+1'),(key,width)
        page.set_viewport_size(dict(width=1100,height=790));page.wait_for_timeout(200)
        page.screenshot(path=str(ROOT/'.superpowers/sidebar.png'))
        click('clarifyToggle');page.evaluate("document.querySelector('#fixture-download').outerHTML='<div class=split><button aria-label=Download>Run</button><button>v</button></div>'")
        page.wait_for_timeout(1200);assert not page.locator('.split hermes-clarify').count();assert page.locator('hermes-clarify').count()==1
        page.evaluate('''()=>{const bar=document.querySelector("header");bar.innerHTML='<button>Help</button><div style="margin-left:auto;display:flex;gap:6px"><div style="display:flex"><span><button aria-label="Download after run">Run</button></span><button>v</button></div><button>Share</button><button>↓</button></div>'}''');page.wait_for_timeout(1050)
        run=page.locator('[aria-label="Download after run"]').bounding_box();dock=page.locator('hermes-clarify').bounding_box()
        assert dock['x']+dock['width']<=run['x']-3,(dock,run)
        page.evaluate('document.body.style.backgroundColor="#1d2025";document.querySelector(".cm-editor").style.backgroundColor="#1d2025"')
        click('clarifyToggle');assert get('wrap',"this.classList.contains('dark')")
        page.screenshot(path=str(ROOT/'.superpowers/night.png'));click('clarifyToggle');click('launch');click('prefs');page.screenshot(path=str(ROOT/'.superpowers/prefs.png'))
        print('UI: stationary host, split buttons, responsive controls, dark mode and names OK');c.close();sys.exit(0)
    if '--gutter' in sys.argv:
        click('cancel');page.evaluate('document.querySelector("#fixture-download").remove()');page.wait_for_timeout(1100);assert page.locator('header button:nth-last-of-type(1) + hermes-clarify').count()==1, 'Chat must stay beside Share without a download label'
    if '--handoff' in sys.argv:
        click('cancel');select(before.index(original),before.index(original)+len(original));click('more');click('live');click('allowSend');wait('stream','shared selection',20);print('LIVE: awaiting proposal')
        wait('plus','Reviewed',150);assert main.inner_text()==before
        print('MCP proposal received, not applied');page.keyboard.press('Escape');assert main.inner_text()==before;print('rejected; source unchanged');c.close();sys.exit(0)
    if '--gutter' not in sys.argv:
        click('prompt');page.keyboard.insert_text('Edit this heading');page.keyboard.press('Enter');page.wait_for_timeout(450)
        assert 'Codex' in get('consentText');click('declineSend')
        assert main.inner_text()==before and get('review','this.hidden')
        print('online consent declined; no automatic edit')
        click('cancel');select(before.index(original),before.index(original)+len(original));click('more');click('live');click('allowSend');wait('stream','shared selection',20)
        import os,subprocess
        subprocess.run([os.environ['TEST_PYTHON'],'tests/propose.py'],env={**os.environ,'HOME':str(ROOT.parent)},check=True,timeout=25)
        wait('progress','1 / 2',15);assert main.inner_text()==before
        assert 'Edit' in get('actions') and 'Deny' in get('actions') and 'Accept all' in get('actions'),'No comment action in the active diff'
        assert '#let headingSize = 16pt' in get('minus') and '#let headingSize = 18pt' in get('plus')
        page.keyboard.press('Tab');assert '#let gutter = 20pt' in get('plus') and main.inner_text()==before
        page.keyboard.press('Shift+Tab');assert '#let headingSize = 18pt' in get('plus')
        click('comment');page.keyboard.insert_text('First draft');page.keyboard.press('Escape')
        assert '#let headingSize = 18pt' in get('plus') and get('progress')=='1 / 2' and get('feedback','this.hidden')
        click('comment');page.keyboard.insert_text('Make the heading 20pt');page.keyboard.press('Enter')
        click('allowSend');wait('reviewNote','Waiting',12)
        subprocess.run([os.environ['TEST_PYTHON'],'tests/propose.py','--revision'],env={**os.environ,'HOME':str(ROOT.parent)},check=True,timeout=25)
        wait('plus','headingSize = 20pt',15);assert get('progress')=='1 / 2'
        assert main.inner_text()==before
        def capture_box(ident,name):
            box=get(ident,'(()=>{let r=this.getBoundingClientRect();return {x:r.x-10,y:r.y-10,width:r.width+20,height:r.height+20}})()')
            page.screenshot(path=str(ROOT/'.superpowers'/name),clip=box,scale='device')
        click('comment');page.keyboard.insert_text('Condense this');page.keyboard.press('Shift+Enter');assert get('feedback','this.hidden') and '20pt' in get('plus')
        click('plus');page.keyboard.press('Meta+a');page.keyboard.insert_text('#let headingSize = 22pt');page.keyboard.press('Enter')
        assert '22pt' in get('plus') and main.inner_text()==before
        capture_box('review','revised.png');print('comment revised only the first suggestion; no changes written')
        page.keyboard.press('Enter');page.wait_for_timeout(300)
        print('after Enter:',main.inner_text(),get('progress'));assert main.inner_text()==before.replace('headingSize = 16pt','headingSize = 22pt')
        assert '#let gutter = 20pt' in get('plus');page.keyboard.press('Escape');assert main.inner_text()==before.replace('headingSize = 16pt','headingSize = 22pt');print('rejected second suggestion, unchanged suffix')
        main.focus();page.keyboard.press('Meta+z');page.wait_for_timeout(300);assert main.inner_text()==before
        select(before.index(original),before.index(original)+len(original));click('more');click('live');click('allowSend');wait('stream','shared selection',20)
        subprocess.run([os.environ['TEST_PYTHON'],'tests/propose.py'],env={**os.environ,'HOME':str(ROOT.parent)},check=True,timeout=25)
        wait('progress','1 / 2',15);page.keyboard.press('Shift+Enter');page.wait_for_timeout(320)
        assert main.inner_text()==before.replace('16pt','18pt').replace('12pt','20pt'),main.inner_text()
        main.focus();page.keyboard.press('Meta+z');page.wait_for_timeout(300);assert main.inner_text()==before;print('Accept all + undo OK')
        click('clarifyToggle');assert 'Condense' in get('bank','this.querySelector("button").title');click('clarifyToggle')
        page.evaluate("() => {document.querySelector('main').textContent='same same'}")
        select(0,4);click('edit');assert get('source','this.value')=='same'
        select(5,9);assert get('review','this.hidden') and get('compose','this.hidden');assert not get('source','this.value')
        page.evaluate('getSelection().removeAllRanges()');page.wait_for_timeout(250);assert get('tools','this.hidden')
        click('launch');click('chat')
        click('prompt');page.keyboard.insert_text('/math factor 1 0 -4');click('send');wait('thread','(x - 2)*(x + 2)',25);print('SymPy ok')
        click('clarifyToggle');assert get('compose',"this.classList.contains('docked')")
        assert '(x - 2)*(x + 2)' in get('thread') and 'visible L' not in get('thread');click('prompt');page.keyboard.insert_text('Unsent draft')
        click('clarifyToggle');assert get('compose','this.hidden');click('clarifyToggle')
        assert get('prompt','this.value')=='Unsent draft' and '(x - 2)*(x + 2)' in get('thread')
        click('popOut');assert not get('compose',"this.classList.contains('docked')")
        assert get('prompt','this.value')=='Unsent draft';print('Shared thread and draft verified')
        click('close');click('launch');click('prefs');assert 'Qwen' not in get('model') and 'Codex' in get('picks') and get('model',"Array.from(this.options).every(o=>o.value.startsWith('openai-codex:'))")
        assert get('effort','this.options.length')>1 and 'Standard' in get('tier')
        print('efforts:',get('effort','Array.from(this.options).map(o=>o.value)'),get('effort','this.disabled'));get('effort','this.focus()');page.keyboard.press('h');page.wait_for_timeout(250)
        assert get('effort','this.value')!='auto';selected=get('effort','this.value');click('savePick');wait('status','Saved for this project',20)
        click('close');click('launch');click('prefs');assert get('effort','this.value')==selected
        print('reasoning setting persisted:',selected)
        get('effort','this.focus()');page.keyboard.press('l');page.wait_for_timeout(200)
        click('nickname');page.keyboard.insert_text('Low');click('saveAlias');wait('status','Shortcut saved',25)
        get('effort','this.focus()');page.keyboard.press('h');page.wait_for_timeout(200)
        click('nickname');page.keyboard.insert_text('High');click('saveAlias');wait('status','Shortcut saved · High',25)
        click('close');select(0,4);click('clarify');assert not get('quickModel','this.hidden')
        get('quickModel','this.focus()');page.keyboard.press('h');page.wait_for_timeout(170)
        assert get('quickModel','this.selectedOptions[0].textContent')=='High',get('quickModel','Array.from(this.options).map(o=>[o.text,o.selected,o.disabled])')
        click('prompt');page.keyboard.press('Meta+a');page.keyboard.insert_text('Why here?');click('clarifyToggle')
        assert get('compose',"this.classList.contains('docked')") and get('source','this.value')=='same'
        assert get('prompt','this.value')=='Why here?';click('send');page.wait_for_timeout(220)
        assert 'High' in get('consentText') and 'Codex' in get('consentText');click('declineSend')
        assert get('prompt','this.value')=='Why here?';main.click();assert not get('compose','this.hidden')
        assert get('compose','this.getBoundingClientRect().right')==page.viewport_size['width']
        select(5,9);click('addChat');assert get('source','this.value')=='same' and get('bank','this.children.length')>=2
        assert not get('compose',"this.querySelector('#dockContext')");click('unlink');assert not get('source','this.value')
        assert get('prompt','this.value')=='Why here?';click('prompt');page.keyboard.press('Meta+a');page.keyboard.insert_text('/math factor 1 0 -4');click('send');wait('thread','(x - 2)*(x + 2)',25)
        page.screenshot(path=str(ROOT/'.superpowers/clarify.png'))
        with page.expect_file_chooser() as picker:click('addItem')
        file=Path(tmp)/'notes.txt';file.write_text('Testing the prompt');picker.value.set_files(str(file));wait('bank','notes.txt',5)
        click('drawPDF');page.wait_for_timeout(250);page.mouse.move(741,145);page.mouse.down();page.mouse.move(925,237,steps=8);page.mouse.up();page.wait_for_timeout(300)
        assert get('inkNote','!this.hidden && this.offsetWidth>0'),get('status');click('inkNote');page.keyboard.insert_text('This label');page.screenshot(path=str(ROOT/'.superpowers/ink.png'));page.keyboard.press('Shift+Enter');wait('bank','p. 3',5)
        assert get('bank','this.querySelectorAll("img").length')==1
        click('prompt');page.keyboard.insert_text('Check it');page.keyboard.press('Enter');wait('consentText','Codex',5);click('declineSend');assert 'p. 3' in get('bank')
        print('Real PDF canvas capture, file, shift+enter, consent declined and retained')
        click('clarifyToggle');click('launch');click('prefs');click('probe');wait('status','Ready',25)
        assert 'High' in get('aliasRows') and 'Low' in get('aliasRows');print('Nicknames, confirmation, editor focus and sidebar verified')
        click('workspacePath');click('skillSummary');assert 'Typst' in get('where');print('workspace',get('where'),'models',get('model','this.options.length'))
        assert 'sympy' in get('skillNames') and 'typst' in get('skillNames');assert get('addFolder','this.offsetWidth')>0
        click('close');click('launch');click('context');
        with page.expect_file_chooser() as picker:click('attach')
        sample=Path(tmp)/'main.typ';sample.write_text('= Example');picker.value.set_files(str(sample))
        wait('status','files in memory',10)
        x,y=get('check','(()=>{this.scrollIntoView();let r=this.getBoundingClientRect();return [r.x+10,r.y+10]})()');page.mouse.click(x,y)
        locked=get('unstage',"this.disabled && ['stage','unload','target','entry','export'].every(k=>this.getRootNode().getElementById(k).disabled)")
        wait('status','Compiles',10);print('snapshot controls locked during request:',locked)
        assert locked
    if '--gutter' not in sys.argv:click('close')
    page.evaluate("""()=>{
      const editor=document.querySelector('.cm-editor'), m=editor.querySelector('main');
      m.removeAttribute('data-file-path');m.className='cm-content';m.innerHTML=['= Density','The prior','and posterior','are distinct'].map(t=>`<div class="cm-line">${t}</div>`).join('');
      const g=document.createElement('div');g.className='cm-gutter cm-lineNumbers';g.style.cssText='position:absolute;left:2px;width:42px;line-height:24px';g.innerHTML=[88,89,90,91].map(n=>`<div class="cm-gutterElement">${n}</div>`).join('');editor.prepend(g);const handle=g.cloneNode(false);handle.className='cm-gutter cm-drag-gutter';handle.style.height='96px';handle.style.zIndex='2';g.after(handle);
      const name=document.createElement('h1');name.innerHTML='<a>Project</a> <span>chapter.typ</span>';name.style.fontSize='14px';document.querySelector('header').append(name);
    }""")
    g=page.locator('.cm-gutterElement').first.bounding_box();page.mouse.move(20,g['y']+59);page.mouse.down();page.mouse.move(20,g['y']+10,steps=8);page.mouse.up();page.wait_for_timeout(250)
    assert get('rangeName')=='L88–90',get('rangeName');assert get('lineMarks','this.children.length')>=1
    page.keyboard.insert_text('Explain these lines');page.keyboard.press('Shift+Enter');page.wait_for_timeout(400)
    assert 'L88–90' in get('bank') and 'chapter.typ' in get('bank','this.lastChild.firstChild.title'),get('bank','this.lastChild.firstChild.title')
    print('reverse gutter drag, exact filename, range, Shift+Enter OK');page.screenshot(path=str(ROOT/'.superpowers/queue.png'))
    assert not dialogs,dialogs
    page.goto('https://typst.app/project/FixtureTwo');page.wait_for_timeout(500);click('launch');assert get('thread')=='';assert 'Connect' in get('menu');print('isolation: ok');page.goto('https://typst.app/dashboard');page.wait_for_timeout(500);assert page.locator('hermes-typst').count()==0
    c.close()