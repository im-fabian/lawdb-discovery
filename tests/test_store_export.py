import gzip
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from discovery.store_export import store_export


class StoreExportTest(unittest.TestCase):
    def test_compresses_and_updates_manifest(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            src_corpus = root / "corpus.parquet"
            src_full = root / "raw.parquet"
            exports = root / "exports"
            src_corpus.write_bytes(b"corpus-data" * 50)
            src_full.write_bytes(b"full-data" * 50)

            meta_corpus = store_export(src_corpus, exports, "corpus", "2026-12-21")
            meta_full = store_export(src_full, exports, "full", "2026-12-21")

            corpus_gz = exports / "corpus.parquet.gz"
            full_gz = exports / "full.parquet.gz"
            self.assertTrue(corpus_gz.is_file())
            self.assertTrue(full_gz.is_file())
            self.assertEqual(gzip.decompress(corpus_gz.read_bytes()), src_corpus.read_bytes())
            self.assertEqual(gzip.decompress(full_gz.read_bytes()), src_full.read_bytes())
            self.assertEqual(meta_corpus["sha256"], sha256(corpus_gz.read_bytes()).hexdigest())
            self.assertEqual(meta_full["sha256"], sha256(full_gz.read_bytes()).hexdigest())

            manifest = json.loads((exports / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["files"]["corpus"]["through"], "2026-12-21")
            self.assertEqual(manifest["files"]["full"]["through"], "2026-12-21")
            self.assertEqual(manifest["files"]["corpus"]["size"], corpus_gz.stat().st_size)

    def test_rejects_unknown_key(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "x.parquet"
            src.write_bytes(b"x")
            with self.assertRaises(ValueError):
                store_export(src, root / "exports", "other", "2026-12-21")


if __name__ == "__main__":
    unittest.main()
