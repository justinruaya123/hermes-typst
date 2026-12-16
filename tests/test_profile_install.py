import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class ProfileInstall(unittest.TestCase):
    def test_installer_leaves_default_profile_material_out(self):
        installer = Path(__file__).resolve().parents[1] / 'packaging/install_profile.py'
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            default = home / '.hermes'
            profile = default / 'profiles/typst'
            profile.mkdir(parents=True)
            (profile / 'config.yaml').write_text('{}')
            private = default / 'skills/creative/humanizer/SKILL.md'
            private.parent.mkdir(parents=True)
            private.write_text('Not approved for another profile.')
            own = profile / 'skills/writing/local/SKILL.md'
            own.parent.mkdir(parents=True)
            own.write_text('Keep this file.')
            env = dict(os.environ, HOME=str(home), HERMES_HOME=str(profile))
            subprocess.run([sys.executable, installer], check=True, env=env, capture_output=True)
            self.assertEqual(list((profile / 'skills').rglob('SKILL.md')), [own])
            self.assertEqual(own.read_text(), 'Keep this file.')
            self.assertTrue((profile / 'plugins/typst-companion/mcp').is_file())
