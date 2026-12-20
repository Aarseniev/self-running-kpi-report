// Makes the test set: six exports of a made-up tea shop, each in the style of a different program, with planted problems.
// The right answer is written down while a line is made, so it does not depend on the code that is tested.
import { mkdirSync, writeFileSync } from 'node:fs';

export function dice(seed) { // the same numbers on every computer
  let a = seed;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, int: (from, to) => from + Math.floor(r() * (to - from + 1)), pick: (l) => l[Math.floor(r() * l.length)], chance: (p) => r() < p };
}
// name, price, cost
export const PRODUCTS = [['Earl Grey 100 g', 8.5, 3.1], ['Assam Breakfast 250 g', 14, 5.2], ['Jasmine Pearls 50 g', 12.5, 5.9], ['Rooibos Vanilla 100 g', 7.9, 2.6], ['Peppermint Leaves 80 g', 6.5, 1.9], ['Glass Teapot 800 ml', 34, 16.5], ['Tea Tasting Box', 29, 12], ['Darjeeling First Flush 100 g', 18, 8.4]];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
const group = (n, big, dot) => { const [a, b] = n.toFixed(2).split('.'); return a.replace(/\B(?=(\d{3})+(?!\d))/g, big) + dot + b; };

export const STYLES = {
  webshop: {
    head: ['Created at', 'Name', 'Email', 'Source', 'Lineitem name', 'Lineitem quantity', 'Lineitem price', 'Discount Amount', 'Cost per item'],
    order: ['date', 'order', 'customer', 'channel', 'product', 'quantity', 'price', 'discount', 'cost'],
    date: (y, m, d) => `${y}-${p2(m)}-${p2(d)} 09:${p2(d)}:00 +0000`, money: (n) => n.toFixed(2), id: (n) => `#${n}`,
  },
  till: {
    head: ['Date', 'Receipt', 'Store', 'Item', 'Qty', 'Unit price', 'Discount'],
    order: ['date', 'order', 'channel', 'product', 'quantity', 'price', 'discount'],
    date: (y, m, d) => `${p2(d)}/${p2(m)}/${y}`, money: (n) => `£${group(n, ',', '.')}`, id: (n) => `R${n}`,
  },
  american: {
    head: ['Order Number', 'Order Date', 'Customer', 'Channel', 'Product', 'Units', 'Price', 'Discount', 'Cost'],
    order: ['order', 'date', 'customer', 'channel', 'product', 'quantity', 'price', 'discount', 'cost'],
    date: (y, m, d) => `${m}/${d}/${y}`, money: (n) => `$${group(n, ',', '.')}`, id: (n) => `${n}`,
  },
  german: {
    head: ['Date', 'Invoice No', 'Client', 'Channel', 'Description', 'Quantity', 'Net price', 'Reduction', 'Purchase price'],
    order: ['date', 'order', 'customer', 'channel', 'product', 'quantity', 'price', 'discount', 'cost'],
    date: (y, m, d) => `${p2(d)}.${p2(m)}.${y}`, money: (n) => `${group(n, '.', ',')} €`, id: (n) => `RE-${n}`,
  },
  typed: {
    head: ['Day', 'Order no.', 'Buyer', 'Shop', 'Product name', 'Pcs', 'Price each', 'Discount'],
    order: ['date', 'order', 'customer', 'channel', 'product', 'quantity', 'price', 'discount'],
    date: (y, m, d, x) => x.pick([`${d} ${MON[m - 1]} ${y}`, `${MON[m - 1]} ${d}, ${y}`, `${p2(d)}-${MON[m - 1]}-${String(y).slice(2)}`, `${y}/${p2(m)}/${p2(d)}`]),
    money: (n, x) => x.pick([`${n}`, n.toFixed(2), `£${n.toFixed(2)}`, n.toFixed(2).replace('.', ',')]), id: (n) => `${n}`,
  },
  books: {
    head: ['Invoice date', 'Invoice', 'Customer name', 'Sales channel', 'Item name', 'Quantity', 'Item price', 'Discount', 'Unit cost'],
    order: ['date', 'order', 'customer', 'channel', 'product', 'quantity', 'price', 'discount', 'cost'],
    date: (y, m, d) => String(Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5)), money: (n) => `GBP ${group(n, ',', '.')}`, id: (n) => `INV${n}`,
  },
};

