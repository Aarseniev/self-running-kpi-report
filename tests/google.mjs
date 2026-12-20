// A small stand-in for Google: spreadsheet, mail, web requests, triggers and memory. Enough to run Code.gs in Node.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

class Range {
  constructor(sheet, row, col, rows, cols) {
    if (!(row >= 1 && col >= 1 && rows >= 1 && cols >= 1)) throw new Error(`This range does not exist: ${[row, col, rows, cols]}`);
    Object.assign(this, { sheet, row, col, rows, cols });
  }
  getValues() { return Array.from({ length: this.rows }, (_, r) => Array.from({ length: this.cols }, (_, c) => this.sheet.cells[this.row + r - 1]?.[this.col + c - 1] ?? '')); }
  setValues(v) {
    if (v.length !== this.rows || v.some((l) => l.length !== this.cols)) throw new Error(`The size of the data is wrong: ${v.length}x${v[0]?.length} instead of ${this.rows}x${this.cols}`);
    v.forEach((l, r) => l.forEach((x, c) => {
      if (x === undefined || Number.isNaN(x)) throw new Error(`Not a value for a cell: ${x}`);
      (this.sheet.cells[this.row + r - 1] ??= [])[this.col + c - 1] = typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x;
    }));
    return this;
  }
  setValue(x) { (this.sheet.cells[this.row - 1] ??= [])[this.col - 1] = typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x; return this; }
  merge() {
    for (const m of this.sheet.merged) if (m.row === this.row && m.col < this.col + this.cols && this.col < m.col + m.cols) throw new Error('Merged cells overlap');
    this.sheet.merged.push(this); return this;
  }
}
for (const name of ['setNumberFormat', 'setNumberFormats', 'setFontWeight', 'setFontColor', 'setFontSize', 'setHorizontalAlignment', 'setVerticalAlignment', 'setWrap', 'setBorder']) Range.prototype[name] = function () { return this; };

class Sheet {
  constructor(name, id) { Object.assign(this, { name, id, cells: [], merged: [], charts: [], protections: [] }); }
  getRange(row, col, rows = 1, cols = 1) { return typeof row === 'string' ? new Range(this, 1, 1, 1, 3) : new Range(this, row, col, rows, cols); }
  getLastRow() { return this.cells.reduce((last, l, i) => (l?.some((x) => x !== '' && x !== undefined) ? i + 1 : last), 0); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, ...this.cells.map((l) => l?.length || 0))); }
  getMaxRows() { return 1000; }
  getMaxColumns() { return 26; }
  clear() { this.cells = []; this.merged = []; return this; }
  clearContents() { this.cells = []; return this; }
  getSheetId() { return this.id; }
  getProtections() { return this.protections; }
  protect() { const p = { setDescription: () => p, setWarningOnly: () => p }; this.protections.push(p); return p; }
  getCharts() { return [...this.charts]; }
  removeChart(c) { this.charts = this.charts.filter((x) => x !== c); }
  insertChart(c) { this.charts.push(c); }
  newChart() {
    const chart = { ranges: [], options: {} }, b = { addRange: (r) => { chart.ranges.push(r); return b; }, setChartType: (t) => { chart.type = t; return b; }, setOption: (k, v) => { chart.options[k] = v; return b; }, setPosition: (...p) => { chart.at = p; return b; }, setNumHeaders: () => b, build: () => chart };
    return b;
  }
}
for (const name of ['setColumnWidth', 'setRowHeight', 'setFrozenRows', 'setHiddenGridlines']) Sheet.prototype[name] = function () { return this; };

/** now: the clock. claude: (request) => {code, reply}. */
export function google({ now = '2026-12-01T07:10:00Z', claude, key = '' } = {}) {
  const g = { now, claude, sheets: {}, toasts: [], mails: [], answers: 'YES', asked: [], triggers: [], script: key ? { CLAUDE_KEY: key } : {}, memory: {}, requests: [], pdf: 200, mailDown: false, busy: false, warnings: [], slept: 0 };
  const props = (store) => ({ getProperty: (k) => store[k] ?? null, setProperty: (k, v) => { store[k] = String(v); } });
  const book = {
    getSheetByName: (n) => g.sheets[n] || null, insertSheet: (n) => (g.sheets[n] = new Sheet(n, Object.keys(g.sheets).length)), getSpreadsheetTimeZone: () => 'Europe/London', toast: (t) => g.toasts.push(t),
    getOwner: () => ({ getEmail: () => 'owner@example.com' }), getUrl: () => 'https://docs.google.com/spreadsheets/d/book', getId: () => 'book',
  };
  const answer = (code, type, text) => ({ getResponseCode: () => code, getContentText: () => text, getBlob: () => { const b = { type, getContentType: () => type, setName: (n) => { b.name = n; return b; } }; return b; } });
  const menu = { items: [], addItem: (t, f) => { menu.items.push([t, f]); return menu; }, addSeparator: () => menu, addToUi: () => { g.menu = menu.items; } };
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [g.now])); } }
  const world = {
    Date: Clock, console: { warn: (t) => g.warnings.push(t), log: () => {} }, module: { exports: {} },
    SpreadsheetApp: { getActive: () => book, flush: () => {}, getUi: () => ({ createMenu: () => menu, alert: (t, q) => { g.asked.push(q); return g.answers; }, ButtonSet: { YES_NO: 1 }, Button: { YES: 'YES' } }), ProtectionType: { SHEET: 1 }, BorderStyle: { SOLID: 1 } },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    Utilities: { formatDate: (d) => new Date(d).toISOString().slice(0, 10), sleep: (ms) => { g.slept += ms; }, base64Encode: (b) => b, computeDigest: (_, t) => createHash('sha256').update(t).digest('base64'), DigestAlgorithm: {}, Charset: {} },
    PropertiesService: { getScriptProperties: () => props(g.script), getDocumentProperties: () => props(g.memory) },
    LockService: { getDocumentLock: () => ({ tryLock: () => !g.busy, releaseLock: () => {} }) },
    ScriptApp: {
      getOAuthToken: () => 'token', getProjectTriggers: () => [...g.triggers], deleteTrigger: (t) => { g.triggers = g.triggers.filter((x) => x !== t); },
      newTrigger: (f) => { const t = { getHandlerFunction: () => f }, b = { timeBased: () => b, everyDays: () => b, atHour: (h) => { t.hour = h; return b; }, inTimezone: () => b, create: () => g.triggers.push(t) }; return b; },
    },
    MailApp: { sendEmail: (m) => { if (g.mailDown) throw new Error('Service invoked too many times for one day: email.'); g.mails.push(m); } },
    Charts: { ChartType: { COLUMN: 'COLUMN', BAR: 'BAR' } },
    UrlFetchApp: { fetch: (url, o) => {
      g.requests.push(url);
      if (url.startsWith('https://docs.google.com/')) return answer(g.pdf, g.pdf === 200 ? 'application/pdf' : 'text/html', '');
      const r = g.claude(JSON.parse(o.payload), o);
      if (r.code === 0) throw new Error('Address unavailable');
      return answer(r.code || 200, 'application/json', JSON.stringify(r.reply || {}));
    } },
  };
  vm.createContext(world);
  for (const f of ['Logic', 'Code']) vm.runInContext(readFileSync(new URL(`../sheets/${f}.gs`, import.meta.url), 'utf8'), world, { filename: `${f}.gs` });
  g.run = (name) => world[name]();
  g.paste = (table) => { g.sheets['Raw data'].cells = table.map((l) => [...l]); };
  return g;
}
