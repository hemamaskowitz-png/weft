# Fetches birth and death dates for everyone in Weft's people lists from Wikidata.
# Writes data/people-dates.json: slug -> {born, bornPrec, died, diedPrec, julian}
# Dates are ISO (YYYY-MM-DD); precision 11 = day, 10 = month, 9 = year. Run from the repo root.
import json, urllib.request, urllib.parse, time

m = json.load(open('data/manifest.json'))
people = {}
for f in m['files'] + m.get('hidden', []):
    for k, p in json.load(open(f['file'])).get('people', {}).items():
        w = p.get('wiki') or ''
        if '/wiki/' in w:
            people[k] = urllib.parse.unquote(w.split('/wiki/', 1)[1]).replace('_', ' ')

UA = {'User-Agent': 'WeftDates/1.0 (https://project-weft.com; errors@project-weft.com)'}


def get(params):
    q = urllib.parse.urlencode(params)
    for attempt in range(3):
        try:
            req = urllib.request.Request('https://www.wikidata.org/w/api.php?' + q, headers=UA)
            return json.load(urllib.request.urlopen(req, timeout=40))
        except Exception:
            time.sleep(5)
    return {}


def val(claims, pid):
    for c in claims.get(pid, []):
        try:
            v = c['mainsnak']['datavalue']['value']
            t = v['time']
            if t.startswith('-'):
                continue
            y, mo, d = t[1:11].split('-')
            return {'date': f'{int(y):04d}-{mo}-{d}', 'prec': v['precision'],
                    'julian': v['calendarmodel'].endswith('Q1985786')}
        except Exception:
            continue
    return None


back = {}
for k, t in people.items():
    back.setdefault(t.lower(), []).append(k)
titles = sorted(set(people.values()))
out = {}
for i in range(0, len(titles), 50):
    batch = titles[i:i + 50]
    r = get({'action': 'wbgetentities', 'sites': 'enwiki', 'titles': '|'.join(batch), 'props': 'claims|sitelinks',
             'sitefilter': 'enwiki', 'redirects': 'yes', 'format': 'json'})
    for ent in r.get('entities', {}).values():
        title = ent.get('sitelinks', {}).get('enwiki', {}).get('title')
        if not title:
            continue
        b, d = val(ent.get('claims', {}), 'P569'), val(ent.get('claims', {}), 'P570')
        if not b and not d:
            continue
        rec = {}
        if b:
            rec.update(born=b['date'], bornPrec=b['prec'], julian=b['julian'])
        if d:
            rec.update(died=d['date'], diedPrec=d['prec'])
        for k in back.get(title.lower(), []):
            out[k] = rec
    time.sleep(1)

json.dump(out, open('data/people-dates.json', 'w'), ensure_ascii=False, indent=0, sort_keys=True)
print(len(people), 'people,', len(out), 'with dates,',
      sum(1 for v in out.values() if v.get('bornPrec') == 11), 'with an exact birthday')
