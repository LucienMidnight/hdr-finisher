import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from lab_core import verified_file, write_receipt


class LabCoreTests(unittest.TestCase):
    def test_model_fingerprint_requires_both_bytes_and_hash(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'model'
            path.write_bytes(b'abc')
            pin = hashlib.sha256(b'abc').hexdigest()
            self.assertEqual(verified_file(path, pin, 3), path)
            with self.assertRaises(ValueError):
                verified_file(path, pin, 4)
            path.write_bytes(b'xyz')
            with self.assertRaises(ValueError):
                verified_file(path, pin, 3)

    def test_invalid_replacement_preserves_previous_receipt(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'run'/'result.json'
            write_receipt(path, {'original': True})
            with self.assertRaises(ValueError):
                write_receipt(path, {'score': float('nan')})
            self.assertEqual(json.loads(path.read_text()), {'original': True})
            write_receipt(path, {'original': False})
            self.assertEqual(json.loads(path.read_text()), {'original': False})
