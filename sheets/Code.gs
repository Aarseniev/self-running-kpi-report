/**
 * Connects the rules in Logic.gs with Google Sheets, Gmail and Claude.
 * The menu "KPI report" appears when the spreadsheet is opened.
 */

const TAB = { raw: 'Raw data', report: 'Report', months: 'Months', problems: 'Problems', archive: 'Archive', settings: 'Settings' };
const ARCHIVE = ['date', 'order', 'channel', 'product', 'customer', 'quantity', 'price', 'discount', 'cost', 'revenue'];
const SETTINGS = [
  ['Company', 'Quillbrook Tea', 'Shown on top of the report'],
  ['Send the report to', '', 'E-mail addresses, separated by commas. Empty: the owner of this spreadsheet'],
  ['Currency sign', '£', ''],
  ['Revenue target per month', 12000, '0: no target'],
  ['Hour of the morning check', 7, '0 to 23. Run "Set up" again after a change'],
  ['In 03/11, the day comes first', 'yes', 'Only used when the pasted dates do not show it themselves'],
  ['Lock the month after sending', 'yes', 'Only happens when every line could be read'],
  ['Same channel, other name', 'web = Online shop, website = Online shop', 'name in the export = name in the report'],
  ['Claude model', 'claude-haiku-5-5', 'The key is not stored here, see the guide'],
];
const INK = '#191919', GREY = '#666666', LINE = '#dddddd', BLUE = '#257de0', PALE = '#b8c4d0';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('KPI report')
    .addItem('Update the report', 'updateReport').addItem('Lock the month', 'lockMonth').addItem('Send the report now', 'sendNow')
    .addSeparator().addItem('Set up', 'setUp').addToUi();
}

/** Makes missing tabs and the morning check. Safe to run again: it never clears a tab that exists. */
function setUp() {
  const book = SpreadsheetApp.getActive();
  for (const name of Object.values(TAB)) if (!book.getSheetByName(name)) book.insertSheet(name);
  const settings = book.getSheetByName(TAB.settings);
  if (!settings.getLastRow()) {
    settings.getRange(1, 1, SETTINGS.length + 1, 3).setValues([['Setting', 'Value', 'What it does']].concat(SETTINGS));
    settings.getRange('A1:C1').setFontWeight('bold');
    settings.setColumnWidth(1, 240).setColumnWidth(2, 320).setColumnWidth(3, 460);
  }
  const raw = book.getSheetByName(TAB.raw);
  raw.getRange(1, 1, raw.getMaxRows(), raw.getMaxColumns()).setNumberFormat('@'); // as text, so Google does not turn 03/11 into 11 March
  const archive = book.getSheetByName(TAB.archive);
  if (!archive.getLastRow()) archive.getRange(1, 1, 1, ARCHIVE.length).setValues([ARCHIVE]).setFontWeight('bold');
  if (!archive.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) archive.protect().setDescription('Locked months').setWarningOnly(true);
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'everyMorning').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('everyMorning').timeBased().everyDays(1).atHour(readSettings().hour).inTimezone(book.getSpreadsheetTimeZone()).create();
  book.toast('Paste your export into "Raw data", then choose "Update the report".', 'Ready', 10);
}

function readSettings() {
  const book = SpreadsheetApp.getActive(), sheet = book.getSheetByName(TAB.settings);
  const given = {};
  if (sheet && sheet.getLastRow()) for (const [name, value] of sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues()) given[squash(name)] = value;
  const get = (i) => (given[SETTINGS[i][0]] === undefined || (given[SETTINGS[i][0]] === '' && i !== 1) ? SETTINGS[i][1] : given[SETTINGS[i][0]]);
  const yes = (v) => v === true || /^(yes|y|true|1)$/i.test(squash(v));
  const owner = book.getOwner() ? book.getOwner().getEmail() : Session.getEffectiveUser().getEmail();
  const channels = {};
  for (const pair of String(get(7)).split(',')) { const [from, to] = pair.split('=').map(squash); if (from && to) channels[from.toLowerCase()] = to; }
  return {
    company: squash(get(0)), to: squash(get(1)) || owner, owner, currency: squash(get(2)), target: readNumber(get(3)) || 0,
    hour: Math.min(23, Math.max(0, Math.floor(readNumber(get(4))) || 0)), dayFirst: yes(get(5)), lock: yes(get(6)), channels, model: squash(get(8)),
  };
}

