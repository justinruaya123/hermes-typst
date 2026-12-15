import asyncio, sys, unittest, tempfile
from pathlib import Path
from host import relay

class Cleanup(unittest.IsolatedAsyncioTestCase):
    async def test_disconnected(self):
        with tempfile.TemporaryDirectory() as tmp:
            code = 'import tempfile,time,pathlib;d=pathlib.Path(tempfile.mkdtemp());(d/"main.typ").write_bytes(b"sensitive");print(d,flush=True);time.sleep(30)'
            async with relay.request_worker([sys.executable, '-c', code],Path(tmp)) as proc:
                path=Path((await asyncio.wait_for(proc.stdout.readline(),4)).decode().strip())
                self.assertTrue(path.is_relative_to(Path(tmp)))
                self.assertTrue((path/'main.typ').exists())
            self.assertFalse(path.exists())
            self.assertIsNotNone(proc.returncode)

    async def test_final_frame_grace(self):
        with tempfile.TemporaryDirectory() as tmp:
            code = 'import time;print("done",flush=True);time.sleep(.05)'
            async with relay.request_worker([sys.executable,'-c',code],Path(tmp)) as proc:
                self.assertEqual(await proc.stdout.readline(),b'done\n')
            self.assertEqual(proc.returncode,0)