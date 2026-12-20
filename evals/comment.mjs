// Asks Claude for the comment on 40 made-up pairs of months and counts how often every number was right. Costs about one cent.
import { writeFileSync } from 'node:fs';
import { comment } from '../demo/server.mjs';
import { dice, makeExport } from './make.mjs';
import { load } from './load.mjs';

const L = load(), jobs = [];
for (let i = 0; i < 40; i++) {
  const x = dice(700 + i), style = ['webshop', 'american', 'german', 'books'][i % 4];
  const a = makeExport(style, 700 + i, x.int(30, 160), ['2026-10']).table, b = makeExport(style, 800 + i, x.int(30, 160), ['2026-11']).table;
  const rows = [a, b].flatMap((t) => L.cleanRows(t, { dayFirst: true }).rows), [last, now] = L.allMonths(rows);
  jobs.push({ now, last, settings: { currency: '£$€'[i % 3], target: i % 2 ? x.int(5, 40) * 1000 : 0 } });
}
const out = [];
await Promise.all([0, 1, 2, 3].map(async () => { // four at a time
  for (let j; (j = jobs.shift());) {
    const started = Date.now(), r = await comment(j.now, j.last, j.settings);
    out.push({ ...r, seconds: (Date.now() - started) / 1000 });
  }
}));
const sorted = out.map((r) => r.seconds).sort((a, b) => a - b);
const total = { comments: out.length, 'right at the first try': out.filter((r) => r.checked && r.tries === 1).length, 'right after a correction': out.filter((r) => r.checked && r.tries === 2).length, 'plain comment used': out.filter((r) => !r.checked).length, 'median seconds': sorted[sorted.length >> 1], 'longest seconds': sorted.at(-1), 'average usd': out.reduce((a, r) => a + r.usd, 0) / out.length };
console.log(total);
for (const r of out) if (r.wrong.length) console.log(r.checked, r.wrong);
for (const r of out.slice(0, 8)) console.log('-', r.text);
writeFileSync(new URL('./results/comment.json', import.meta.url), JSON.stringify({ total, comments: out }, null, 1));
