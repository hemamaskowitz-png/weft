// Weft submissions: a Cloudflare Worker that checks a submission and files it on GitHub.
// One addition = one small file in data/additions/. Nothing else in the site is rewritten.
//
// Settings (Cloudflare dashboard → Worker → Settings → Variables):
//   TURNSTILE_SECRET  secret key from your Turnstile widget
//   GITHUB_TOKEN      fine-grained token for the weft repo only: Contents (read & write), Pull requests (read & write)
//   GITHUB_REPO       hemamaskowitz-png/weft
//   SITE              https://project-weft.com
//   RESEND_KEY        optional: an API key from resend.com, to send "confirm your email" links. Without it, emails aren't verified.
//   MAIL_FROM         optional, with RESEND_KEY: e.g. Weft <submissions@project-weft.com>
// Binding: a KV namespace bound as WEFT_KV (daily limits and pending confirmations).

const DAILY_LIMIT = 3;          // submissions per email, and per network, per day
const TRUSTED_AFTER = 3;        // a member's first 3 accepted additions are reviewed; after that they go straight in
const LANES = ['politics','conflict','economics','law','space','physics','biology','earth','disasters','tech','transport','exploration','games','fineart','visualart','theatre','musicals','music','film','literature','architecture','fashion','food','religion','sport','people','society','language'];

export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.SITE || '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    try {
      if (req.method === 'POST' && url.pathname === '/submit') return reply(await submit(req, env));
      if (req.method === 'GET' && url.pathname === '/confirm') {
        const r = await confirm(url.searchParams.get('t'), env);
        return Response.redirect(`${env.SITE}/submit.html?done=${r.ok ? (r.review ? 'review' : 'live') : 'expired'}`, 302);
      }
      return reply({ ok: false, error: 'Not found' }, 404);
    } catch (e) {
      return reply({ ok: false, error: e.message || 'Something went wrong' }, 400);
    }
  },
};

async function submit(req, env) {
  const b = await req.json();
  const ip = req.headers.get('CF-Connecting-IP') || '';
  // 1. a real person
  const ts = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: b.token || '', remoteip: ip }) }).then(r => r.json());
  if (!ts.success) throw new Error('The check that you are a person did not pass. Please try again.');
  if (!b.terms) throw new Error('Please agree to the terms.');
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please give a valid email address.');
  // 2. daily limits
  const day = new Date().toISOString().slice(0, 10);
  const eh = await sha(email), ih = await sha(ip);
  for (const k of [`rl:e:${eh}:${day}`, `rl:i:${ih}:${day}`]) {
    const n = parseInt(await env.WEFT_KV.get(k) || '0', 10);
    if (n >= DAILY_LIMIT) throw new Error(`You can add up to ${DAILY_LIMIT} events a day. Please come back tomorrow.`);
  }
  // 3. the event itself: Wikipedia supplies the title and text, so nobody can type in their own spin
  const ev = await buildEvent(b, env);
  // 4. hold it until the email is confirmed (when email sending is set up)
  const pending = { ev, eh, day };
  if (env.RESEND_KEY) {
    const t = crypto.randomUUID();
    await env.WEFT_KV.put(`pend:${t}`, JSON.stringify(pending), { expirationTtl: 60 * 60 * 48 });
    const link = `${new URL(req.url).origin}/confirm?t=${t}`;
    await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: email, subject: 'Confirm your addition to Weft',
        html: `<p>Thanks for adding <b>${esc(ev.title)}</b> (${ev.year}) to Weft.</p><p><a href="${link}">Confirm it here</a>. The link works for 48 hours.</p><p>If you didn't do this, ignore this email.</p>` }) });
    await bump(env, eh, ih, day);
    return { ok: true, status: 'confirm', message: 'Nearly done: we have sent you an email. Click the link in it to confirm your addition.' };
  }
  await bump(env, eh, ih, day);
  const r = await file(pending, env);
  return { ok: true, status: r.review ? 'review' : 'live', message: r.review
    ? 'Thank you. Your first few additions get a quick check before they go live.'
    : 'Thank you. Your addition will be on the loom within a few minutes.' };
}

async function confirm(t, env) {
  if (!t) return { ok: false };
  const raw = await env.WEFT_KV.get(`pend:${t}`); if (!raw) return { ok: false };
  await env.WEFT_KV.delete(`pend:${t}`);
  return { ok: true, ...(await file(JSON.parse(raw), env)) };
}

async function bump(env, eh, ih, day) {
  for (const k of [`rl:e:${eh}:${day}`, `rl:i:${ih}:${day}`]) {
    const n = parseInt(await env.WEFT_KV.get(k) || '0', 10);
    await env.WEFT_KV.put(k, String(n + 1), { expirationTtl: 60 * 60 * 26 });
  }
}