/** The pasted cells as texts. A real date becomes 2026-11-03. */
function readRaw(book) {
  const sheet = book.getSheetByName(TAB.raw);
  if (!sheet || !sheet.getLastRow()) return [];
  const zone = book.getSpreadsheetTimeZone();
  return sheet.getDataRange().getValues().map((line) => line.map((v) => (v instanceof Date ? Utilities.formatDate(v, zone, 'yyyy-MM-dd') : v)));
}

function readArchive(book) {
  const sheet = book.getSheetByName(TAB.archive);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, ARCHIVE.length).getValues().map((line) => {
    const row = {};
    ARCHIVE.forEach((k, i) => { row[k] = line[i] instanceof Date ? Utilities.formatDate(line[i], book.getSpreadsheetTimeZone(), 'yyyy-MM-dd') : line[i]; });
    for (const k of ['order', 'channel', 'product', 'customer']) row[k] = String(row[k]);
    row.cost = row.cost === '' ? null : row.cost;
    return row;
  });
}

/** Reads everything and calculates it. month: the month of the report. */
function calculate(wanted) {
  const book = SpreadsheetApp.getActive(), settings = readSettings();
  const today = Utilities.formatDate(new Date(), book.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const archive = readArchive(book), raw = readRaw(book);
  const clean = raw.length ? cleanRows(raw, { dayFirst: settings.dayFirst, channels: settings.channels, today, archive }) : { rows: [], problems: [], skipped: 0, known: 0, missing: [] };
  const months = allMonths(archive.concat(clean.rows));
  const finished = months.filter((m) => m.month < today.slice(0, 7));
  const month = wanted || (finished.length ? finished[finished.length - 1].month : months.length ? months[months.length - 1].month : '');
  const at = months.findIndex((m) => m.month === month);
  return { book, settings, today, clean, archive, months, month, now: months[at], last: months[at - 1], locked: new Set(archive.map((r) => r.date.slice(0, 7))) };
}

/** Menu: Update the report. */
function updateReport() {
  return alone(() => {
    const r = calculate();
    if (r.clean.missing.length) { tell(r.book, `These columns are missing in "Raw data": ${r.clean.missing.join(', ')}. Nothing was changed.`); return null; }
    if (!r.now) { tell(r.book, 'There are no usable lines yet. Paste your export into "Raw data".'); writeProblems(r); return null; }
    writeAll(r);
    const n = r.clean.problems.length;
    tell(r.book, `${monthName(r.month)} is ready. ${n ? `${n} ${n === 1 ? 'line' : 'lines'} could not be used, see "Problems".` : 'Every line could be used.'}`);
    return r;
  });
}

function writeAll(r) {
  r.facts = findFacts(r.now, r.last, r.settings);
  r.comment = getComment(r);
  writeProblems(r);
  writeMonths(r);
  writeReport(r);
  SpreadsheetApp.flush();
}

/** Menu: Lock the month. Copies its clean rows to the archive. Later changes in "Raw data" do not touch it any more. */
function lockMonth() {
  return alone(() => {
    const r = calculate(), ui = SpreadsheetApp.getUi();
    if (!r.now) { tell(r.book, 'There is no month to lock yet.'); return false; }
    if (r.locked.has(r.month)) { tell(r.book, `${monthName(r.month)} is already locked.`); return false; }
    const n = r.clean.problems.length;
    const ask = `Lock ${monthName(r.month)} with a revenue of ${money(r.now.revenue, r.settings.currency)}?${n ? ` ${n} lines could not be used, see "Problems".` : ''}`;
    if (ui.alert('Lock the month', ask, ui.ButtonSet.YES_NO) !== ui.Button.YES) return false;
    archiveMonth(r);
    writeMonths(calculate(r.month));
    tell(r.book, `${monthName(r.month)} is locked.`);
    return true;
  });
}

function archiveMonth(r) {
  if (r.locked.has(r.month)) return;
  // Earlier months that were never locked go with it, so that a locked month never has an open one before it.
  const rows = r.clean.rows.filter((x) => x.date.slice(0, 7) <= r.month);
  const sheet = r.book.getSheetByName(TAB.archive);
  const place = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, ARCHIVE.length);
  place.setNumberFormats(rows.map(() => ARCHIVE.map((k) => (['quantity', 'price', 'discount', 'cost', 'revenue'].includes(k) ? 'General' : '@'))));
  place.setValues(rows.map((x) => ARCHIVE.map((k) => (x[k] === null ? '' : x[k]))));
  SpreadsheetApp.flush();
}

