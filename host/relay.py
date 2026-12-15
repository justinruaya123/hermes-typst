"""Loopback only. Verify extension origin and both peers before passing data."""
import sys,asyncio,secrets,hmac,signal,os,struct,json,contextlib,tempfile
from pathlib import Path
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed
from websockets.typing import Origin
from .native import ORIGIN
ROOT=Path(__file__).resolve().parents[1]

def signature(key,role,client,server):
    return hmac.digest(key.encode(),f'{role}:{client}:{server}'.encode(),'sha256').hex()
def valid(value,*args):
    return isinstance(value,str) and value.isascii() and hmac.compare_digest(signature(*args),value)
@contextlib.asynccontextmanager
async def request_worker(command, scratch):
    # The surviving parent, not the cancelled process, owns the files.
    scratch.mkdir(parents=True,exist_ok=True,mode=0o700)
    with tempfile.TemporaryDirectory(prefix='typst-turn-',dir=scratch) as folder:
        env={**os.environ,'TYPST_PYTHON':sys.executable,'TMPDIR':folder,'TYPST_TURN_DIR':folder}
        proc=await asyncio.create_subprocess_exec(*command,stdin=-1,stdout=-1,stderr=-3,start_new_session=True,cwd=ROOT,env=env)
        try:
            yield proc
        finally:
            # Closing the client immediately after a terminal frame isn't a crash.
            if proc.returncode is None:
                try:await asyncio.wait_for(proc.wait(),.45)
                except TimeoutError:
                    with contextlib.suppress(ProcessLookupError):os.killpg(proc.pid,signal.SIGTERM)
                    try:await asyncio.wait_for(proc.wait(),2)
                    except TimeoutError:
                        with contextlib.suppress(ProcessLookupError):os.killpg(proc.pid,signal.SIGKILL)
                        await proc.wait()

async def live_selection(ws,request):
    from .mail import Mail
    from .gate import project
    pid=project(request['url'])
    if request.get('grant') is not True or request.get('project','').strip('/')!='project/'+pid:return
    box=Mail();key=None
    try:
        key=box.share(pid,request.get('source'),live=True,revision=request.get('revisionRequest'))
        await ws.send(json.dumps({'kind':'shared','value':key}))
        for i in range(600):
            if i%3==0:box.beat(key)
            row=box.get(key,pid)
            if row['proposal'] is not None:
                await ws.send(json.dumps({'kind':'done','value':{'proposal':row['proposal']}}));return
            if i%15==0:await ws.send(json.dumps({'kind':'status','value':'Shared with local agents · waiting for an edit'}))
            try:
                await asyncio.wait_for(ws.wait_closed(),1);return
            except TimeoutError:pass
    except ValueError:
        await ws.send(json.dumps({'kind':'error','value':'Session expired. Select the passage again.'}))
    finally:
        if key:box.revoke(key,pid)
        box.db.close()

def turn_slots():
    return asyncio.BoundedSemaphore(2)

async def handle(ws):
    if ws.request.path!='/v1/typst' or ws.request.headers.get('Host')!='127.0.0.1:49733':return
    try:
        async with asyncio.timeout(6):
            c=await ws.recv()
            if not isinstance(c,str) or len(c)!=36:return
            s=secrets.token_hex(32)
            await ws.send(json.dumps({'challenge':s,'proof':signature(KEY,'server',c,s)}))
            if not valid(await ws.recv(),KEY,'client',c,s):return
            await ws.send('ready')
            request=await ws.recv()
        if not isinstance(request,str):return
        if len(request)<120000:
            message=json.loads(request)
            if isinstance(message,dict) and message.get('op')=='handoff':
                await live_selection(ws,message);return
        data=request.encode()
        if lock.locked():
            await ws.send(json.dumps({'kind':'error','value':'Two requests are active. Retry shortly.'}));return
        async with lock, request_worker([str(ROOT/'packaging/run'),ORIGIN],Path.home()/'.hermes/cache/scratch') as proc:
            async def pipe():
                if proc.stdin is None or proc.stdout is None:raise RuntimeError("Missing host streams")
                proc.stdin.write(struct.pack('<I',len(data))+data);await proc.stdin.drain();proc.stdin.close()
                while True:
                    n=struct.unpack('<I',await proc.stdout.readexactly(4))[0]
                    if n>950000:return
                    frame=await proc.stdout.readexactly(n)
                    if json.loads(frame)['kind'] in ('done','error'):
                        await proc.wait()
                        await ws.send(frame.decode());return
                    await ws.send(frame.decode())
            read=asyncio.create_task(pipe());closed=asyncio.create_task(ws.wait_closed())
            try:
                done,_=await asyncio.wait((read,closed),timeout=165,return_when=asyncio.FIRST_COMPLETED)
                for task in done:task.result()
            finally:
                read.cancel();closed.cancel()
                await asyncio.gather(read,closed,return_exceptions=True)

    except (TimeoutError,ConnectionClosed,asyncio.IncompleteReadError,ConnectionError):return
async def main():
    global KEY,lock
    KEY=json.loads((ROOT/'extension/local.js').read_text().split('=',1)[1].strip().rstrip(';'))
    lock=turn_slots()
    async with serve(handle,'127.0.0.1',49733,origins=[Origin(ORIGIN.rstrip('/'))],compression=None,max_size=32000000,open_timeout=6,max_queue=2):
        await asyncio.Future()
if __name__=='__main__':asyncio.run(main())