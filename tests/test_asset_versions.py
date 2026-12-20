import importlib.util
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/version-assets.py'
spec = importlib.util.spec_from_file_location('asset_versions', SCRIPT)
assets = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assets)


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ('src', 'href') and value:
                self.urls.append(value)


class AssetVersionTest(unittest.TestCase):
    def test_deployed_index_versions_match_real_asset_contents(self):
        public = SCRIPT.parent.parent / 'public'
        parser = References()
        parser.feed((public / 'index.html').read_text())
        local = [urlsplit(url) for url in parser.urls if not urlsplit(url).netloc and urlsplit(url).path.endswith(('.js', '.css'))]
        self.assertTrue(local)
        for url in local:
            expected = sha256((public / url.path).read_bytes()).hexdigest()[:12]
            self.assertEqual(parse_qs(url.query).get('v'), [expected], url.path)

    def test_content_change_gets_new_url_and_check_never_changes_files(self):
        with tempfile.TemporaryDirectory() as directory:
            public = Path(directory)
            index = public / 'index.html'
            index.write_text('<script src="app.js?mode=small&v=old"></script><link href="https://example.org/style.css">')
            (public / 'app.js').write_text('first')
            original, first = assets.versioned_index(public)
            self.assertIn('mode=small', first)
            self.assertIn('https://example.org/style.css', first)
            index.write_text(first)
            self.assertEqual(assets.versioned_index(public), (first, first))
            (public / 'app.js').write_text('second')
            self.assertNotEqual(assets.versioned_index(public)[1], first)
            check = subprocess.run([sys.executable, str(SCRIPT), '--public', str(public), '--check'], capture_output=True)
            self.assertEqual(check.returncode, 1)
            self.assertEqual(index.read_text(), first)
            refresh = subprocess.run([sys.executable, str(SCRIPT), '--public', str(public)], capture_output=True)
            self.assertEqual(refresh.returncode, 0)
            self.assertNotEqual(index.read_text(), first)
            self.assertEqual(subprocess.run([sys.executable, str(SCRIPT), '--public', str(public), '--check'], capture_output=True).returncode, 0)

    def test_asset_paths_cannot_escape_public_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            public = Path(directory)
            (public / 'index.html').write_text('<script src="../outside.js"></script>')
            with self.assertRaises(ValueError):
                assets.versioned_index(public)
