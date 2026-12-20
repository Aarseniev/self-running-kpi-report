// The page uses the same rules as the spreadsheet: logic.js is a copy of sheets/Logic.gs.
import sentences from './comment.js';
import samples from './samples.js';

const API = 'https://larkmoor-demo.denmarkeast.cloudapp.azure.com/kpi-report/comment';
const $ = (s) => document.querySelector(s);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const channels = { web: 'Online shop', website: 'Online shop' };

/** Pasted text to cells. Tabs, commas or semicolons, with or without quotes. */
function cells(text) {
  const head = text.split('\n').slice(0, 8).join('\n');
  const sep = ['\t', ';', ','].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const out = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === sep) { out.at(-1).push(cell); cell = ''; } else if (c === '\n') { out.at(-1).push(cell); out.push([]); cell = ''; } else if (c !== '\r') cell += c;
  }
  out.at(-1).push(cell);
  const width = Math.max(...out.map((r) => r.length));
  return out.map((r) => r.concat(Array(width - r.length).fill('')));
}

function calculate(text, settings, archive = []) {
  const clean = cleanRows(cells(text), { dayFirst: true, today, archive, channels });
  const months = allMonths(archive.concat(clean.rows)), done = months.filter((m) => m.month < today.slice(0, 7));
  const month = (done.at(-1) || months.at(-1) || {}).month, i = months.findIndex((m) => m.month === month);
  const r = { clean, months, month, now: months[i], last: months[i - 1], settings };
  if (r.now) { r.facts = findFacts(r.now, r.last, settings); r.comment = plainComment(r.facts); }
  return r;
}

