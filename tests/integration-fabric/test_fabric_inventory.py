import hashlib
import importlib.util
import io
from pathlib import Path
import stat
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("fabric_inventory", Path(__file__).resolve().parents[2] / "scripts/fabric-inventory.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def archive(entries):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", compression=zipfile.ZIP_DEFLATED) as output:
        for name, content in entries:
            output.writestr(name, content)
    return data.getvalue()


class InventoryTests(unittest.TestCase):
    def test_hashes_exact_archive_and_files(self):
        data = archive([("src/", b""), ("src/a.ts", b"abc"), ("package.json", b"{}")])
        result = module.inspect_archive(data)
        self.assertEqual(result["archiveSha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(result["inventory"]["files"][1], {"path": "src/a.ts", "sha256": hashlib.sha256(b"abc").hexdigest()})
        self.assertFalse(result["activationAllowed"])

    def test_rejects_traversal_and_sensitive_names(self):
        for name in ("../a", "/a", "C:/a", "src\\a", "a//b", ".env", "private.key"):
            with self.subTest(name=name), self.assertRaises(module.InventoryError):
                module.inspect_archive(archive([(name, b"x")]))

    def test_rejects_case_and_file_directory_collisions(self):
        for entries in ([('a', b'x'), ('A', b'y')], [('a', b'x'), ('a/b', b'y')], [('a/b', b'x'), ('a', b'y')]):
            with self.subTest(entries=entries), self.assertRaises(module.InventoryError):
                module.inspect_archive(archive(entries))

    def test_rejects_symlink(self):
        link = zipfile.ZipInfo("link")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaises(module.InventoryError):
            module.inspect_archive(archive([(link, b"target")]))

    def test_rejects_oversized_expansion(self):
        with self.assertRaises(module.InventoryError):
            module.inspect_archive(archive([("big", b"x" * (module.MAX_FILE + 1))]))

    def test_rejects_empty_and_invalid(self):
        with self.assertRaises(module.InventoryError):
            module.inspect_archive(archive([("dir/", b"")]))
        with self.assertRaises(zipfile.BadZipFile):
            module.inspect_archive(b"not a zip")


if __name__ == "__main__":
    unittest.main()
