"""Checks every community addition and rebuilds data/additions/index.json.
Run by the GitHub Action whenever an addition arrives; can also be run by hand."""
import json, glob, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'data', 'additions')
M = json.load(open(os.path.join(ROOT, 'data', 'manifest.json')))
LANES = set(M['domains'])
REQ = ['id', 'year', 'month', 'day', 'precision', 'domain', 'title', 'body', 'wiki']
errors, events, seen = [], [], set()
for f in sorted(glob.glob(os.path.join(DIR, '*.json'))):
    if f.endswith('index.json'): continue
    try: e = json.load(open(f))
    except Exception as x: errors.append(f'{f}: not valid JSON ({x})'); continue
    miss = [k for k in REQ if k not in e]
    if miss: errors.append(f'{f}: missing {miss}'); continue
    if e['domain'] not in LANES: errors.append(f'{f}: unknown lane {e["domain"]}')
    if not str(e['wiki']).startswith('https://en.wikipedia.org/wiki/'): errors.append(f'{f}: source must be English Wikipedia')
    if e['id'] in seen: errors.append(f'{f}: duplicate id {e["id"]}')
    seen.add(e['id']); e['community'] = True; events.append(e)
if errors:
    print('\n'.join(errors)); sys.exit(1)
events.sort(key=lambda e: (e['year'], e['month'], e['day']))
json.dump({'about': "Community additions. Each addition is its own file in this folder; this index is rebuilt automatically by the GitHub Action and is the only file the site reads.",
           'events': events}, open(os.path.join(DIR, 'index.json'), 'w'), ensure_ascii=False, indent=1)
print(f'{len(events)} additions, all checks passed')
