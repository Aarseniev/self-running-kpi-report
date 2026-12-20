import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeExport } from '../evals/make.mjs';
import { load } from '../evals/load.mjs';
import { google } from './google.mjs';

const L = load();
const HEAD = ['Date', 'Order', 'Channel', 'Product', 'Customer', 'Qty', 'Price', 'Discount', 'Cost'];
const OCT = [['05/10/2026', 'A1', 'Online shop', 'Earl Grey', 'a@example.com', '2', '£10.00', '', '4'], ['17/10/2026', 'A2', 'Tea room', 'Teapot', 'b@example.com', '1', '£40.00', '5', '20']];
const NOV = [['03/11/2026', 'B1', 'Online shop', 'Earl Grey', 'a@example.com', '10', '£10.00', '', '4'], ['19/11/2026', 'B2', 'Online shop', 'Teapot', 'c@example.com', '1', '£40.00', '', '20'], ['20/11/2026', 'B1', 'Online shop', 'Earl Grey', 'a@example.com', '-2', '£10.00', '', '4']];
const good = (request) => {
  const facts = request.messages[0].content.split('\n').filter((l) => /^\w+: /.test(l) && !l.startsWith('Month')).map((l) => l.split(': '));
  return { reply: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ sentences: facts.slice(0, 3).map(([id, ...t]) => ({ text: t.join(': '), facts: [id] })) }) }] } };
};
const ready = (o, table = [HEAD, ...OCT, ...NOV]) => { const g = google(o); g.run('setUp'); g.paste(table); return g; };
const cells = (g, tab) => g.sheets[tab].cells.filter(Boolean).flat().filter((x) => x !== undefined && x !== '');

test('numbers and dates in many spellings', () => {
  for (const [t, n] of [['£1,234.50', 1234.5], ['1.234,50 €', 1234.5], ['24,5', 24.5], ['(45.00)', -45], ['45.00-', -45], ['-£3.20', -3.2], ['1,234', 1234], ['GBP 12', 12], ['0', 0]]) assert.equal(L.readNumber(t), n, t);
  for (const t of ['abc', '1,23,4', '12 boxes', '1.2.3', '--5']) assert.ok(Number.isNaN(L.readNumber(t)), t);
  assert.equal(L.readNumber(' '), null);
  for (const t of ['2026-11-03T10:00:00Z', '03/11/2026', '3 Nov 2026', 'Nov 3rd, 2026', '3.11.26', '46329', 'Tue 3 November 2026']) assert.equal(L.readDate(t, true), '2026-11-03', t);
  assert.equal(L.readDate('03/11/2026', false), '2026-03-11');
  for (const t of ['31/02/2026', '13/13/2026', 'tomorrow', '5 Foo 2026', '']) assert.equal(L.readDate(t, true), '', t);
});

test('the rows show whether the day or the month comes first', () => {
  assert.equal(L.isDayFirst(['03/11/2026', '11/25/2026'], true), false);
  assert.equal(L.isDayFirst(['03/11/2026', '25/11/2026'], false), true);
  assert.equal(L.isDayFirst(['03/11/2026'], false), false);
});

test('the test set is read without a mistake', () => {
  const { total } = JSON.parse(readFileSync(new URL('../evals/results/clean.json', import.meta.url)));
  assert.equal(total['good read right'], total.good);
  for (const style of ['till', 'german']) { // also with other dice than in the published measurement
    const { table, truth } = makeExport(style, 900, 60), got = L.cleanRows(table, { dayFirst: true, today: '2026-12-20' });
    assert.equal(got.rows.length, Object.values(truth).filter((v) => typeof v === 'object').length);
  }
});

test('the numbers of a month', () => {
  const { rows } = L.cleanRows([HEAD, ...OCT, ...NOV], {});
  const [oct, nov] = L.allMonths(rows);
  assert.deepEqual([oct.revenue, oct.orders, oct.average, oct.newCustomers], [55, 2, 27.5, 2]);
  assert.deepEqual([nov.revenue, nov.orders, nov.average, nov.refunds, nov.units, nov.customers, nov.newCustomers], [120, 2, 70, 20, 11, 2, 1]);
  assert.equal(L.percent(nov.refundRate), '14.3%');
  assert.equal(L.percent(nov.margin), L.percent((120 - 32 - 20) / 120));
  assert.deepEqual(L.allMonths([rows[0], { ...rows[0], date: '2026-12-01' }]).map((m) => m.revenue), [20, 0, 20]);
  assert.deepEqual(L.allMonths([]), []);
});

