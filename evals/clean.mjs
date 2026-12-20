// Compares what the rules make of the six exports with the right answers.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { STYLES } from './make.mjs';
import { load } from './load.mjs';

const { cleanRows } = load();
const total = { lines: 0, good: 0, 'good read right': 0, bad: 0, 'bad caught': 0, other: 0, 'other skipped': 0 }, files = {}, wrong = [];
for (const style of Object.keys(STYLES)) {
  const { table, truth } = JSON.parse(readFileSync(new URL(`./set/${style}.json`, import.meta.url), 'utf8'));
  const got = cleanRows(table, { dayFirst: true, today: '2026-12-20' });
  const bad = new Set(got.problems.map((p) => p.line)), rows = [...got.rows];
  const f = files[style] = { good: 0, right: 0, bad: 0, caught: 0 };
  for (const [line, want] of Object.entries(truth)) {
    const marked = bad.has(Number(line));
    if (want === 'head') continue;
    total.lines++;
    if (want === 'problem') {
      total.bad++; f.bad++;
      if (marked) { total['bad caught']++; f.caught++; } else wrong.push([style, line, 'not caught']);
    } else if (want === 'skip') {
      total.other++;
      if (!marked) total['other skipped']++;
    } else {
      total.good++; f.good++;
      const r = marked ? null : rows.shift();
      if (r && Object.keys(want).every((k) => r[k] === want[k])) { total['good read right']++; f.right++; } else wrong.push([style, line, want, r]);
    }
  }
  if (rows.length) wrong.push([style, 'too many rows', rows.length]);
}
console.log(total, files, wrong.slice(0, 5));
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
writeFileSync(new URL('./results/clean.json', import.meta.url), JSON.stringify({ total, files }, null, 1));
process.exitCode = wrong.length ? 1 : 0;
