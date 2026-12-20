// The comment for the public demo page. It gets the totals of two months, never the pasted rows.
// Limits: a few comments per visitor and hour, a daily budget for everybody, and short answers only.
import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { load } from './load.mjs';

const L = load(existsSync(new URL('./Logic.gs', import.meta.url)) ? './Logic.gs' : '../sheets/Logic.gs');
const env = (name, other) => process.env[name]?.trim() || other;
const MODEL = env('MODEL', 'claude-haiku-5-5'), PER_HOUR = Number(env('PER_HOUR', 10)), BUDGET = Number(env('DAILY_BUDGET_USD', 0.1)), ORIGIN = env('ORIGIN', '*');
const PRICE = { in: 0.1 / 1e6, out: 0.5 / 1e6 }; // Claude Haiku 5.5, December 2026
const STORE = env('SPENT_FILE', './spent.json');

/** Asks Claude and checks every number. Returns {text, tries, usd, checked}; checked is false when the plain comment had to be used. */
export async function comment(now, last, settings, client = new Anthropic({ maxRetries: 2, timeout: 30000 })) {
  const facts = L.findFacts(now, last, settings), request = L.commentRequest(facts, now.month, MODEL);
  let usd = 0, wrong = [];
  for (let tries = 1; tries <= 2; tries++) {
    const r = await client.messages.create(request);
    usd += (r.usage.input_tokens + (r.usage.cache_creation_input_tokens || 0) + (r.usage.cache_read_input_tokens || 0)) * PRICE.in + r.usage.output_tokens * PRICE.out;
    if (r.stop_reason !== 'end_turn') break;
    let answer = null;
    try { answer = JSON.parse(r.content.filter((b) => b.type === 'text').map((b) => b.text).join('')); } catch { /* counted as wrong below */ }
    const checked = L.checkComment(answer, facts, now.month);
    if (!checked.wrong.length) return { text: checked.text, tries, usd, checked: true, wrong };
    wrong = wrong.concat(checked.wrong);
    request.messages.push({ role: 'assistant', content: r.content }, { role: 'user', content: `Please correct this:\n${checked.wrong.join('\n')}` });
  }
  return { text: L.plainComment(facts), tries: 2, usd, checked: false, wrong };
}

/** Only numbers and short names get through. */
export function readMonth(m) {
  if (!m || typeof m !== 'object' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(m.month)) throw new Error('month');
  const out = { month: m.month };
  for (const k of ['revenue', 'orders', 'average', 'units', 'refunds', 'refundRate', 'customers', 'newCustomers']) {
    if (!Number.isFinite(m[k]) || Math.abs(m[k]) > 1e10) throw new Error(k);
    out[k] = m[k];
  }
  out.margin = Number.isFinite(m.margin) ? m.margin : null;
  for (const k of ['channels', 'products']) {
    const list = Object.entries(m[k] || {}).filter(([, v]) => Number.isFinite(v)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 40);
    out[k] = Object.fromEntries(list.map(([name, v]) => [name.replace(/[^\p{L}\p{N} .,&'()/+-]/gu, ' ').slice(0, 40), v]));
  }
  return out;
}

export function makeServer(ask = comment, clock = () => Date.now()) {
  const visits = new Map(), kept = new Map();
  let spent = { day: '', usd: 0 };
  try { spent = JSON.parse(readFileSync(STORE, 'utf8')); } catch { /* first start */ }
  return http.createServer(async (req, res) => {
    const say = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return say(204, {});
    if (req.url === '/healthz') return say(200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/comment') return say(404, { error: 'Not found.' });
    let now, last, settings;
    try {
      let text = '';
      for await (const part of req) { text += part; if (text.length > 30000) return say(413, { error: 'This is too much data for the demo.' }); }
      const body = JSON.parse(text);
      [now, last] = [readMonth(body.now), readMonth(body.last)];
      settings = { currency: ['£', '$', '€'].includes(body.currency) ? body.currency : '£', target: Number.isFinite(body.target) && body.target > 0 ? body.target : 0 };
    } catch { return say(400, { error: 'The numbers of the two months could not be read.' }); }
    const key = createHash('sha256').update(JSON.stringify([now, last, settings])).digest('hex');
    if (kept.has(key)) return say(200, kept.get(key));
    const t = clock(), day = new Date(t).toISOString().slice(0, 10), ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
    if (spent.day !== day) spent = { day, usd: 0 };
    if (spent.usd >= BUDGET) return say(429, { error: 'The daily budget of this demo is used up. Below is the comment that works without AI.' });
    const mine = (visits.get(ip) || []).filter((x) => x > t - 3.6e6);
    if (mine.length >= PER_HOUR) return say(429, { error: `The demo writes ${PER_HOUR} comments per visitor and hour. Below is the comment that works without AI.` });
    visits.set(ip, [...mine, t]);
    if (visits.size > 5000) visits.delete(visits.keys().next().value);
    spent.usd += 0.002; // set aside before the call, so that many calls at once stay inside the budget
    try {
      const started = clock(), r = await ask(now, last, settings);
      spent.usd += r.usd - 0.002;
      const answer = { text: r.text, checked: r.checked, seconds: Math.round((clock() - started) / 100) / 10 };
      if (r.checked) { kept.set(key, answer); if (kept.size > 500) kept.delete(kept.keys().next().value); }
      console.log(new Date(t).toISOString(), 'comment', r.checked ? 'ok' : 'plain', `${r.tries} tries`, `$${r.usd.toFixed(5)}`);
      say(200, answer);
    } catch (e) {
      console.error(new Date(t).toISOString(), 'Claude did not answer:', e.status || '', e.name);
      say(503, { error: 'Claude does not answer right now. Below is the comment that works without AI.' });
    }
    try { writeFileSync(STORE, JSON.stringify(spent)); } catch (e) { console.error('The spending could not be saved:', e.message); }
  });
}

if (process.argv[1]?.endsWith('server.mjs')) makeServer().listen(Number(env('PORT', 8000)), '0.0.0.0', () => console.log('ready'));
