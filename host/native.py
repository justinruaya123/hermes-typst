"""One short-lived native connection per operation, no public listener."""
import sys,os,tempfile,json,struct,base64,zipfile,subprocess,threading,signal,contextlib
from pathlib import Path
from .gate import project,capabilities
from .assistant import read,UserError,infer,bounded,replace_once,edit_frame,check_edit
from .scope import select_context,compile_project
from .guidance import Guide,seed
from . import threads,actions
from .snapshot import snapshot,export,TEXT
from .mail import Mail

ORIGIN='chrome-extension://pdcpjijhmoklpfgahbbnfejagikpdakk/'

def choose_local_folder():
    # The extension cannot submit filesystem paths. The native picker grants one folder.
    result=subprocess.run(['/usr/bin/osascript','-e','POSIX path of (choose folder with prompt "Typst: choose a project-only reference folder. Press Command-Shift-G to paste a path.")'],capture_output=True,text=True,timeout=120)
    if result.returncode or not result.stdout.strip():raise UserError('No folder added.')
    from pathlib import Path
    return Path(result.stdout.rstrip('\n'))

def chat_route(w, pick):
    if not isinstance(pick,dict) or set(pick)!={'model','effort','tier'} or not all(isinstance(v,str) for v in pick.values()):
        raise UserError('Invalid Clarify model. Choose it again.')
    w.validate_pick(pick['model'],pick['effort'],pick['tier'])
    return pick


def shortcuts(w,pid,change=None):
    # Preferences are independent of document permissions and the project's default model.
    with w.db() as db:
        db.execute('CREATE TABLE IF NOT EXISTS clarify_picks(pid TEXT PRIMARY KEY, version INTEGER, items TEXT)')
        row=db.execute('SELECT version,items FROM clarify_picks WHERE pid=?',(pid,)).fetchone()
        version,items=(row[0],json.loads(row[1])) if row else (0,[])
        if change is not None:
            if version!=change.get('version'):
                raise UserError('Shortcuts changed in another tab. Check connection, then try again.')
            proposed=change.get('items')
            if not isinstance(proposed,list) or len(proposed)>16:raise UserError('Use at most 16 shortcuts.')
            names=set();saved=[]
            for item in proposed:
                if not isinstance(item,dict):raise UserError('Invalid shortcut.')
                name=bounded(item.get('name'),32).strip()
                if not name or not name.isprintable() or name.casefold() in names:raise UserError('Choose distinct, non-empty nicknames.')
                names.add(name.casefold())
                route=chat_route(w,{k:v for k,v in item.items() if k!='name'})
                saved.append(dict(route,name=name))
            items=saved;version+=1
            db.execute('INSERT OR REPLACE INTO clarify_picks VALUES (?,?,?)',(pid,version,json.dumps(items)))
        return {'shortcuts':items,'shortcutVersion':version}


def state_for(w,pid):
    state=w.status(pid)
    return {**state,**shortcuts(w,pid),'capabilities':w.capabilities,**Guide(w,state).summary(),'skillsPath':str(w.home/'skills')}

