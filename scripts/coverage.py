# Coverage check: every year from the start of the loom to last year should have at least 5 events.
# Run from the repo root: python3 scripts/coverage.py
import json, collections, datetime
m = json.load(open('data/manifest.json'))
c = collections.Counter()
for f in m['files']:
    for e in json.load(open(f['file']))['events']: c[e['year']] += 1
start, end = min(f['from'] for f in m['files']), datetime.date.today().year - 1
short = [(y, c[y]) for y in range(start, end + 1) if c[y] < 5]
print(f'{sum(c.values())} events, {start}–{end}:', 'every year has at least 5' if not short else f'{len(short)} years under 5: {short}')
