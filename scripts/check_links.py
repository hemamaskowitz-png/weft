import json, urllib.request, urllib.parse, time, collections, traceback, os
os.makedirs('reports', exist_ok=True)
def main():
    m = json.load(open('data/manifest.json'))
    links = collections.defaultdict(list)          # title -> where it's used
    for f in m['files'] + m.get('hidden', []):
        d = json.load(open(f['file']))
        for e in d['events']:
            if e.get('wiki'): links[e['wiki']].append(f"event {e['id']} ({e['year']}) {e['title']}")
        for k, p in d.get('people', {}).items():
            if p.get('wiki'): links[p['wiki']].append(f"person {k}")
    titles = {}
    for url in links:
        if '/wiki/' not in url: continue
        t = urllib.parse.unquote(url.split('/wiki/', 1)[1]).replace('_', ' ')
        titles[t] = url
    API = 'https://en.wikipedia.org/w/api.php'
    UA = {'User-Agent': 'WeftLinkCheck/1.0 (https://project-weft.com; errors@project-weft.com)'}
    missing, disamb = [], []
    names = sorted(titles)
    for i in range(0, len(names), 50):
        batch = names[i:i + 50]
        q = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'redirects': 1, 'prop': 'pageprops',
                                    'ppprop': 'disambiguation', 'titles': '|'.join(batch)})
        for attempt in range(3):
            try:
                r = json.load(urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers=UA), timeout=30)); break
            except Exception as ex:
                time.sleep(5); r = None
        if not r: print('API failed for batch', i); continue
        qd = r.get('query', {})
        back = {}                                    # final title -> asked title
        for n in qd.get('normalized', []): back[n['to']] = n['from']
        for rd in qd.get('redirects', []): back[rd['to']] = back.get(rd['from'], rd['from'])
        for p in qd.get('pages', {}).values():
            asked = back.get(p['title'], p['title'])
            if 'missing' in p or 'invalid' in p: missing.append(asked)
            elif 'disambiguation' in p.get('pageprops', {}): disamb.append(asked)
        time.sleep(0.5)
    def suggest(t):
        # top search results, to help pick the right article
        q = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'list': 'search', 'srsearch': t, 'srlimit': 4})
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers=UA), timeout=30))
            time.sleep(0.3)
            return [h['title'] for h in r['query']['search']]
        except Exception:
            return []
    def section(name, ts):
        out = [f'## {name} ({len(ts)})', '']
        for t in sorted(ts):
            out.append(f'- `{t}`: ' + '; '.join(links[titles.get(t, '')] or ['?']))
            out.append('  - try: ' + ' | '.join(suggest(t)))
        return out
    lines = ['# Broken Wikipedia links', '', f'Checked {len(titles)} links on {time.strftime("%Y-%m-%d")}.', '']
    lines += section('Page does not exist', missing) + [''] + section('Disambiguation page', disamb)
    open('reports/broken-links.md', 'w').write('\n'.join(lines) + '\n')
    print(f'{len(titles)} links checked: {len(missing)} missing, {len(disamb)} disambiguation')

try:
    main()
except Exception:
    open('reports/broken-links.md', 'w').write('# Link check failed\n\n```\n' + traceback.format_exc() + '```\n')
    raise