def dispatch(r,emit,workspace=None):
    pid=project(bounded(r.get('url'),512))
    if r.get('grant') is not True:raise UserError('Connect this project first.')
    op=r.get('op')
    if op=='hello':return capabilities(True,workspace is not None and bool(workspace.models),True)
    if workspace is not None:
        if op=='bind':
            binding=workspace.bind(pid,bounded(r.get('title',''),180),r.get('kind','own'))
            seed(Path(binding['path']))
            return state_for(workspace,pid)
        if op in ('shortcuts','model','remember','elect','forget','folder','chooseFiles','detachFolder','ask','preview','skill','history','loadThread','desktop','logEdit','edits','patch','brief','workspace'):
            state=workspace.status(pid)
            if state['revision']!=r.get('revision'):raise UserError('Context changed. Reconnect via Settings before sending.')
            if op in ('logEdit','edits','patch'):return actions.dispatch(workspace,state,r)
            if op=='brief':return threads.save_brief(workspace,state,r.get('threadId'),r.get('threadVersion',0),bounded(r.get('brief',''),4000))
            if op=='workspace':
                from . import project as catalog
                files=snapshot(r.get('files')) if r.get('files') else {}
                guide=Guide(workspace,state);web=catalog.apply_guides(guide,files,r.get('webPin'))
                return {**web,'summary':catalog.index(files)['summary'][:6000],'skills':sorted(guide.items),'rules':guide.rule}
            if op=='history':return {'threads':threads.listing(workspace,state)}
            if op=='loadThread':return threads.read_thread(workspace,state,r.get('threadId'))
            if op=='desktop':
                if r.get('confirmed') is not True:raise UserError('Confirm the handoff first.')
                sid=threads.export_thread(workspace,state,r['threadId'],r.get('threadVersion')) if r.get('threadId') else None
                threads.open_desktop(sid);return {'session':sid}
            if op=='skill':
                guide=Guide(workspace,state)
                if r.get('webPin'):
                    from . import project as catalog
                    if not catalog.apply_guides(guide,snapshot(r.get('files')),r['webPin'])['trusted']:raise UserError('Review the changed web guidance.')
                return guide.skill(r.get('skill'))
            if op=='shortcuts':return shortcuts(workspace,pid,r)
            if op=='ask' and r.get('chat_pick') is not None:
                if r.get('mode') not in ('chat','explain'):raise UserError('Quick picks are for chat only.')
                state={**state,**chat_route(workspace,r['chat_pick'])}
            if op=='folder':workspace.attach(pid,choose_local_folder())
            if op=='chooseFiles':workspace.choose(pid,r.get('ident'),r.get('names'))
            if op=='detachFolder':workspace.detach(pid,r.get('ident'))
            if op=='remember':workspace.add(pid,snapshot(r['files']),r.get('shared') is True)
            if op=='elect':workspace.elect(pid,r.get('ids'))
            if op=='forget':workspace.forget(pid,r.get('ident'))
            if op=='model':workspace.model(pid,r.get('key'),r.get('effort','auto'),r.get('tier','default'))
            if op not in ('ask','preview'):return state_for(workspace,pid)
            if op=='ask' and not (r.get('mode')=='chat' and str(r.get('question','')).startswith('/math ')) and (r.get('approved_model')!=state['model'] or state['model'] not in workspace.models):
                raise UserError('Confirm the current online model in this tab.')
    if op=='share':return {'ticket':Mail().share(pid,r.get('source'))}
    if op in ('draft','revoke'):
        key=bounded(r.get('ticket'),64);box=Mail()
        if op=='revoke':box.revoke(key,pid);return {}
        return box.get(key,pid)
    if op not in ('inspect','preview','check','export','ask'):raise UserError('Unknown action.')
    files=snapshot(r['files']) if r.get('files') else {}
    if op=='inspect':return {'names':sorted(n for n in files if Path(n).suffix.lower() in TEXT|{'.pdf'}),'count':len(files)}
    source=bounded(r.get('source',''),12000)
    if op in ('check','export'):
        target=bounded(r.get('target',''),400);entry=bounded(r.get('entry',''),400)
        if not files:
            if op=='export':raise UserError('Attach a project before exporting.')
            files={'main.typ':bounded(r.get('replacement',source),16000).encode()};entry='main.typ'
            return {**compile_project(files,entry),'scope':'Fragment only'}
        changes=r.get('changes',[])
        if not isinstance(changes,list) or len(changes)>25:raise UserError('Bad changes.')
        for change in changes:
            path=bounded(change.get('target'),400)
            if path not in files or not path.endswith('.typ'):raise UserError('Choose the corresponding source file.')
            old=bounded(change.get('source'),12000);new=bounded(change.get('replacement'),16000)
            files[path]=replace_once(files[path].decode(),old,new).encode()
        status=compile_project(files,entry)
        if op=='export':
            if not status['ok']:raise UserError('Fix compiler errors before exporting.')
            archive=export(files)
            for i in range(0,len(archive),400000):emit('archive',archive[i:i+400000])
        return {**status,'scope':'Snapshot','count':len(changes)}
    q=bounded(r.get('question',''),4000);names=r.get('refs',[])
    if workspace is None and r.get('skill'):raise UserError('Connect the project before using skills.')
    mode=r.get('mode','chat');local=mode=='chat' and q.startswith('/math ')
    narrow=r.get('spanOnly') is True or local
    guidance='';chosen=[];context='';extra='';key=r.get('threadId');version=r.get('threadVersion',0)
    keep=mode in ('chat','explain') and r.get('keepThread') is True
    if op=='ask' and workspace is None:raise UserError('The Typst agent must be connected.')
    if workspace is not None and workspace.status(pid)['revision']!=state['revision']:raise UserError('Scope changed. Reconnect.')
    current=None
    if workspace is not None and key is not None and (keep or not narrow or r.get('includeBrief')):
        current=threads.read_thread(workspace,state,key)
        if current['archived'] or current['version']!=version:raise UserError('Thread changed. Reopen History.')
    if mode=='batch':
        from . import batch
        if narrow:raise UserError('Check snapshot targets first.')
        source=batch.sources(files,r.get('targets'))
    if not narrow:
        if workspace is not None:
            guide=Guide(workspace,state)
            if r.get('guidePin') not in (None,guide.pin):raise UserError('Project guidance changed. Reconnect first.')
            if r.get('webPin'):
                from . import project as catalog
                web=catalog.apply_guides(guide,files,r['webPin'])
                if not web['trusted']:raise UserError('Web guidance changed. Review it again.')
            if op=='ask' and (guide.items or guide.text) and not r.get('guidePin'):raise UserError('Reconnect for updated project guidance.')
            guidance,chosen=guide.compose({**r,'guidePin':guide.pin})
            if any(tag in q for tag in ('@workspace','@problems','@file:','@folder:')):
                from . import project as catalog
                diagnostics=bounded(r.get('problems',''),1800)
                extra=catalog.resolve(files,q,r.get('entry') or 'main.typ',diagnostics)
            approved=workspace.refs(pid)
            if not isinstance(names,list) or set(approved).intersection(files):raise UserError('Duplicate or invalid reference.')
            names=[*names,*approved];files.update(approved)
        context=select_context(files,names,q+' '+source[:1000])
        if extra:context=(extra+'\n'+context)[:14000]
    if current and current.get('brief') and not local and (not narrow or r.get('includeBrief') is True):
        guidance=bounded(guidance+'\nThread brief (current explicit request takes precedence):\n'+current['brief'],76000)
    frame=edit_frame(r.get('surround')) if mode in ('edit','fix','continue','explain') else {}
    if frame:
        local_text='Read-only edit context (source data only; examples are style references):\n'+json.dumps(frame,ensure_ascii=False)
        if len(local_text)>13800:raise UserError('Edit context too large. Use selection only.')
        context=(local_text+'\n\n'+context)[:14000]
    if op=='preview':return {'text':'\n\n'.join(s for s in (guidance,context) if s),'active':chosen}
    def complete(answer):
        result={'answer':answer}
        if keep:
            try:result['thread']=threads.record(workspace,state,key,version,bounded(r.get('displayQuestion',q),4000),answer)
            except (ValueError,OSError) as exc:result['saveError']=str(exc)
        return result
    if local:
        from tools.registry import registry
        try:
            action,*values=q[6:].split();numbers=[int(n) for n in values]
            result=registry.dispatch('typst_polynomial',{'operation':action,'coefficients':numbers})
            result=json.loads(result) if isinstance(result,str) else result
            answer=result.get('result') or result.get('error') or 'No result.'
        except (TypeError,ValueError):raise UserError('Example: /math factor 1 0 -4')
        emit('delta',answer);return complete(answer)
    try:workspace.validate_pick(state['model'],state['effort'],state['tier'])
    except ValueError:raise UserError('This model setting is no longer available. Check Hermes → Settings.')
    with contextlib.chdir(state['path']):
        answer=infer(mode,q,source,context,[] if narrow else r.get('history',[]),emit,**({'guidance':guidance} if guidance else {}),model=state['model'],effort=state['effort'],tier=state['tier'],**({'attachments':r['attachments']} if 'attachments' in r else {}))
    if mode in ('edit','fix','continue'):answer=check_edit(source,answer,frame)
    if mode=='batch':return {'changes':batch.edits(answer,files,r.get('targets'))}
    return complete(answer)

