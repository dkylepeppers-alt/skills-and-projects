"""Offline editorial and structural preflight for native JSON and V2."""
import json
import re
import sys
import unicodedata
from pathlib import Path

ADDRESS = re.compile(
    r"\b(?:you(?:se|r(?:s|self|selves)?)?|y['’]?all|ya|ye|thou|thee|thy|thine|thyself|"
    r"user|player|reader|interlocutor|persona)\b|"
    r"\{\{\s*(?:user|persona|player|charIfNotGroupAndUser)\w*|<human>", re.I)
PRESENCE = re.compile(
    r"\b(?:someone|somebody|stranger|visitor|footsteps|approaching voices?|"
    r"doorbell|incoming call|unread message|knock(?:ing)? at the door)\b", re.I)


def strings(x, path, errors):
    if isinstance(x, dict):
        for k, v in x.items():
            if '{{' in k:
                strings(k, path + '.key', errors)
            strings(v, path + '.' + k, errors)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            strings(v, f'{path}[{i}]', errors)
    elif isinstance(x, str) and not x.startswith('data:image/'):
        s = ''.join(c for c in unicodedata.normalize('NFKC', x)
                    if unicodedata.category(c) != 'Cf')
        if ADDRESS.search(s):
            errors.append(path + ': review address or persona reference')


def check(doc):
    errors = []
    def need(ok, msg):
        if not ok:
            errors.append(msg)

    def prose(obj, names, where):
        for key in names.split():
            val = obj.get(key)
            need(isinstance(val, str) and val.strip(), where + '.' + key + ' missing or blank')

    def entries(book, native):
        rows = book['entries']
        need(isinstance(rows, list) and rows, 'empty or invalid entries')
        parents = {}
        if native:
            for f in book.get('folders', []):
                fid = f['id']
                need(isinstance(fid, str) and fid and fid not in parents, 'invalid folder id')
                parents[fid] = f.get('parentFolderId')
            for fid in parents:
                seen = set()
                while fid is not None:
                    if fid in seen or fid not in parents:
                        errors.append('folder cycle or missing parent')
                        break
                    seen.add(fid)
                    fid = parents[fid]
        for i, row in enumerate(rows):
            p = f'entries[{i}]'
            prose(row, 'name content' if native else 'content', p)
            for key in ('keys', 'secondaryKeys' if native else 'secondary_keys'):
                keys = row.get(key, [])
                need(isinstance(keys, list) and all(isinstance(k, str) and k.strip() for k in keys),
                     p + ': invalid ' + key)
            if row.get('selective'):
                need(row.get('secondaryKeys' if native else 'secondary_keys'), p + ': missing secondary')
            if not row.get('constant') and row.get('decisionMode') != 'trigger':
                need(row.get('keys'), p + ': missing trigger')
            if native:
                need(row.get('folderId') is None or row['folderId'] in parents, p + ': broken folder')
                pos = row.get('position', 0)
                need(type(pos) is int and pos in (0, 1, 2, 7), p + ': invalid position')
                if pos == 7:
                    prose(row, 'outletName', p)
                need(row.get('selectiveLogic', 'and') in ('and','and_all','or','not','not_all'),
                     p + ': invalid logic')
                need(len(row.get('images', [])) <= 4, p + ': too many images')
                need(not row.get('delayUntilRecursion') or
                     (book['lorebook'].get('recursiveScanning') and not row.get('excludeRecursion')),
                     p + ': unreachable recursion')

    strings(doc, '$', errors)
    obj = doc
    if 'type' in doc:
        need(doc['version'] == 1 and doc.get('exportedAt'), 'check native envelope')
        obj = doc['data']
        if doc['type'] == 'marinara_lorebook':
            prose(obj['lorebook'], 'name', 'lorebook')
            entries(obj, True)
            return errors
        need(doc['type'] == 'marinara_character', 'unexpected envelope')
    need(obj['spec'] == 'chara_card_v2' and obj['spec_version'] == '2.0', 'invalid V2 spec')
    card = obj['data']
    prose(card, 'name description personality scenario first_mes mes_example', 'card')
    ext = card.get('extensions', {})
    if 'type' in doc:
        prose(ext, 'appearance backstory', 'extensions')
    need(not ext.get('onboarding', {}).get('enabled'), 'remove onboarding')
    alts = card.get('alternate_greetings', [])
    need(isinstance(alts, list), 'alternate_greetings must be an array')
    seen = set()
    for i, scene in enumerate([card['first_mes'], *alts]):
        key = ' '.join(scene.casefold().split())
        need(key and key not in seen, f'opening {i}: empty or duplicate')
        seen.add(key)
        need(not PRESENCE.search(scene), f'opening {i}: review implied presence')
    if card.get('character_book') is not None:
        entries(card['character_book'], False)
    return errors


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit('usage: python3 check.py FILE [FILE ...]')
    failed = False
    for filename in sys.argv[1:]:
        try:
            problems = check(json.loads(Path(filename).read_text(encoding='utf-8-sig')))
        except (OSError, ValueError, TypeError, KeyError, AttributeError) as exc:
            problems = [f'invalid file or structure: {exc}']
        failed |= bool(problems)
        print(filename, *(problems or ['Preflight passed. Review prose manually.']), sep='\n  ')
    sys.exit(int(failed))