test('a comment with a wrong number, direction or source is refused', () => {
  const { rows } = L.cleanRows([HEAD, ...OCT, ...NOV], {}), [a, b] = L.allMonths(rows), facts = L.findFacts(b, a, { currency: '£', target: 100 });
  const say = (text, ids) => L.checkComment({ sentences: [{ text, facts: ids }, { text: 'Orders stayed at 2.', facts: ['revenue', 'orders', 'customers'] }] }, facts, '2026-11').wrong.length;
  assert.equal(facts[0].text, 'Revenue was £120, up 118.2% from £55.');
  assert.equal(say('Revenue rose to £120 in November 2026.', ['revenue']), 0);
  assert.equal(say('Revenue rose to £130.', ['revenue']), 1);
  assert.equal(say('Revenue fell to £120.', ['revenue']), 1);
  assert.equal(say('Revenue rose to £120.', ['weather']), 1);
  assert.ok(L.checkComment(null, facts, '2026-11').wrong.length);
});

test('set up twice makes one trigger and keeps the settings', () => {
  const g = google();
  g.run('onOpen'); g.run('setUp');
  assert.equal(g.menu.length, 4);
  g.sheets.Settings.cells[5][1] = 9; g.run('setUp');
  assert.deepEqual(g.triggers.map((t) => t.hour), [9]);
});

test('update: report, months, problems and three charts', () => {
  const g = ready({ key: 'k', claude: good }, [HEAD, ...OCT, ...NOV, ['tbc', 'B9', '', '', '', '1', '5']]);
  g.run('updateReport');
  assert.ok(cells(g, 'Report').includes('Quillbrook Tea: November 2026'));
  assert.ok(cells(g, 'Report').includes('£120'));
  assert.ok(cells(g, 'Report').some((x) => String(x).startsWith('Revenue was £120, up 118.2%')));
  assert.equal(g.sheets.Report.charts.length, 3);
  assert.deepEqual(g.sheets.Report.charts.map((c) => c.ranges[1].getValues()[0][0]), ['Revenue', 'This month', 'This month']);
  assert.deepEqual(g.sheets.Problems.cells[1].slice(0, 2), [7, 'This is not a date']);
  assert.equal(g.sheets.Months.cells.length, 3);
  assert.match(g.toasts.at(-1), /1 line could not be used/);
  g.run('updateReport');
  assert.equal(g.requests.length, 1, 'the same numbers are not paid for twice');
  assert.equal(g.sheets.Report.charts.length, 3);
});

test('nothing pasted, or the wrong table: a clear message and nothing is changed', () => {
  const g = ready({}, []);
  g.run('updateReport');
  assert.match(g.toasts.at(-1), /no usable lines/);
  g.paste([['Name', 'Phone'], ['x', '1']]); g.run('updateReport');
  assert.match(g.toasts.at(-1), /columns are missing.*date/);
  g.run('lockMonth');
  assert.match(g.toasts.at(-1), /no month to lock/);
});

test('a locked month does not change any more', () => {
  const g = ready();
  g.answers = 'NO'; assert.equal(g.run('lockMonth'), false);
  g.answers = 'YES'; assert.equal(g.run('lockMonth'), true);
  assert.equal(g.sheets.Archive.cells.length, 6);
  assert.equal(g.run('lockMonth'), false);
  assert.equal(g.sheets.Archive.cells.length, 6);
  g.now = '2026-12-03T07:10:00Z';
  g.paste([HEAD, ...OCT.slice(1), ...NOV, ['21/11/2026', 'B7', 'Online shop', 'Earl Grey', '', '100', '£10.00', '', '4'], ['02/12/2026', 'C1', 'Tea room', 'Earl Grey', '', '1', '£10.00', '', '4']]);
  g.run('updateReport');
  assert.deepEqual(g.sheets.Months.cells.slice(1).map((l) => [l[0], l[1], l[2]]), [['October 2026', 'yes', 55], ['November 2026', 'yes', 120], ['December 2026', '', 10]]);
  assert.deepEqual(g.sheets.Problems.cells.slice(1).map((l) => l[1]), ['The month is locked and this line is new']);
});

