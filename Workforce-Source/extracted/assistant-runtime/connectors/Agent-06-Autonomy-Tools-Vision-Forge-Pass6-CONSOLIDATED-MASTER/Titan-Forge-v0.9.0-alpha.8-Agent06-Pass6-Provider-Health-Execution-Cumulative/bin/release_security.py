#!/usr/bin/env python3
from __future__ import annotations

import re
import stat
import zipfile
from pathlib import Path, PurePosixPath

FORBIDDEN_PARTS = {'__MACOSX', '.git', 'node_modules', 'vendor'}
FORBIDDEN_NAMES = {'.DS_Store', '.env'}
TEXT_SUFFIXES = ('.php','.json','.md','.txt','.xml','.yml','.yaml','.js','.ts','.css','.html','.blade.php','.py','.stub')
SECRET_PATTERNS = [
    re.compile(rb'(?i)(?:OPENAI_API_KEY\s*[=:]\s*)["\']?sk-(?:proj-)?[A-Za-z0-9_-]{20,}'),
    re.compile(rb'(?<![A-Za-z0-9])sk-(?:proj-)?[A-Za-z0-9_-]{32,}'),
    re.compile(rb'(?<![A-Za-z0-9])sk_live_[A-Za-z0-9]{20,}'),
    re.compile(rb'AKIA[0-9A-Z]{16}'),
    re.compile(rb'gh[pousr]_[A-Za-z0-9]{30,}'),
    re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
]


def _unsafe_path(name: str) -> bool:
    if '\\' in name or '\x00' in name:
        return True
    path = PurePosixPath(name)
    return path.is_absolute() or '..' in path.parts or bool(re.match(r'^[A-Za-z]:', name))


def _looks_textual(name: str) -> bool:
    return name.lower().endswith(TEXT_SUFFIXES)


def inspect_archive(path: str | Path, max_scanned_file_bytes: int = 2_000_000) -> list[str]:
    errors: list[str] = []
    lowered: dict[str, str] = {}
    with zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            name = info.filename
            if _unsafe_path(name): errors.append(f'unsafe path: {name}')
            p = PurePosixPath(name)
            if any(part in FORBIDDEN_PARTS for part in p.parts) or p.name in FORBIDDEN_NAMES:
                errors.append(f'forbidden path: {name}')
            mode = (info.external_attr >> 16) & 0xFFFF
            if stat.S_ISLNK(mode): errors.append(f'symlink: {name}')
            key = name.casefold()
            if key in lowered and lowered[key] != name: errors.append(f'case collision: {lowered[key]} <> {name}')
            lowered[key] = name
            if info.is_dir() or info.file_size > max_scanned_file_bytes or not _looks_textual(name):
                continue
            data = archive.read(info)
            if any(pattern.search(data) for pattern in SECRET_PATTERNS):
                errors.append(f'secret pattern: {name}')
    return errors
