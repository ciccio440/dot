// Cloudflare Worker: fa da tramite fra DOT e NVIDIA NIM e tiene i progressi.
// Per la sincronizzazione serve un archivio KV collegato con il nome DATA.
// Nel codice non ci sono chiavi. In Cloudflare servono due "Secret":
//   NVIDIA_KEY    la chiave di build.nvidia.com
//   APP_PASSWORD  una password lunga scelta da te (la stessa che scrivi in DOT)
// Per i promemoria serve anche un Cron Trigger che parte ogni ora: 0 * * * *
// Per tenere sempre sveglio il modello, anche ad app chiusa, un secondo Cron Trigger: * 5-21 * * * (orari UTC).
// Facoltative: MODEL (un altro modello), ORIGIN (un altro indirizzo dell'app).

const MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const ORIGIN = 'https://ciccio440.github.io';

const list = (v, max, len) => (Array.isArray(v) ? v : [])
  .filter(x => typeof x === 'string').slice(0, max).map(x => x.slice(0, len));

const num = Number.isFinite;

/* tiene solo dati di allenamento della forma attesa */
function clean(d) {
  const history = (Array.isArray(d?.history) ? d.history : []).filter(h => num(h?.date) && Array.isArray(h.sets)
    && h.sets.every(s => typeof s?.name === 'string' && num(s.reps) && num(s.effort)));
  const r = d?.records || {};
  return { history, records: {
    best: nums(r.best),
    days: (Array.isArray(r.days) ? r.days : []).filter(num),
    at: nums(r.at),       // quando un record è stato segnato
    gone: nums(r.gone) } }; // allenamenti cancellati e quando
}

const nums = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => num(v)));
const stamp = h => num(h.edited) ? h.edited : 0;

/* per ogni voce tiene il momento più recente */
function latest(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] || 0, v);
  return out;
}

/* unione (uguale nell'app): fra due versioni dello stesso allenamento vale l'ultima modifica, i cancellati restano fuori.
   Per i record vale l'ultimo segnato; se non si sa quando, il migliore */
function merge(a, b) {
  const gone = latest(a.records.gone, b.records.gone), at = latest(a.records.at, b.records.at);
  const byDate = new Map(), best = new Map();
  for (const h of [...a.history, ...b.history]) {
    const o = byDate.get(h.date);
    if (!o || stamp(h) > stamp(o)) byDate.set(h.date, h);
  }
  for (const r of [a.records, b.records]) for (const [k, v] of Object.entries(r.best))
    if ((r.at[k] || 0) === (at[k] || 0)) best.set(k, Math.max(best.get(k) || 0, v));
  return { history: [...byDate.values()].filter(h => !(gone[h.date] >= stamp(h))).sort((x, y) => x.date - y.date),
    records: { best: Object.fromEntries(best), days: [...new Set([...a.records.days, ...b.records.days])], at, gone } };
}

/* ---- promemoria: notifiche Web Push (RFC 8291 per la cifratura, RFC 8292 per la firma) ---- */
const DAY = 864e5;
const PLANS = [['spinta', 'Spinta + core'], ['trazione', 'Trazione + core'], ['gambe', 'Gambe + verticale']];
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const text = s => new TextEncoder().encode(s);
const toB64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
const EC = name => ({ name, namedCurve: 'P-256' });

/* la coppia di chiavi per le notifiche nasce da sola la prima volta e resta nell'archivio */
async function vapid(env) {
  let jwk = await env.DATA.get('vapid', 'json');
  if (!jwk) {
    const pair = await crypto.subtle.generateKey(EC('ECDSA'), true, ['sign', 'verify']);
    const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
    jwk = { kty, crv, x, y, d };
    await env.DATA.put('vapid', JSON.stringify(jwk));
  }
  return { jwk, pub: toB64(join(Uint8Array.of(4), fromB64(jwk.x), fromB64(jwk.y))) };
}

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

async function encrypt(keys, message, pair, salt) {
  pair ||= await crypto.subtle.generateKey(EC('ECDH'), true, ['deriveBits']);
  salt ||= crypto.getRandomValues(new Uint8Array(16));
  const theirs = fromB64(keys.p256dh), ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, EC('ECDH'), false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(fromB64(keys.auth), secret, join(text('WebPush: info\0'), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(message), Uint8Array.of(2))));
  return join(salt, Uint8Array.of(0, 0, 16, 0, 65), ours, sealed);
}

