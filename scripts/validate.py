#!/usr/bin/env python3
"""Validate tracked JSON, archived release bytes, and existing map tool tests."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'projects/nevermore'
RELEASE = PROJECT / 'releases/v2'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify_checksums(release):
    for line in (release / 'SHA256SUMS').read_text().splitlines():
        expected, relative = line.split('  ', 1)
        path = release / relative
        require(path.resolve().is_relative_to(release.resolve()), 'Invalid checksum path')
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        actual = digest.hexdigest()
        require(actual == expected, f'Archived release changed: {path.relative_to(ROOT)}')


def main():
    ignored = {'.git', 'node_modules', '.venv', '__pycache__', 'build'}
    count = 0
    for path in ROOT.rglob('*.json'):
        if ignored.intersection(path.relative_to(ROOT).parts):
            continue
        with path.open('rb') as stream:
            prefix = stream.read(80)
        require(not prefix.startswith(b'version https://git-lfs.github.com/spec/'),
                f'Missing LFS content: {path.relative_to(ROOT)}. Run git lfs pull.')
        json.loads(path.read_text(encoding='utf-8'))
        count += 1
    for name in ['marinara-engine-authoring', 'marinara-world-maps', 'wood-stereotomy']:
        skill = (ROOT / 'skills' / name / 'SKILL.md').read_text(encoding='utf-8')
        require(skill.startswith('---\n') and f'name: {name}' in skill,
                f'Missing skill frontmatter: {name}')
    subprocess.run([sys.executable, '-m', 'unittest', 'discover', '-s', 'skills/wood-stereotomy/tests'], cwd=ROOT, check=True)
    verify_checksums(RELEASE)
    pack_path = RELEASE / 'Nevermore-Woodlands-Crypts-v2.world-map.json'
    pack = json.loads(pack_path.read_text(encoding='utf-8'))
    index = json.loads((PROJECT / 'source/global-index.json').read_text())['globalIndexIds']
    require(len(index) == len(set(index)) == 50, 'Global index must contain 50 unique IDs')
    require(len(pack['definition']['locations']) == 79, 'v2 must preserve 79 locations')
    require(len(pack['artwork']) == 82, 'v2 must preserve 82 embedded images')
    # This comparison guards the shipped snapshot; source work may intentionally change the index.
    release_index = json.loads((RELEASE / 'global-index.json').read_text())['globalIndexIds']
    require([loc['id'] for loc in pack['definition']['locations'][:50]] == release_index,
            'Archived v2 location order does not match its released index')
    subprocess.run(['node', '--test', 'skills/marinara-world-maps/tests/regression.test.mjs'], cwd=ROOT, check=True)
    subprocess.run(['node', 'skills/marinara-engine-authoring/scripts/test-extension-tools.mjs'], cwd=ROOT, check=True)
    subprocess.run(['node', '--test', 'projects/modern-life-sim-cheats/tests/cheats.test.mjs'], cwd=ROOT, check=True)
    subprocess.run(['node', '--test', 'projects/intoxication-voice-keeper/tests/agent.test.mjs'], cwd=ROOT, check=True)
    for version in ['v1.0.0', 'v1.0.1']:
        verify_checksums(PROJECT.parent / 'intoxication-voice-keeper/releases' / version)
    subprocess.run(['node', 'skills/marinara-world-maps/scripts/validate-map.mjs', str(pack_path)], cwd=ROOT, check=True)
    subprocess.run(['node', '--test', 'projects/character-voice-keeper/tests/agent.test.mjs'], cwd=ROOT, check=True)
    verify_checksums(PROJECT.parent / 'character-voice-keeper/releases/v1.0.0')
    verify_checksums(PROJECT.parent / 'nativity-barn/releases/v7')
    subprocess.run(['node', '--test', 'projects/gallery-illustrator/tests/agent.test.mjs',
                    'projects/gallery-illustrator/tests/extension.test.mjs'], cwd=ROOT, check=True)
    verify_checksums(PROJECT.parent / 'gallery-illustrator/releases/v1.0.0')
    subprocess.run(['node', '--test', 'projects/command-x/tests/core.test.mjs'], cwd=ROOT, check=True)
    for version in ['v1.0.0', 'v1.1.0', 'v1.1.1']:
        verify_checksums(PROJECT.parent / 'command-x/releases' / version)
    strip_poker = PROJECT.parent / 'strip-poker'
    subprocess.run(['node', '--test', *sorted(str(path) for path in (strip_poker / 'tests').glob('*.test.mjs'))],
                   cwd=ROOT, check=True)
    verify_checksums(strip_poker / 'releases/v1.3.1')
    meridian = PROJECT.parent / 'meridian'
    subprocess.run(['node', 'test.cjs'], cwd=meridian, check=True)
    subprocess.run([sys.executable, 'build.py'], cwd=meridian, check=True)
    subprocess.run(['node', '--check', 'build/extension.js'], cwd=meridian, check=True)
    subprocess.run(['node', 'skills/marinara-engine-authoring/scripts/lint-extension.mjs',
                    str(meridian / 'build/manifest.json')], cwd=ROOT, check=True)
    verify_checksums(meridian / 'releases/v1.1.0')
    print(f'PASS: {count} JSON files; three skills; wood-stereotomy geometry tests; release checksums; 79 locations; 82 images; extension tools; life sim cheats; intoxication agent; character voice agent; gallery illustrator; command-x; Strip Poker; Meridian.')
    print('Scope: local structural and integrity checks. No live app import or upstream source check in this command.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(f'FAIL: {error}', file=sys.stderr)
        sys.exit(1)