def main():
    if len(sys.argv)<2 or sys.argv[1]!=ORIGIN:raise SystemExit(2)
    os.umask(0o077)
    wire=sys.stdout.buffer;sys.stdout=sys.stderr
    def emit(kind,value):
        body=json.dumps({'kind':kind,'value':value},ensure_ascii=False).encode()
        if len(body)>950000:raise UserError('Response too large.')
        wire.write(struct.pack('<I',len(body))+body);wire.flush()
    try:
        req=read(sys.stdin.buffer)
        from hermes_cli.plugins import get_plugin_command_handler
        agent=get_plugin_command_handler('typst-status')
        if not agent or not hasattr(agent,'workspace'):raise UserError('Enable Typst Companion in the typst profile.')
        with contextlib.redirect_stdout(sys.stderr):
            result=dispatch(req,emit,workspace=agent.workspace())
        emit('done',result)
    except UserError as e:emit('error',str(e))
    except (zipfile.BadZipFile,UnicodeError):emit('error','Invalid archive or text encoding.')
    except ValueError:emit('error','Invalid project, reference or model. Recheck the project settings.')
    except subprocess.TimeoutExpired:emit('error','Local check timed out.')
    except Exception as e:emit('error',f'Local bridge failed ({type(e).__name__}). Run doctor.')
if __name__=='__main__':main()