async function buildEvent(b, env) {
  const m = String(b.wiki || '').match(/^https?:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/);
  if (!m) throw new Error('Please paste a link to an English Wikipedia article.');
  const title = decodeURIComponent(m[1]);
  const w = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { headers: { 'User-Agent': 'Weft submissions (project-weft.com)' } });
  if (!w.ok) throw new Error('That Wikipedia article could not be found.');
  const s = await w.json();
  if (s.type === 'disambiguation') throw new Error('That link is a disambiguation page. Please link to the specific article.');
  if (!s.extract) throw new Error('That article has no summary to use.');
  const year = parseInt(b.year, 10), month = parseInt(b.month || '7', 10), day = parseInt(b.day || '1', 10);
  const nowY = new Date().getFullYear();
  if (!(year >= -3000 && year <= nowY)) throw new Error('Please give a year in the past.');
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) throw new Error('That date does not look right.');
  if (!LANES.includes(b.lane)) throw new Error('Please choose a lane.');
  // the date must appear in the article's summary or be the year it names, as a light check against typos
  const yearInText = (s.extract || '').includes(String(Math.abs(year)));
  const canon = s.content_urls && s.content_urls.desktop ? s.content_urls.desktop.page : `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;
  // already in Weft?
  const known = await knownWikis(env);
  if (known.has(norm(canon))) throw new Error('That event is already in Weft.');
  const ev = {
    id: 900000 + Math.floor(Math.random() * 99999),
    year, month: b.precision === 'year' ? 7 : month, day: b.precision === 'day' ? day : (b.precision === 'month' ? 15 : 1),
    precision: ['day', 'month', 'year'].includes(b.precision) ? b.precision : 'year',
    domain: b.lane, position: 'mid', title: s.title, body: twoSentences(s.extract), wiki: canon,
    image: null, imageCredit: null, place: null, people: [], threads: [], community: true, added: new Date().toISOString().slice(0, 10),
    flags: yearInText ? [] : ['year-not-in-summary'],
  };
  if (s.coordinates) ev.coords = { lat: s.coordinates.lat, lon: s.coordinates.lon };
  return ev;
}

async function file({ ev, eh }, env) {
  const [owner, repo] = env.GITHUB_REPO.split('/');
  const gh = (path, init = {}) => fetch(`https://api.github.com/repos/${owner}/${repo}${path}`, { ...init,
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'weft-submissions', ...(init.headers || {}) } });
  ev.by = eh.slice(0, 16);   // a one-way fingerprint of the email, never the email itself
  // trust: how many of this member's additions are already live?
  const idx = await fetch(`${env.SITE}/data/additions/index.json`, { cf: { cacheTtl: 60 } }).then(r => r.ok ? r.json() : { events: [] }).catch(() => ({ events: [] }));
  const accepted = (idx.events || []).filter(e => e.by === ev.by).length;
  const review = accepted < TRUSTED_AFTER || ev.flags.length > 0;
  const path = `data/additions/${ev.year}-${slug(ev.title)}-${ev.id}.json`;
  const content = btoa(unescape(encodeURIComponent(JSON.stringify(ev, null, 1))));
  let branch = 'main';
  if (review) {
    const main = await gh('/git/ref/heads/main').then(r => r.json());
    branch = `addition-${ev.id}`;
    await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha }) });
  }
  const put = await gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: `Community addition: ${ev.title} (${ev.year})`, content, branch }) });
  if (!put.ok) throw new Error('Saving failed. Please try again later.');
  if (review) {
    await gh('/pulls', { method: 'POST', body: JSON.stringify({ title: `Review: ${ev.title} (${ev.year})`, head: branch, base: 'main',
      body: `A community addition waiting for a quick check.\n\n- Wikipedia: ${ev.wiki}\n- Date: ${ev.year}-${ev.month}-${ev.day} (${ev.precision})\n- Lane: ${ev.domain}\n- Flags: ${ev.flags.join(', ') || 'none'}\n\nMerge to publish it, or close to turn it down.` }) });
  }
  return { review };
}

let knownCache = null;
async function knownWikis(env) {
  if (knownCache) return knownCache;
  const m = await fetch(`${env.SITE}/data/manifest.json`).then(r => r.json());
  const set = new Set();
  for (const f of [...(m.files || []), ...(m.hidden || [])]) {
    const d = await fetch(`${env.SITE}/${f.file}`).then(r => r.json()).catch(() => ({ events: [] }));
    (d.events || []).forEach(e => e.wiki && set.add(norm(e.wiki)));
  }
  const a = await fetch(`${env.SITE}/data/additions/index.json`).then(r => r.json()).catch(() => ({ events: [] }));
  (a.events || []).forEach(e => e.wiki && set.add(norm(e.wiki)));
  return (knownCache = set);
}
const norm = u => decodeURIComponent(u).replace(/^https?:\/\/en\.(m\.)?wikipedia\.org\/wiki\//, '').replace(/ /g, '_').toLowerCase();
const slug = t => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function twoSentences(t) { const p = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [t]; return p.slice(0, 2).join('').trim(); }
async function sha(s) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''); }
