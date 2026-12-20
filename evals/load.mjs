// Loads an Apps Script file into Node. A .gs file is plain JavaScript.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
export function load(file = '../sheets/Logic.gs') {
  const box = { exports: {} };
  new Function('module', 'require', readFileSync(new URL(file, import.meta.url), 'utf8'))(box, createRequire(import.meta.url));
  return box.exports;
}
