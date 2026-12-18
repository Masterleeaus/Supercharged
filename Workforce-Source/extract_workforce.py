#!/usr/bin/env python3
"""Local-only, pinned donor unpacking. Never executes or activates archive content."""
import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import stat
import zipfile

PINS = {
    'Titan-Zero-Workforce-Source-Files.zip': 'a994cdd515fca342f8de43eb4cc077d2d0e32cea990538f4b1ab63e2a4cea68a',
    'Titan-Zero-AI-Assistant-and-Runtime.zip': 'd84214cffaee57fd49afacbb88b65dfca7dbc39a912dddf56ce15407a8f7e651',
    'Titan-Zero-AI-Team-and-Departmental-Donors.zip': 'eb0c27bb8f433d0b1a4f0808027bf35389b96c9c3e1a34ed442fbfe007256ce5',
}
SECRET = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{32,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{15,})\b')
SENSITIVE = re.compile(r'(^|/)(\.env(?!\.example|\.sample|\.dist|\.template)(?:\..*)?|id_rsa|id_ed25519|credentials\.json|[^/]+\.(?:pem|p12|pfx|key))$', re.I)
MAX_TOTAL = 512 * 1024 * 1024
MAX_FILE = 32 * 1024 * 1024
MAX_ENTRIES = 40000
MAX_DEPTH = 7

def digest(data):
    return hashlib.sha256(data).hexdigest()

def unpack(source, out):
    blobs = {}
    for name, expected in PINS.items():
        data = (source / name).read_bytes()
        if digest(data) != expected:
            raise ValueError(f'Archive digest mismatch: {name}')
        blobs[name] = data
    out.mkdir(parents=True, exist_ok=False)
    report = {'status': 'LOCAL_REVIEW_ONLY', 'archives': 0, 'entries': 0, 'declared_bytes': 0,
              'written_files': 0, 'written_bytes': 0, 'normalized_paths': 0, 'skipped': [], 'files': []}
    def skip(provenance, reason):
        report['skipped'].append({'member': provenance, 'reason': reason})
    def visit(data, dest, provenance, depth=0):
        if depth > MAX_DEPTH:
            raise ValueError('Archive recursion limit exceeded')
        report['archives'] += 1
        seen = set()
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for member in archive.infolist():
                if member.is_dir():
                    continue
                report['entries'] += 1
                report['declared_bytes'] += member.file_size
                if report['entries'] > MAX_ENTRIES or report['declared_bytes'] > MAX_TOTAL or member.file_size > MAX_FILE:
                    raise ValueError('Archive size/entry limit exceeded')
                name = member.filename.replace('\\', '/')
                location = provenance + '!' + member.filename
                if name != member.filename:
                    report['normalized_paths'] += 1
                path = PurePosixPath(name)
                kind = stat.S_IFMT(member.external_attr >> 16)
                if not name or path.is_absolute() or '..' in path.parts or any(':' in part or part in ('.git', '') for part in path.parts) or kind not in (0, stat.S_IFREG):
                    skip(location, 'unsafe_path_or_type'); continue
                if str(path).casefold() in seen:
                    skip(location, 'duplicate_or_case_collision'); continue
                seen.add(str(path).casefold())
                content = archive.read(member)  # CRC checked by zipfile
                if path.suffix.lower() == '.zip' and zipfile.is_zipfile(io.BytesIO(content)):
                    visit(content, dest / path.parent / (path.name + '.unpacked'), location, depth + 1)
                    continue
                if path.suffix.lower() == '.bin':
                    skip(location, 'opaque_lineage_blob_review_required'); continue
                if SENSITIVE.search(name) or SECRET.search(content):
                    skip(location, 'credential_or_sensitive_filename_review_required'); continue
                target = dest.joinpath(*path.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.resolve().is_relative_to(out.resolve()) or target.exists():
                    skip(location, 'output_collision_or_escape'); continue
                with target.open('xb') as handle:
                    handle.write(content)
                report['written_files'] += 1
                report['written_bytes'] += len(content)
                report['files'].append({'path': str(target.relative_to(out)), 'source': location, 'sha256': digest(content), 'bytes': len(content)})
    for name, data in blobs.items():
        visit(data, out / (name + '.unpacked'), name)
    (out / 'EXTRACTION-REPORT.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in report.items()}, indent=2))

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parent / 'extracted')
    args = parser.parse_args()
    unpack(args.source.resolve(), args.output.resolve())
