import json
from pathlib import Path
from check import check

def sample(kind):
    return json.loads((Path(__file__).resolve().parents[1] / 'references' /
                       (kind + '.marinara.json')).read_text(encoding='utf-8'))

assert not check(sample('character'))
assert not check(sample('character')['data'])
assert not check(sample('lorebook'))
for text in ("YOU’RE here.", "yourselves", "Y’all", "{{ UsEr }}", "{{userName}}",
             "the player", "Yo\u200bu", "the reader", "your coat"):
    c = sample('character')
    c['data']['data']['extensions']['depth_prompt']['prompt'] = text
    assert check(c), text
for text in ('Footsteps stopped.', 'A visitor waited.', '', 'Someone entered.'):
    c = sample('character')
    c['data']['data']['alternate_greetings'].append(text)
    assert check(c), text
c = sample('character')
c['data']['data']['character_book'] = {'entries':[{'keys':['ledger'], 'content':'{{user}}'}]}
assert check(c)
for patch in [dict(position=3), dict(position=7), dict(folderId='bad'),
              dict(keys=[]), dict(selective=True), dict(delayUntilRecursion=True)]:
    b = sample('lorebook')
    b['data']['entries'][0].update(patch)
    assert check(b), patch
b = sample('lorebook')
b['data']['folders'][0]['parentFolderId'] = 'works'
assert check(b)
print('24 checks passed')
