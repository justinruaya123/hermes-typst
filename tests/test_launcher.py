import os,subprocess,tempfile,unittest
from pathlib import Path
class Launcher(unittest.TestCase):
 def test_explicit_python_works_from_other_directory(self):
  launcher=Path(__file__).resolve().parents[1]/'packaging/run'
  with tempfile.TemporaryDirectory() as tmp:
   result=subprocess.run([launcher,'invalid'],env=dict(os.environ,HOME=tmp,TYPST_PYTHON='/usr/bin/true'),cwd=tmp)
   self.assertEqual(result.returncode,0)