/** Menu: Send the report now. Also works when the report was sent before. */
function sendNow() {
  const r = updateReport();
  if (!r) return;
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Send the report', `Send the report for ${monthName(r.month)} to ${r.settings.to}?`, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  send(r);
  tell(r.book, `Sent to ${r.settings.to}.`);
}

/** Runs every morning. Sends the report of the last month once, as soon as its numbers are there. */
function everyMorning() {
  const memory = PropertiesService.getDocumentProperties();
  const book = SpreadsheetApp.getActive();
  try {
    alone(() => {
      const today = Utilities.formatDate(new Date(), book.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
      const month = nextMonth(today.slice(0, 7), -1);
      if (memory.getProperty('sent') === month) return;
      const r = calculate(month);
      if (!r.now || !r.now.orders) {
        const why = r.clean.missing.length ? `these columns are missing in "Raw data": ${r.clean.missing.join(', ')}` : `there are no sales of ${monthName(month)} in "Raw data"`;
        if ([1, 3, 7].includes(Number(today.slice(8)))) mail(r.settings.owner, `The report for ${monthName(month)} is waiting`, `The report was not made, because ${why}.\n\nPaste the export and the report goes out the next morning.\n\n${book.getUrl()}`);
        return;
      }
      writeAll(r);
      send(r);
      memory.setProperty('sent', month);
      if (r.settings.lock && !r.clean.problems.length) { archiveMonth(r); writeMonths(calculate(month)); }
    });
  } catch (e) {
    mail(readSettings().owner, 'The KPI report has a problem', `The report could not be made this morning. It is tried again tomorrow.\n\n${e.message}\n\n${book.getUrl()}`);
    throw e;
  }
}

function send(r) {
  const n = r.clean.problems.length, name = `${r.settings.company}, ${monthName(r.month)}`;
  const text = `${r.comment}\n\n${n ? `${n} ${n === 1 ? 'line' : 'lines'} of the export could not be used. They are listed in the tab "Problems".\n\n` : ''}The report is attached. The spreadsheet: ${r.book.getUrl()}`;
  mail(r.settings.to, `Report: ${name}`, text, [makePdf(r.book).setName(`${name}.pdf`)]);
}

function mail(to, subject, body, attachments) {
  MailApp.sendEmail(Object.assign({ to, subject, body }, attachments ? { attachments } : {}));
}

/** The tab "Report" as a PDF with one page. */
function makePdf(book) {
  const sheet = book.getSheetByName(TAB.report);
  const options = 'format=pdf&size=A4&portrait=true&scale=4&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.4&bottom_margin=0.4&left_margin=0.4&right_margin=0.4';
  const url = `https://docs.google.com/spreadsheets/d/${book.getId()}/export?${options}&gid=${sheet.getSheetId()}`;
  const answer = fetchAgain(url, { headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` } });
  const blob = answer.getBlob();
  if (answer.getResponseCode() !== 200 || blob.getContentType() !== 'application/pdf') throw new Error(`Google did not make the PDF (${answer.getResponseCode()}).`);
  return blob;
}

/** Asks up to three times when the other side is busy. */
function fetchAgain(url, options) {
  for (let turn = 1; ; turn++) {
    let answer = null, broken = null;
    try { answer = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options)); } catch (e) { broken = e; }
    const code = answer ? answer.getResponseCode() : 0;
    if (answer && code !== 429 && code < 500) return answer;
    if (turn === 3) { if (broken) throw broken; return answer; }
    Utilities.sleep(turn * 4000);
  }
}

/** The comment for this month. The same numbers are never paid for twice. */
function getComment(r) {
  const key = PropertiesService.getScriptProperties().getProperty('CLAUDE_KEY');
  if (!key || r.facts.length < 2) return plainComment(r.facts);
  const memory = PropertiesService.getDocumentProperties();
  const mark = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([r.month, r.settings.model, r.facts]), Utilities.Charset.UTF_8));
  const kept = JSON.parse(memory.getProperty('comment') || '{}');
  if (kept.mark === mark) return kept.text;
  try {
    const request = commentRequest(r.facts, r.month, r.settings.model);
    for (let turn = 1; turn <= 2; turn++) {
      const answer = fetchAgain('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(request) });
      if (answer.getResponseCode() !== 200) throw new Error(`Claude answered with ${answer.getResponseCode()}`);
      const reply = JSON.parse(answer.getContentText());
      if (reply.stop_reason !== 'end_turn') throw new Error(`Claude stopped early: ${reply.stop_reason}`);
      const text = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const checked = checkComment(JSON.parse(text), r.facts, r.month);
      if (!checked.wrong.length) { memory.setProperty('comment', JSON.stringify({ mark, text: checked.text })); return checked.text; }
      request.messages.push({ role: 'assistant', content: reply.content }, { role: 'user', content: `Please correct this:\n${checked.wrong.join('\n')}` });
    }
    console.warn('The comment had wrong numbers twice. The plain comment is used.');
  } catch (e) {
    console.warn(`No comment from Claude: ${e.message}`);
  }
  return plainComment(r.facts);
}

/** Only one run at a time: the menu and the morning check must not write into each other. */
function alone(work) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error('The report is being updated right now. Please try again in a minute.');
  try { return work(); } finally { lock.releaseLock(); }
}

function tell(book, text) { book.toast(text, 'KPI report', 10); }

function replace(sheet, table) {
  sheet.clearContents();
  if (table.length) sheet.getRange(1, 1, table.length, table[0].length).setValues(table);
  sheet.getRange(1, 1, 1, table[0].length).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

function writeProblems(r) {
  const c = r.clean;
  replace(r.book.getSheetByName(TAB.problems), [['Line in "Raw data"', 'Why it was not used', 'The line']].concat(c.problems.map((p) => [p.line, p.why, `'${p.text}`])));
}

function writeMonths(r) {
  const s = r.settings, sheet = r.book.getSheetByName(TAB.months);
  const names = [...new Set(r.months.flatMap((m) => Object.keys(m.channels)))].sort();
  replace(sheet, [['Month', 'Locked', 'Revenue', 'Orders', 'Average order', 'Units', 'Refunds', 'Refunds, share of sales', 'Gross margin', 'Customers', 'New customers'].concat(names)]
    .concat(r.months.map((m) => [`'${monthName(m.month)}`, r.locked.has(m.month) ? 'yes' : '', m.revenue, m.orders, m.average, m.units, m.refunds, m.refundRate, m.margin === null ? '' : m.margin, m.customers, m.newCustomers].concat(names.map((n) => m.channels[n] || 0)))));
  if (!r.months.length) return;
  const cash = `"${s.currency}"#,##0.00`;
  for (const [col, f] of [[3, cash], [5, cash], [7, cash], [8, '0.0%'], [9, '0.0%']]) sheet.getRange(2, col, r.months.length, 1).setNumberFormat(f);
  if (names.length) sheet.getRange(2, 12, r.months.length, names.length).setNumberFormat(cash);
}

/** The report page: comment, eight numbers, three charts and their tables. Twelve columns wide. */
function writeReport(r) {
  const { now, last, settings: s } = r, sheet = r.book.getSheetByName(TAB.report);
  sheet.getCharts().forEach((c) => sheet.removeChart(c));
  sheet.clear();
  sheet.setHiddenGridlines(true);
  for (let i = 1; i <= 12; i++) sheet.setColumnWidth(i, 70);
  const put = (row, col, width, value, look) => {
    const cell = sheet.getRange(row, col, 1, width);
    if (width > 1) cell.merge();
    cell.setValue(value).setFontColor((look && look.color) || INK).setFontSize((look && look.size) || 10).setHorizontalAlignment((look && look.align) || 'left');
    if (look && look.bold) cell.setFontWeight('bold');
    if (look && look.format) cell.setNumberFormat(look.format);
    return cell;
  };
  put(1, 1, 12, `${s.company}: ${monthName(r.month)}`, { size: 20, bold: true });
  put(2, 1, 12, r.comment, { size: 11 }).setWrap(true).setVerticalAlignment('top');
  sheet.setRowHeight(2, 92);
  const change = (a, b) => (b ? `${a >= b ? '▲' : '▼'} ${percent(Math.abs(a / b - 1))} to the month before` : '');
  const points = (a, b) => (a === null || b === null ? '' : `${a >= b ? '▲' : '▼'} ${Math.abs((a - b) * 100).toFixed(1)} points to the month before`);
  const tiles = [
    ['Revenue', money(now.revenue, s.currency), last ? change(now.revenue, last.revenue) : ''], ['Orders', thousands(String(now.orders)), last ? change(now.orders, last.orders) : ''],
    ['Average order', money(now.average, s.currency, 2), last ? change(now.average, last.average) : ''], ['Target reached', s.target ? percent(now.revenue / s.target, 0) : 'no target', s.target ? `of ${money(s.target, s.currency)}` : ''],
    ['Refunds, share of sales', percent(now.refundRate), last ? points(now.refundRate, last.refundRate) : ''], ['Gross margin', now.margin === null ? 'no costs given' : percent(now.margin), last ? points(now.margin, last.margin) : ''],
    ['New customers', now.customers ? thousands(String(now.newCustomers)) : 'not given', now.customers ? `of ${thousands(String(now.customers))}` : ''], ['Pieces sold', thousands(String(now.units)), last ? change(now.units, last.units) : ''],
  ];
  tiles.forEach(([name, value, note], i) => {
    const row = 4 + Math.floor(i / 4) * 4, col = 1 + (i % 4) * 3;
    put(row, col, 3, name, { color: GREY });
    put(row + 1, col, 3, `'${value}`, { size: 18, bold: true });
    put(row + 2, col, 3, note, { size: 8, color: GREY });
  });
  const year = r.months.filter((m) => m.month <= r.month).slice(-13), start = 48, cash = `"${s.currency}"#,##0`;
  const table = (row, col, head, lines) => {
    const widths = [3, ...head.slice(1).map(() => 1)]; // the first column is three cells wide
    [head].concat(lines).forEach((line, i) => line.reduce((at, v, j) => {
      put(row + i, at, widths[j], j || !i ? v : `'${v}`, { size: 9, bold: !i, color: i ? INK : GREY, align: j ? 'right' : 'left', format: j && i ? cash : undefined }).setBorder(null, null, true, null, null, null, LINE, SpreadsheetApp.BorderStyle.SOLID);
      return at + widths[j];
    }, col));
  };
  const two = (key) => {
    const names = [...new Set(Object.keys(now[key]).concat(last ? Object.keys(last[key]) : []))];
    return names.map((n) => [n, now[key][n] || 0, last ? last[key][n] || 0 : 0]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  };
  const channels = two('channels'), products = two('products'), heads = ['This month', 'Before'];
  table(start, 1, ['Month', 'Revenue'], year.map((m) => [monthName(m.month).replace(/^(...)\w*/, '$1'), m.revenue]));
  table(start, 6, ['Channel', ...heads], channels);
  table(start + channels.length + 2, 6, ['Product', ...heads], products);
  // A chart reads the first cell of a merged name, so names and values are given as separate ranges.
  const chart = (type, title, row, col, count, values, place) => {
    const b = sheet.newChart().setChartType(type).addRange(sheet.getRange(row, col, count + 1, 1));
    for (let i = 0; i < values; i++) b.addRange(sheet.getRange(row, col + 3 + i, count + 1, 1));
    sheet.insertChart(b.setNumHeaders(1).setPosition(place[0], place[1], 0, 0).setOption('title', title).setOption('width', place[2]).setOption('height', place[3])
      .setOption('colors', [BLUE, PALE]).setOption('legend', { position: values > 1 ? 'top' : 'none' }).setOption('titleTextStyle', { color: INK, fontSize: 12 }).build());
  };
  chart(Charts.ChartType.COLUMN, 'Revenue by month', start, 1, year.length, 1, [12, 1, 840, 330]);
  chart(Charts.ChartType.BAR, 'Revenue by channel', start, 6, channels.length, 2, [29, 1, 415, 370]);
  chart(Charts.ChartType.BAR, 'Revenue by product', start + channels.length + 2, 6, products.length, 2, [29, 7, 420, 370]);
}

if (typeof module !== 'undefined') module.exports = { setUp, updateReport, lockMonth, sendNow, everyMorning, readSettings, onOpen };