async function send(env, sub, body) {
  const { jwk, pub } = await vapid(env);
  const head = toB64(text(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = toB64(text(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: env.ORIGIN || ORIGIN })));
  const key = await crypto.subtle.importKey('jwk', jwk, EC('ECDSA'), false, ['sign']);
  const sign = toB64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(head + '.' + claims)));
  const res = await fetch(sub.endpoint, { method: 'POST', body: await encrypt(sub.keys, JSON.stringify({ title: 'DOT', body })), headers: {
    'Authorization': `vapid t=${head}.${claims}.${sign}, k=${pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'TTL': '14400', 'Urgency': 'normal' } });
  return res.status;
}

/* giorno (numerato), giorno della settimana da lunedì = 0 e ora nel fuso di chi riceve */
function local(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(ms).map(x => [x.type, +x.value]));
  const n = Date.UTC(p.year, p.month - 1, p.day) / DAY;
  return { n, dow: (n + 3) % 7, hour: p.hour };
}

/* cosa scrivere, oppure niente se non serve */
function reminder(data, sub, now) {
  const t = local(now, sub.tz), monday = t.n - t.dow;
  const days = new Set([...data.history.map(h => h.date), ...data.records.days].filter(d => d > now - 9 * DAY && d <= now)
    .map(d => local(d, sub.tz).n).filter(n => n >= monday));
  const done = days.size, left = sub.target - done, room = 7 - t.dow;
  if (days.has(t.n) || left <= 0 || t.dow < 2) return null;
  if (done >= Math.floor(sub.target * (t.dow + 1) / 7) && left < room) return null;
  const last = [...data.history].reverse().find(h => !h.part && PLANS.some(p => p[0] === h.plan));
  const next = PLANS[last ? (PLANS.findIndex(p => p[0] === last.plan) + 1) % PLANS.length : 0][1];
  return left > room ? `Questa settimana sei a ${done} su ${sub.target}. Anche uno oggi conta: tocca a ${next}.`
    : `${left === 1 ? 'Ti manca 1 allenamento' : `Ti mancano ${left} allenamenti`} per chiudere la settimana. Oggi tocca a ${next}.`;
}

async function remind(env, now) {
  if (!env.DATA) return;
  await env.DATA.put('cron', String(now));
  const subs = await env.DATA.get('push', 'json') || [], due = subs.filter(s => local(now, s.tz).hour === s.hour);
  if (!due.length) return;
  const data = clean(await env.DATA.get('progressi', 'json')), dead = new Set();
  for (const s of due) {
    const today = local(now, s.tz).n, body = reminder(data, s, now);
    if (!body || today - (s.last || 0) < 2) continue;
    const status = await send(env, s, body).catch(() => 0);
    if (status === 404 || status === 410) dead.add(s.endpoint);
    else if (status >= 200 && status < 300) s.last = today;
  }
  await env.DATA.put('push', JSON.stringify(subs.filter(s => !dead.has(s.endpoint))));
}

/* richieste dell'app sui promemoria: [stato, risposta] */
async function pushApi(env, p) {
  if (!env.DATA) return [501, { error: 'archivio' }];
  const bad = [400, { error: 'push' }];
  if (p.action === 'key') return [200, { key: (await vapid(env)).pub, cron: +(await env.DATA.get('cron')) || 0 }];
  const subs = await env.DATA.get('push', 'json') || [], others = e => subs.filter(s => s.endpoint !== e);
  if (p.action === 'off') { await env.DATA.put('push', JSON.stringify(others(p.endpoint))); return [200, { ok: true }]; }
  if (p.action === 'test') {
    const s = subs.find(x => x.endpoint === p.endpoint);
    if (!s) return bad;
    const status = await send(env, s, 'Prova riuscita: i promemoria arrivano qui.').catch(() => 0);
    return status >= 200 && status < 300 ? [200, { ok: true }] : [502, { error: 'invio', status }];
  }
  if (p.action !== 'save') return bad;
  try {
    const { endpoint, keys } = p.sub, url = new URL(endpoint);
    if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || endpoint.length > 1000) return bad;
    if (fromB64(keys.p256dh).length !== 65 || fromB64(keys.auth).length !== 16) return bad;
    if (!Number.isInteger(p.target) || p.target < 1 || p.target > 7 || !Number.isInteger(p.hour) || p.hour < 0 || p.hour > 23) return bad;
    local(Date.now(), p.tz);
    const old = subs.find(s => s.endpoint === endpoint);
    await env.DATA.put('push', JSON.stringify([...others(endpoint), { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, target: p.target, hour: p.hour, tz: p.tz, last: old?.last || 0 }].slice(-10)));
    return [200, { ok: true }];
  } catch { return bad; }
}

async function same(a, b) {
  const hash = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}

function system(ctx) {
  /* una riga solo se il dato c'è */
  const line = (label, v, max, len, sep = '; ') => { const l = list(v, max, len); return l.length ? [label + ': ' + l.join(sep) + '.'] : []; };
  const sessions = list(ctx.sessions, 8, 600);
  return [
    'Sei il coach di DOT, un\'app di calisthenics da fare a casa. Rispondi in italiano, in modo breve e concreto, senza tabelle. Fai leggere bene il testo: titoli brevi che finiscono con due punti, un punto per riga che inizia con un trattino, le parole importanti tra **doppi asterischi**. Niente muri di testo.',
    'Non sei un medico: se c\'è dolore forte o che continua, di\' di fermarsi e sentire un professionista.',
    'Non chiedere dati personali.',
    'Attrezzatura: ' + (ctx.gear === 'nulla' ? 'nessuna, solo il corpo.' : 'oggetti di casa (sedia, tavolo, zaino, muro).'),
    'Esercizi disponibili: ' + list(ctx.exercises, 80, 60).join('; ') + '.',
    sessions.length ? 'Ultimi allenamenti, dal più recente:\n' + sessions.join('\n')
      : 'Ultimi allenamenti: ' + (list(ctx.recent, 30, 120).join('; ') || 'nessuno') + '.',
    ...line('Record', ctx.records, 60, 80),
    ...line('Prossimo allenamento previsto', ctx.plan, 10, 80),
    ...line('Esercizi fermi da almeno 3 allenamenti', ctx.stalls, 20, 60),
    ...line('Settimana', [ctx.week], 1, 60),
    ...line('Oggi va rispettato', ctx.today, 5, 200),
    'Usa questi dati quando servono e cita i numeri giusti. Se non bastano per rispondere, dillo.',
    'Se proponi un allenamento, usa solo esercizi disponibili, scritti identici, e chiudi la risposta con una riga:',
    'ALLENAMENTO: nome; nome; nome'
  ].join('\n');
}

/* richiesta a NVIDIA; ms: quanto aspettare */
const nvidia = (env, body, ms) => fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
  method: 'POST',
  headers: { 'Authorization': 'Bearer ' + env.NVIDIA_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: env.MODEL || MODEL, ...body }),
  signal: AbortSignal.timeout(ms)
});

/* tiene sveglio il modello con la richiesta piu' piccola possibile: una parola, nessun dato */
async function wake(env) {
  if (!env.NVIDIA_KEY) return [500, { error: 'secret' }];
  const start = Date.now();
  try {
    const res = await nvidia(env, { messages: [{ role: 'user', content: 'ok' }], max_tokens: 1 }, 120000);
    await res.body?.cancel();
    return res.ok ? [200, { ms: Date.now() - start }] : [res.status === 429 ? 429 : 502, { error: 'nvidia', status: res.status }];
  } catch { return [504, { error: 'lento' }]; }
}

export default {
  /* i Cron Trigger passano di qui: quello di ogni minuto sveglia il modello, quello di ogni ora manda i promemoria */
  async scheduled(event, env, ctx) { ctx.waitUntil(event.cron.startsWith('*') ? wake(env) : remind(env, event.scheduledTime)); },

  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ORIGIN || ORIGIN,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS',
      'Vary': 'Origin'
    };
    const reply = (status, body) => Response.json(body, { status, headers: cors });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' && request.method !== 'PUT') return reply(405, { error: 'metodo' });
    if (!env.APP_PASSWORD) return reply(500, { error: 'secret' });
    const sent = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    let password = '';
    try { password = decodeURIComponent(sent); } catch {}
    if (!await same(password, env.APP_PASSWORD)) return reply(401, { error: 'password' });

    if (request.method === 'PUT') {
      if (!env.DATA) return reply(501, { error: 'archivio' });
      let mine;
      try {
        const raw = await request.text();
        if (raw.length > 2000000) return reply(413, { error: 'troppo' });
        mine = clean(JSON.parse(raw));
      } catch { return reply(400, { error: 'richiesta' }); }
      const stored = clean(await env.DATA.get('progressi', 'json'));
      const all = merge(stored, mine);
      if (JSON.stringify(all) !== JSON.stringify(stored)) await env.DATA.put('progressi', JSON.stringify(all));
      return reply(200, all);
    }

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 40000) return reply(413, { error: 'troppo' });
      body = JSON.parse(raw);
    } catch { return reply(400, { error: 'richiesta' }); }
    if (body?.push) return reply(...await pushApi(env, body.push));
    if (body?.wake) return reply(...await wake(env));
    if (!env.NVIDIA_KEY) return reply(500, { error: 'secret' });
    const messages = (Array.isArray(body?.messages) ? body.messages : []).slice(-8)
      .filter(m => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .map(m => ({ role: m.role, content: m.content.slice(0, 1200) }));
    if (!messages.length) return reply(400, { error: 'richiesta' });

    let res;
    try {
      res = await nvidia(env, {
        messages: [{ role: 'system', content: system(body.context || {}) }, ...messages],
        temperature: 0.4,
        max_tokens: 4000
      }, 120000);
    } catch { return reply(504, { error: 'lento' }); }
    if (!res.ok) return reply(res.status === 429 ? 429 : 502, { error: 'nvidia', status: res.status });

    const data = await res.json().catch(() => null);
    const text = (data?.choices?.[0]?.message?.content || '').replace(/^[\s\S]*<\/think>/, '').trim();
    return text ? reply(200, { text }) : reply(502, { error: 'vuota' });
  }
};
