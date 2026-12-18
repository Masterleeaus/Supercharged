#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import importlib.util
import json
import pathlib
import sys
import zipfile
from jsonschema import Draft7Validator

# Human-readable markers also act as release-policy documentation.
HIGH_RISK_SECRET_MARKERS = ('PRIVATE KEY', 'sk_live_', 'case collision')
ROLE_SCHEMA_PATH = 'schemas/role-v1.schema.json'


def _load_security_module():
    security_path = pathlib.Path(__file__).with_name('release_security.py')
    spec = importlib.util.spec_from_file_location('titan_forge_release_security', security_path)
    if spec is None or spec.loader is None:
        raise RuntimeError('unable to load release_security.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def inspect_archive_security(path: str | pathlib.Path) -> list[str]:
    return _load_security_module().inspect_archive(path)


def _validate_workforce_assets(archive: zipfile.ZipFile) -> list[str]:
    errors: list[str] = []
    names = set(archive.namelist())
    required = {'resources/workforce/roles-bootstrap.json', 'resources/workforce/team-compositions.json', 'resources/workforce/capability-bindings.json'}
    missing = sorted(required - names)
    if missing:
        return [f'missing workforce validation asset: {name}' for name in missing]
    try:
        role_doc = json.loads(archive.read('resources/workforce/roles-bootstrap.json'))
        team_doc = json.loads(archive.read('resources/workforce/team-compositions.json'))
        bindings_doc = json.loads(archive.read('resources/workforce/capability-bindings.json'))
    except Exception as exc:
        return [f'workforce validation setup failed: {exc}']
    if role_doc.get('authority') != 'titan-ai-workforce': errors.append('workforce role authority mismatch')
    if role_doc.get('expected_canonical_role_count') != 111: errors.append('canonical workforce role count declaration mismatch')
    if 'roles' in role_doc: errors.append('Forge must not define Workforce employees')
    bindings = role_doc.get('bindings')
    if not isinstance(bindings, list) or not bindings: return errors + ['workforce role bindings missing']
    by_id: dict[str, dict] = {}
    forbidden={'title','division','human_resemblance','purpose','parent_manager','role_type'}
    for index, binding in enumerate(bindings):
        if not isinstance(binding, dict): errors.append(f'role binding [{index}] is not an object'); continue
        rid=binding.get('role_definition_id')
        if not isinstance(rid,str) or not rid.startswith('titan.'): errors.append(f'role binding [{index}] missing canonical role_definition_id'); continue
        if binding.get('authority_inherited') is not False: errors.append(f'role binding {rid} inherits authority')
        if forbidden.intersection(binding): errors.append(f'role binding {rid} carries employee-definition fields')
        if rid in by_id: errors.append(f'duplicate workforce role binding: {rid}')
        by_id[rid]=binding
    if bindings_doc.get('ownership',{}).get('role_definitions_owned_by_provider') is not False: errors.append('canonical capability binding claims role ownership')
    if team_doc.get('authority') != 'titan-ai-workforce': errors.append('team composition authority mismatch')
    limits=team_doc.get('role_limits',{}); compositions=team_doc.get('team_compositions',{})
    for tier, role_ids in compositions.items():
        if role_ids is None: continue
        if not isinstance(role_ids,list): errors.append(f'tier {tier} composition must be an array or null'); continue
        if len(role_ids)>int(limits.get(tier,0)): errors.append(f'tier {tier} exceeds role limit')
        if len(role_ids)!=len(set(role_ids)): errors.append(f'tier {tier} contains duplicate roles')
        for rid in role_ids:
            if rid not in by_id: errors.append(f'tier {tier} references unknown canonical role: {rid}')
    return errors


def verify_release_zip(path: str | pathlib.Path) -> list[str]:
    path = str(path)
    errors = inspect_archive_security(path)
    with zipfile.ZipFile(path) as archive:
        names = [info.filename for info in archive.infolist() if not info.is_dir()]
        if 'extension.json' not in names:
            errors.append('missing root extension.json')
            return errors
        if any(name.startswith('TitanForge/') for name in names):
            errors.append('outer TitanForge wrapper present')
        try:
            manifest = json.loads(archive.read('extension.json'))
        except Exception as exc:
            return errors + [f'invalid extension.json: {exc}']

        expected = {
            'schema':'titan-extension-v1','slug':'titan-forge','version':'0.9.0-alpha.2',
            'folder':'TitanForge','provider':'App\\Extensions\\TitanForge\\System\\TitanForgeServiceProvider','migrations':True,
        }
        for key, value in expected.items():
            if manifest.get(key) != value: errors.append(f'manifest {key} mismatch')
        if not isinstance(manifest.get('dependencies'), list): errors.append('dependencies not array')
        if not isinstance(manifest.get('optional_dependencies'), list): errors.append('optional_dependencies not array')
        requires = manifest.get('requires', {})
        if requires.get('php') != '>=8.2': errors.append('requires.php mismatch')
        if requires.get('magicai') != '>=10.91': errors.append('requires.magicai mismatch')
        if requires.get('laravel') != '^10.0': errors.append('requires.laravel mismatch')
        provider = 'System/' + str(manifest.get('provider', '')).split('\\')[-1] + '.php'
        if provider not in names: errors.append('provider missing: ' + provider)

        integrity = manifest.get('integrity', {}).get('files')
        expected_paths = sorted(name for name in names if name != 'extension.json')
        if not isinstance(integrity, dict):
            errors.append('integrity.files missing')
        else:
            if sorted(integrity) != expected_paths: errors.append('integrity path set mismatch')
            for name in expected_paths:
                digest = hashlib.sha256(archive.read(name)).hexdigest()
                if integrity.get(name) != digest: errors.append('integrity mismatch: ' + name)

        errors.extend(_validate_workforce_assets(archive))
    return errors


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print('usage: verify-release-zip.py <zip>', file=sys.stderr)
        return 2
    errors = sorted(set(verify_release_zip(argv[1])))
    if errors:
        print('FAIL', argv[1])
        for error in errors: print(' -', error)
        return 1
    print('PASS', argv[1])
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
