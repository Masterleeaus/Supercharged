"""Local #857 preflight: hash a ZIP without extracting or running donor code."""
import argparse
import hashlib
import io
import json
import os
import re
import stat
import sys
import zipfile

MAX_ARCHIVE = 32 * 1024 * 1024
MAX_FILE = 8 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
MAX_ENTRIES = 5000
PATH = re.compile(r"[A-Za-z0-9_./@+ -]+", re.ASCII)


class InventoryError(Exception):
    pass


def safe_path(info):
    name = info.orig_filename
    path = name[:-1] if info.is_dir() else name
    if (not path or len(path) > 512 or not PATH.fullmatch(path)
            or any(not part or part in (".", "..") or part.strip() != part
                   or part.endswith(".") for part in path.split("/"))):
        raise InventoryError("archive.path")
    mode = stat.S_IFMT(info.external_attr >> 16)
    if mode not in (0, stat.S_IFDIR if info.is_dir() else stat.S_IFREG):
        raise InventoryError("archive.entry-type")
    if info.flag_bits & 1:
        raise InventoryError("archive.encrypted")
    if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
        raise InventoryError("archive.compression")
    return path


# Declarations only: never resolve versions, grant permissions or infer absent dependencies.
MANIFEST_LIMIT = 256 * 1024
HOST_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", re.ASCII)
HOST_VERSION = re.compile(r"[A-Za-z0-9.*+<>=~^|,! -]{1,128}", re.ASCII)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def reject_constant(_value):
    raise ValueError("nonfinite constant")


def host_name(value):
    if not isinstance(value, str) or not HOST_NAME.fullmatch(value):
        raise ValueError("host name")
    return value


def host_version(value):
    if not isinstance(value, str) or not HOST_VERSION.fullmatch(value) or not value.strip():
        raise ValueError("host version")
    return value


def host_declarations(content):
    base = {"status": "not-observed", "dependencyClosureVerified": False}
    if content is None:
        return base
    base["manifestSha256"] = hashlib.sha256(content).hexdigest()
    try:
        if len(content) > MANIFEST_LIMIT:
            raise ValueError("manifest bounds")
        manifest = json.loads(content.decode("utf-8"), object_pairs_hook=unique_object,
                              parse_constant=reject_constant)
        if not isinstance(manifest, dict):
            raise ValueError("manifest shape")
        if manifest.get("schema") != "titan-extension-v1":
            return {**base, "status": "unsupported-schema"}
        dependencies = None
        if "dependencies" in manifest:
            rows = manifest["dependencies"]
            if not isinstance(rows, list) or len(rows) > 256:
                raise ValueError("dependency shape")
            dependencies = []
            seen = set()
            for row in rows:
                if not isinstance(row, dict) or set(row) != {"slug", "version"}:
                    raise ValueError("dependency shape")
                slug = host_name(row["slug"])
                if slug.lower() in seen:
                    raise ValueError("dependency duplicate")
                seen.add(slug.lower())
                dependencies.append({"slug": slug, "version": host_version(row["version"])})
        requires = None
        if "requires" in manifest:
            raw = manifest["requires"]
            if not isinstance(raw, dict) or len(raw) > 256:
                raise ValueError("requirements shape")
            requires = {host_name(k): host_version(v) for k, v in raw.items()}
            if len({k.lower() for k in requires}) != len(requires):
                raise ValueError("requirements duplicate")
        def engines(key):
            if key not in manifest:
                return None
            raw = manifest[key]
            if not isinstance(raw, list) or len(raw) > 256:
                raise ValueError("engines shape")
            values = [host_name(v) for v in raw]
            if len({v.lower() for v in values}) != len(values):
                raise ValueError("engines duplicate")
            return values
        required = engines("required_titan_engines")
        optional = engines("optional_titan_engines")
        if required is not None and optional is not None and {v.lower() for v in required} & {v.lower() for v in optional}:
            raise ValueError("engines overlap")
        return {**base, "status": "declared-unverified", "slug": host_name(manifest["slug"]),
                "version": host_version(manifest["version"]), "dependencies": dependencies,
                "requires": requires, "requiredEngines": required, "optionalEngines": optional}
    except (ValueError, UnicodeError, KeyError, RecursionError):
        return {**base, "status": "invalid"}


def inspect_archive(data):
    if not isinstance(data, bytes) or len(data) > MAX_ARCHIVE:
        raise InventoryError("archive.size")
    files = []
    seen = {}
    prefixes = set()
    total = 0
    extension_manifest = None
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if not entries or len(entries) > MAX_ENTRIES:
            raise InventoryError("archive.entries")
        for entry in entries:
            path = safe_path(entry)
            key = path.lower()
            parents = ["/".join(key.split("/")[:i]) for i in range(1, len(key.split("/")))]
            if key in seen or any(seen.get(parent) == "file" for parent in parents):
                raise InventoryError("archive.collision")
            if not entry.is_dir() and key in prefixes:
                raise InventoryError("archive.collision")
            seen[key] = "dir" if entry.is_dir() else "file"
            prefixes.update(parents)
            if entry.file_size < 0 or entry.file_size > MAX_FILE:
                raise InventoryError("archive.size")
            total += entry.file_size
            if total > MAX_TOTAL:
                raise InventoryError("archive.size")
            if entry.is_dir():
                if entry.file_size != 0:
                    raise InventoryError("archive.entry-type")
                continue
            if path.rsplit("/", 1)[-1].lower() in {".env", "id_rsa", "id_ed25519", "credentials.json"} or path.lower().endswith((".pem", ".p12", ".pfx", ".key")):
                raise InventoryError("archive.sensitive-name")
            with archive.open(entry) as stream:
                content = stream.read(entry.file_size + 1)
                if len(content) != entry.file_size or stream.read(1):
                    raise InventoryError("archive.size")
            if path == "extension.json":
                extension_manifest = content
            files.append({"path": path, "sha256": hashlib.sha256(content).hexdigest()})
    if not files:
        raise InventoryError("archive.empty")
    return {"archiveSha256": hashlib.sha256(data).hexdigest(),
            "inventory": {"schemaVersion": 1, "files": sorted(files, key=lambda item: item["path"])},
            "hostDeclarations": host_declarations(extension_manifest),
            "pendingEvidence": ["license-review", "dependency-review", "secret-content-review", "owner-review"],
            "activationAllowed": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive")
    parser.add_argument("--inventory-only", action="store_true")
    args = parser.parse_args()
    try:
        fd = os.open(args.archive, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0))
        with os.fdopen(fd, "rb") as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                raise InventoryError("archive.file-type")
            result = inspect_archive(source.read(MAX_ARCHIVE + 1))
        print(json.dumps(result["inventory"] if args.inventory_only else result, sort_keys=True))
        return 0
    except InventoryError as error:
        print(json.dumps({"status": "blocked", "error": str(error), "activationAllowed": False}), file=sys.stderr)
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, NotImplementedError):
        print(json.dumps({"status": "blocked", "error": "archive.invalid", "activationAllowed": False}), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