const tip = $('#tip');
function hint(node, text) {
  const show = (e) => {
    tip.textContent = text; tip.hidden = false;
    const b = node.getBoundingClientRect(), x = e.clientX || b.left + b.width / 2, y = e.clientY || b.top;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 14)}px`;
  };
  node.addEventListener('pointermove', show); node.addEventListener('pointerleave', () => { tip.hidden = true; });
  return node;
}

/** The same report as in the spreadsheet. short: only the part for the opening. */
function draw(box, r, company, short) {
  const { now: a, last: b, settings: s } = r, cash = (n, d) => money(n, s.currency, d);
  const way = (x, y) => (!b || !y ? '' : x === y ? 'no change' : `${x > y ? '▲' : '▼'} ${percent(Math.abs(x / y - 1))}`);
  const points = (x, y) => (!b || x === null || y === null ? '' : `${x >= y ? '▲' : '▼'} ${Math.abs((x - y) * 100).toFixed(1)} points`);
  const count = (n) => money(n, '');
  const tiles = [
    ['Revenue', cash(a.revenue), b && way(a.revenue, b.revenue)], ['Orders', count(a.orders), b && way(a.orders, b.orders)], ['Average order', cash(a.average, 2), b && way(a.average, b.average)],
    ['Target reached', s.target ? percent(a.revenue / s.target, 0) : 'no target', s.target ? `of ${cash(s.target)}` : ''], ['Refunds', percent(a.refundRate), b && points(a.refundRate, b.refundRate)],
    ['Gross margin', a.margin === null ? 'no costs' : percent(a.margin), b && points(a.margin, b.margin)], ['New customers', a.customers ? count(a.newCustomers) : 'not given', a.customers ? `of ${count(a.customers)}` : ''], ['Pieces sold', count(a.units), b && way(a.units, b.units)],
  ];
  const year = r.months.filter((m) => m.month <= r.month).slice(-13), top = Math.max(1, ...year.map((m) => m.revenue));
  const columns = el('div', { className: 'columns', role: 'img', ariaLabel: `Revenue by month: ${year.map((m) => `${monthName(m.month)} ${cash(m.revenue)}`).join(', ')}` }, ...year.map((m, i) => {
    const bar = el('i'); bar.style.height = `${Math.max(0, m.revenue / top) * 100}%`;
    return hint(el('div', {}, el('span', { textContent: year.length < 7 || i === year.length - 1 ? cash(m.revenue) : '' }), el('div', {}, bar), el('small', { textContent: monthName(m.month).slice(0, 3) })), `${monthName(m.month)}: ${cash(m.revenue)}, ${count(m.orders)} orders`);
  }));
  const parts = (key, max) => {
    const names = [...new Set(Object.keys(a[key]).concat(b ? Object.keys(b[key]) : []))], list = names.map((n) => [n, a[key][n] || 0, b ? b[key][n] || 0 : 0]).sort((x, y) => y[1] - x[1]).slice(0, max);
    const most = Math.max(1, ...list.flatMap((x) => [x[1], x[2]]));
    return el('div', { className: 'parts' }, ...list.map(([n, x, y]) => {
      const bars = el('div', { className: 'pair' }, ...(b ? [x, y] : [x]).map((v, i) => { const t = el('i', { className: i ? 'old' : '' }); t.style.width = `${Math.max(0, v / most) * 100}%`; return t; }));
      return hint(el('div', {}, el('span', { textContent: n }), bars, el('b', { textContent: cash(x) })), `${n}: ${cash(x)}${b ? `, the month before ${cash(y)}` : ''}`);
    }));
  };
  const legend = () => (b ? el('p', { className: 'legend' }, el('i'), 'This month', el('i', { className: 'old' }), 'The month before') : '');
  box.replaceChildren(
    el('h3', { textContent: `${company}: ${monthName(r.month)}` }), el('p', { className: 'says', textContent: r.comment }),
    el('div', { className: 'tiles' }, ...tiles.slice(0, short ? 4 : 8).map(([n, v, d]) => el('div', {}, el('span', { textContent: n }), el('b', { textContent: v }), el('small', { textContent: d || '' })))),
    el('div', { className: 'charts' }, el('div', {}, el('h4', { textContent: 'Revenue by month' }), columns), el('div', {}, el('h4', { textContent: 'Revenue by channel' }), legend(), parts('channels', 6))),
    ...(short ? [] : [el('div', {}, el('h4', { textContent: 'Revenue by product' }), legend(), parts('products', 8))]));
}

// The opening: the pasted rows behind, the finished report in front.
{
  const r = calculate(samples.webshop.text, samples.webshop), bad = new Set(r.clean.problems.map((p) => p.line));
  draw($('#hero-report'), r, 'Quillbrook Tea', true);
  const lines = samples.webshop.text.split('\n'), shown = [...bad].slice(0, 12).flatMap((n) => [n - 2, n - 1, n, n + 1, n + 2]).filter((n, i, l) => n > 1 && l.indexOf(n) === i);
  $('#wall').append(...shown.slice(0, 46).map((n) => el(bad.has(n) ? 'mark' : 'span', { textContent: bad.has(n) ? `${lines[n - 1]}\n` : `${lines[n - 1]}   ${lines[n + 60] || ''}   ${lines[n + 150] || ''}\n` })));
}

// The demo.
const raw = $('#raw'), said = $('#said');
let r, archive = [], own = false, busy = false, lockedMonth = '';
const settings = () => ({ currency: $('#currency').value, target: Math.max(0, readNumber($('#target').value) || 0) });
function update() {
  r = calculate(raw.value, settings(), archive);
  const { rows, problems, known, missing, skipped } = r.clean, ok = !!r.now && !missing.length;
  $('#report').classList.toggle('empty', !ok);
  if (ok) draw($('#report'), r, own ? 'Your report' : 'Quillbrook Tea');
  else $('#report').replaceChildren(el('p', { textContent: missing.length ? `These columns are missing: ${missing.join(', ')}. In your spreadsheet the old report would stay as it is.` : 'There are no usable lines yet.' }));
  const used = rows.length + known;
  $('#status').textContent = missing.length ? '' : `${money(used, '')} ${used === 1 ? 'line' : 'lines'} used. ${problems.length} not used. ${skipped} empty or total.`;
  $('#bad').replaceChildren(...problems.slice(0, 200).map((p) => el('tr', {}, el('td', { textContent: p.line }), el('td', { textContent: p.why }), el('td', { textContent: p.text }))));
  $('.bad').hidden = !problems.length;
  $('#bad-title').textContent = problems.length === 1 ? 'One line needs a look' : `${problems.length} lines need a look`;
  for (const b of ['#lock', '#print']) $(b).disabled = !ok;
  $('#ask').disabled = !ok || !r.last || busy;
  $('#lock').textContent = lockedMonth ? `Unlock ${monthName(lockedMonth)}` : 'Lock the month';
}
function pick(key) {
  const s = samples[key];
  own = false; archive = []; lockedMonth = ''; raw.value = s.text; raw.scrollTop = raw.scrollLeft = 0; $('#currency').value = s.currency; $('#target').value = s.target; said.textContent = '';
  document.querySelectorAll('#picks button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.key === key));
  update();
}
$('#picks').append(...Object.entries(samples).map(([key, s]) => { const b = el('button', { type: 'button', textContent: s.name }); b.dataset.key = key; b.onclick = () => pick(key); return b; }),
  (() => { const b = el('button', { type: 'button', textContent: 'Your own rows' }); b.dataset.key = 'own'; b.onclick = () => { pick('webshop'); own = true; raw.value = ''; $('#target').value = 0; document.querySelectorAll('#picks button').forEach((x) => x.setAttribute('aria-pressed', x === b)); update(); said.textContent = 'Paste rows with the columns date, order, quantity and price. Channel, product, customer, discount and cost are optional.'; raw.focus(); }; return b; })());
let wait;
raw.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { if (raw.value.length > 2e6) { said.textContent = 'This is too much for the demo. Please paste a part of it.'; return; } update(); }, 250); });
$('#currency').addEventListener('change', update); $('#target').addEventListener('input', update);

$('#lock').onclick = () => {
  if (lockedMonth) { lockedMonth = ''; archive = []; update(); said.textContent = 'Unlocked. The report follows the raw data again.'; return; }
  lockedMonth = r.month; archive = archive.concat(r.clean.rows.filter((x) => x.date.slice(0, 7) <= r.month)); update();
  said.textContent = `${monthName(lockedMonth)} is locked. Change or delete rows of that month on the left: the numbers stay.`;
};
$('#print').onclick = () => { document.body.classList.add('printing'); print(); document.body.classList.remove('printing'); };
$('#ask').onclick = async () => {
  busy = true; $('#ask').disabled = true; said.textContent = 'Claude reads the totals of two months…';
  const asked = r;
  try {
    const answer = await fetch(API, { method: 'POST', body: JSON.stringify({ now: asked.now, last: asked.last, ...settings() }), signal: AbortSignal.timeout(70000) });
    const reply = await answer.json();
    if (!answer.ok) said.textContent = `${reply.error.replace('Below is the comment', 'The report keeps the comment')}`;
    else if (asked !== r) said.textContent = 'The rows changed in the meantime. Please ask again.';
    else { r.comment = reply.text; $('#report .says').textContent = reply.text; said.textContent = reply.checked ? `Written by Claude in ${reply.seconds} seconds. Every number was checked.` : 'The comment had wrong numbers twice, so the ready-made sentences are used.'; }
  } catch { said.textContent = 'The demo server does not answer. The report keeps the comment that works without AI.'; }
  busy = false; $('#ask').disabled = !r.now || !r.last;
};
pick('webshop');

// A locked month and a changed order.
{
  const s = samples.webshop, before = calculate(s.text, s), month = before.month, big = before.clean.rows.find((x) => x.date.slice(0, 7) === month && x.product === 'Earl Grey 100 g' && x.quantity > 0);
  const units = $('#units'), at = (q) => monthNumbers(before.clean.rows.map((x) => (x === big ? { ...x, quantity: q, revenue: q * x.price - x.discount } : x)), month, new Set()).revenue;
  $('#units-was').textContent = big.quantity;
  const show = () => { $('#units-now').textContent = units.value; $('#open').textContent = money(at(Number(units.value)), s.currency); $('#kept').textContent = money(before.now.revenue, s.currency); };
  units.addEventListener('input', show); show();
}

// The number check.
{
  const s = samples.webshop, r0 = calculate(s.text, s), text = Object.fromEntries(r0.facts.map((f) => [f.id, f.text]));
  $('#check').append(...sentences.map((x, i) => {
    const area = el('textarea', { id: `s${i}`, rows: 2, value: x.text, spellcheck: false }), verdict = el('p', { className: 'verdict' });
    verdict.setAttribute('role', 'status');
    const look = () => {
      const dummy = { text: 'Revenue was mentioned.', facts: ['revenue'] };
      const wrong = checkComment({ sentences: [{ text: area.value, facts: x.facts }, dummy] }, r0.facts, r0.month).wrong;
      verdict.textContent = wrong.length ? (/^The direction/.test(wrong[0]) ? 'Stopped: the direction is wrong' : `Stopped: ${wrong[0].split(' is not in the facts')[0]} is not in the facts`) : 'Fits the facts';
      verdict.classList.toggle('no', !!wrong.length);
    };
    area.addEventListener('input', look); look();
    return el('div', {}, el('div', {}, el('label', { htmlFor: area.id, textContent: `Sentence ${i + 1}` }), area, verdict), el('p', { className: 'fact' }, el('span', { textContent: x.facts.length > 1 ? 'The facts behind it' : 'The fact behind it' }), x.facts.map((f) => text[f]).join(' ')));
  }));
}
