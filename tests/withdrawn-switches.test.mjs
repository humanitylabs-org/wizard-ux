// Withdrawn switches leave Try new features at once (Miguel, 11 Dec 2026): Settings asks the App Manager's
// store-install/_withdrawn-switches and hides those rows unless they are on; no answer hides nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8');

test('Settings reads the withdrawn list from the App Manager, same origin', () => {
  assert.match(src, /new URL\('\.\.\/store-install\/_withdrawn-switches', document\.currentScript\?\.src/);
  assert.match(src, /credentials: 'same-origin', cache: 'no-store'/);
});

test('a withdrawn switch that is off leaves the Try new features rows; one that is on stays', () => {
  assert.match(src, /!\(withdrawn\.has\(t\.id\) && !t\.on\)/);
});

test('the list is asked again at most every 30 s and only for the Try new features page', () => {
  assert.match(src, /Date\.now\(\) - withdrawnAt < 30000/);
  assert.match(src, /if \(part === 'try'\) readWithdrawn\(\);/);
});
