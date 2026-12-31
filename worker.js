// Cloudflare Worker: fa da tramite fra DOT e NVIDIA NIM.
// Nel codice non ci sono chiavi. In Cloudflare servono due "Secret":
//   NVIDIA_KEY    la chiave di build.nvidia.com
//   APP_PASSWORD  una password lunga scelta da te (la stessa che scrivi in DOT)
// Facoltative: MODEL (un altro modello), ORIGIN (un altro indirizzo dell'app).

const MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const ORIGIN = 'https://ciccio440.github.io';

const list = (v, max, len) => (Array.isArray(v) ? v : [])
  .filter(x => typeof x === 'string').slice(0, max).map(x => x.slice(0, len));

async function same(a, b) {
  const hash = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}

function system(ctx) {
  return [
    'Sei il coach di DOT, un\'app di calisthenics da fare a casa. Rispondi in italiano, in modo breve e concreto, senza tabelle né markdown.',
    'Non sei un medico: se c\'è dolore forte o che continua, di\' di fermarsi e sentire un professionista.',
    'Non chiedere dati personali.',
    'Attrezzatura: ' + (ctx.gear === 'nulla' ? 'nessuna, solo il corpo.' : 'oggetti di casa (sedia, tavolo, zaino, muro).'),
    'Esercizi disponibili: ' + list(ctx.exercises, 80, 60).join('; ') + '.',
    'Ultimi allenamenti: ' + (list(ctx.recent, 30, 120).join('; ') || 'nessuno') + '.',
    'Se proponi un allenamento, usa solo esercizi disponibili, scritti identici, e chiudi la risposta con una riga:',
    'ALLENAMENTO: nome; nome; nome'
  ].join('\n');
}

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ORIGIN || ORIGIN,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Vary': 'Origin'
    };
    const reply = (status, body) => Response.json(body, { status, headers: cors });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return reply(405, { error: 'metodo' });
    if (!env.NVIDIA_KEY || !env.APP_PASSWORD) return reply(500, { error: 'secret' });
    const sent = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    let password = '';
    try { password = decodeURIComponent(sent); } catch {}
    if (!await same(password, env.APP_PASSWORD)) return reply(401, { error: 'password' });

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 20000) return reply(413, { error: 'troppo' });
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
          max_tokens: 1500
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
