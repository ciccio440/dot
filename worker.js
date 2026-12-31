// Cloudflare Worker: fa da tramite fra DOT e NVIDIA NIM e tiene i progressi.
// Per la sincronizzazione serve un archivio KV collegato con il nome DATA.
// Nel codice non ci sono chiavi. In Cloudflare servono due "Secret":
//   NVIDIA_KEY    la chiave di build.nvidia.com
//   APP_PASSWORD  una password lunga scelta da te (la stessa che scrivi in DOT)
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
    'Sei il coach di DOT, un\'app di calisthenics da fare a casa. Rispondi in italiano, in modo breve e concreto, senza tabelle né markdown.',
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

export default {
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
    if (!env.APP_PASSWORD || (request.method === 'POST' && !env.NVIDIA_KEY)) return reply(500, { error: 'secret' });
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
    const messages = (Array.isArray(body?.messages) ? body.messages : []).slice(-8)
      .filter(m => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .map(m => ({ role: m.role, content: m.content.slice(0, 1200) }));
    if (!messages.length) return reply(400, { error: 'richiesta' });

    let res;
    try {
      res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + env.NVIDIA_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: env.MODEL || MODEL,
          messages: [{ role: 'system', content: system(body.context || {}) }, ...messages],
          temperature: 0.4,
          max_tokens: 4000
        }),
        signal: AbortSignal.timeout(60000)
      });
    } catch { return reply(504, { error: 'lento' }); }
    if (!res.ok) return reply(res.status === 429 ? 429 : 502, { error: 'nvidia', status: res.status });

    const data = await res.json().catch(() => null);
    const text = (data?.choices?.[0]?.message?.content || '').replace(/^[\s\S]*<\/think>/, '').trim();
    return text ? reply(200, { text }) : reply(502, { error: 'vuota' });
  }
};
