import hashlib
import importlib.util
import io
import json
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


    def test_reports_host_declarations_without_resolving_dependencies(self):
        manifest = {"schema": "titan-extension-v1", "slug": "ledger", "version": "1.20.0-rc.5",
                    "dependencies": [{"slug": "crm", "version": ">=1.3.0-alpha.24"}],
                    "requires": {"php": ">=8.2"}, "required_titan_engines": ["crm"],
                    "optional_titan_engines": ["titan-signal"]}
        encoded = json.dumps(manifest).encode()
        result = module.inspect_archive(archive([("extension.json", encoded), ("src/a.php", b"fixture")]))
        host = result["hostDeclarations"]
        self.assertEqual(host["status"], "declared-unverified")
        self.assertEqual(host["manifestSha256"], hashlib.sha256(encoded).hexdigest())
        self.assertEqual(host["dependencies"], manifest["dependencies"])
        self.assertEqual(host["requires"], manifest["requires"])
        self.assertEqual(host["requiredEngines"], ["crm"])
        self.assertEqual(host["optionalEngines"], ["titan-signal"])
        self.assertFalse(host["dependencyClosureVerified"])
        self.assertFalse(result["activationAllowed"])
        self.assertEqual(set(result["inventory"]), {"schemaVersion", "files"})

    def test_missing_declarations_remain_unknown(self):
        manifest = b'{"schema":"titan-extension-v1","slug":"financial","version":"0.4.0"}'
        host = module.inspect_archive(archive([("extension.json", manifest)]))["hostDeclarations"]
        self.assertEqual(host["status"], "declared-unverified")
        for field in ("dependencies", "requires", "requiredEngines", "optionalEngines"):
            self.assertIsNone(host[field])
        self.assertEqual(module.inspect_archive(archive([("src/a.ts", b"x")]))["hostDeclarations"]["status"], "not-observed")

    def test_invalid_or_unsupported_manifest_does_not_claim_closure(self):
        for manifest in (b'{"schema":"other"}', b'bad', b'{"schema":"titan-extension-v1","slug":"a","slug":"b","version":"1"}',
                         b'{"schema":"titan-extension-v1","slug":"a","version":"1","dependencies":[{"slug":"x","version":"secret/url"}]}',
                         b'{"schema":"titan-extension-v1","slug":"a","version":"1","required_titan_engines":["x"],"optional_titan_engines":["X"]}',
                         b' ' * (module.MANIFEST_LIMIT + 1)):
            with self.subTest(manifest=manifest[:80]):
                host = module.inspect_archive(archive([("extension.json", manifest)]))["hostDeclarations"]
                self.assertIn(host["status"], ("invalid", "unsupported-schema"))
                self.assertFalse(host["dependencyClosureVerified"])


if __name__ == "__main__":
    unittest.main()