test('the first of the month: sent once with a PDF, then locked', () => {
  const g = ready({ key: 'k', claude: good });
  g.run('everyMorning'); g.now = '2026-12-02T07:10:00Z'; g.run('everyMorning');
  assert.equal(g.mails.length, 1);
  assert.equal(g.mails[0].to, 'owner@example.com');
  assert.equal(g.mails[0].attachments[0].name, 'Quillbrook Tea, November 2026.pdf');
  assert.equal(g.sheets.Archive.cells.length, 6);
  g.now = '2027-01-01T07:10:00Z'; g.paste([HEAD, ...NOV, ['02/12/2026', 'C1', 'Tea room', 'Earl Grey', '', '1', '£10.00', '', '4']]); g.run('everyMorning');
  assert.match(g.mails[1].subject, /December 2026/);
});

test('with unreadable lines the report goes out, says so and stays open', () => {
  const g = ready({}, [HEAD, ...NOV, ['', 'B9', '', '', '', '1', '5']]);
  g.run('everyMorning');
  assert.match(g.mails[0].body, /1 line of the export could not be used/);
  assert.equal(g.sheets.Archive.cells.length, 1);
});

test('no numbers for the month: a reminder on three days, and the report as soon as they are there', () => {
  const g = ready({ now: '2026-12-01T07:10:00Z' }, [HEAD, ...OCT]);
  for (let d = 1; d <= 9; d++) { g.now = `2026-12-0${d}T07:10:00Z`; g.run('everyMorning'); }
  assert.deepEqual(g.mails.map((m) => m.subject), Array(3).fill('The report for November 2026 is waiting'));
  g.paste([HEAD, ...OCT, ...NOV]); g.run('everyMorning');
  assert.match(g.mails.at(-1).subject, /^Report: /);
});

test('Claude is down, refuses or invents numbers: the plain comment is used', () => {
  const invent = () => ({ reply: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ sentences: [{ text: 'Revenue was £999.', facts: ['revenue'] }, { text: 'Orders grew by 70%.', facts: ['orders'] }] }) }] } });
  for (const [claude, calls] of [[() => ({ code: 529 }), 3], [() => ({ code: 0 }), 3], [() => ({ code: 401 }), 1], [invent, 2], [() => ({ reply: { stop_reason: 'refusal', content: [] } }), 1]]) {
    const g = ready({ key: 'k', claude });
    g.run('everyMorning');
    assert.equal(g.requests.filter((u) => u.includes('anthropic')).length, calls);
    assert.match(g.mails[0].body, /^Revenue was £120, up 118.2% from £55\./);
    assert.equal(g.warnings.length, 1);
  }
});

test('no PDF or no mail: the owner hears about it and the report is tried again', () => {
  const g = ready(); g.pdf = 500;
  assert.throws(() => g.run('everyMorning'), /did not make the PDF/);
  assert.equal(g.mails[0].subject, 'The KPI report has a problem');
  assert.equal(g.sheets.Archive.cells.length, 1);
  g.pdf = 200; g.now = '2026-12-02T07:10:00Z'; g.run('everyMorning');
  assert.match(g.mails[1].subject, /^Report: /);
  const h = ready(); h.busy = true;
  assert.throws(() => h.run('updateReport'), /right now/);
});

test('the page uses the same rules as the spreadsheet', () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r/g, '');
  assert.equal(read('../site/logic.js'), read('../sheets/Logic.gs'));
});

test('the page offers the same workbook that was tested', () => {
  assert.ok(readFileSync(new URL('../excel/KPI-Report.xlsm', import.meta.url)).equals(readFileSync(new URL('../site/assets/KPI-Report.xlsm', import.meta.url))));
});