export const PROBLEMS = {
  'no date': (c) => { c.date = ''; },
  'not a date': (c, x) => { c.date = x.pick(['tbc', '31/02/2026', '2026-13-04', 'last week']); },
  'future date': (c) => { c.date = '2027-05-04'; },
  'no order number': (c) => { c.order = ' '; },
  'no quantity': (c) => { c.quantity = ''; },
  'half a piece': (c) => { c.quantity = '1.5'; },
  'no price': (c) => { c.price = ''; },
  'price is text': (c, x) => { c.price = x.pick(['see invoice', 'n/a', '12,5,0']); },
};

/** One export. Returns {table, truth: {line: row, 'problem', 'skip' or 'head'}}. */
export function makeExport(style, seed, count, months = ['2026-09', '2026-10', '2026-11']) {
  const x = dice(seed), S = STYLES[style], table = [], truth = {};
  const put = (cells, answer) => { table.push(cells); truth[table.length] = answer; };
  const empty = () => S.head.map(() => '');
  if (style !== 'webshop') { put([`Quillbrook Tea, ${style} export`, ...S.head.slice(1).map(() => '')], 'head'); put(empty(), 'head'); }
  put(S.head, 'head');
  let no = 1000 + seed * 10;
  for (let i = 0; i < count; i++) {
    const [y, m] = x.pick(months).split('-').map(Number), d = x.int(1, 28);
    no += 1;
    const order = S.id(no).replace('#', ''), customer = x.chance(0.9) ? `guest${x.int(1, 90)}@example.com` : '', channel = x.pick(['Online shop', 'Online shop', 'Tea room', 'Wholesale']);
    const lines = x.int(1, 3), from = x.int(0, 7);
    for (let l = 0; l < lines; l++) {
      const [product, price0, cost] = PRODUCTS[(from + l) % PRODUCTS.length];
      const wholesale = channel === 'Wholesale', quantity = x.chance(0.05) ? -x.int(1, 2) : wholesale ? x.int(10, 60) : x.int(1, 4);
      const price = wholesale ? Math.round(price0 * 70) / 100 : price0, discount = quantity > 0 && x.chance(0.15) ? x.pick([1, 2.5, 5]) : 0;
      const row = { date: `${y}-${p2(m)}-${p2(d)}`, order, channel, product, customer, quantity, price, discount, cost };
      const c = { date: S.date(y, m, d, x), order: S.id(no), channel, product, customer, quantity: String(quantity), price: S.money(price, x), discount: discount ? S.money(discount, x) : x.pick(['', '0']), cost: S.money(cost, x) };
      const cells = () => S.order.map((k) => c[k]);
      if (!S.order.includes('channel')) row.channel = 'Not given';
      if (!S.order.includes('customer')) row.customer = '';
      if (!S.order.includes('cost')) row.cost = null;
      if (x.chance(0.12)) { // untidy, but a person can still read it
        const how = x.int(0, 5);
        if (how === 0) c.product = `  ${product.replace(' ', '  ')} `;
        if (how === 1) c.product = product.toUpperCase();
        if (how === 2) c.channel = channel.toLowerCase();
        if (how === 3) c.customer = customer.toUpperCase();
        if (how === 4 && quantity < 0) c.quantity = `(${-quantity})`;
        if (how === 5) c.price = `${c.price}\u00a0`;
      }
      if (x.chance(0.04)) { x.pick(Object.values(PROBLEMS))(c, x); put(cells(), 'problem'); continue; }
      put(cells(), row);
      if (x.chance(0.02)) put(cells(), 'problem'); // the same line pasted twice
    }
    if (x.chance(0.01)) put(empty(), 'skip');
    if (x.chance(0.004)) put(S.head, 'skip');
  }
  put(S.order.map((k) => (k === 'order' ? 'Total' : k === 'price' ? S.money(12345.6, x) : '')), 'skip');
  return { table, truth };
}

if (process.argv[1] && process.argv[1].endsWith('make.mjs')) {
  mkdirSync(new URL('./set/', import.meta.url), { recursive: true });
  Object.keys(STYLES).forEach((style, i) => writeFileSync(new URL(`./set/${style}.json`, import.meta.url), JSON.stringify(makeExport(style, 41 + i, 200)).replace(/\],\[/g, '],\n[')));
}
