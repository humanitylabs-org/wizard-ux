/* wizard-ux#2544: the app frame check (tools/app-frame-check.cjs) on two small test apps, hosted by this checkout's
 * phone shell (the frame is on for everyone). Done when: it fails a fixture that tries to override the frame (asks for its own
 * header and draws its own title) and passes one that gives its header and tabs to Wizard. Needs Playwright
 * (tools/qa-playwright.cjs). */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), tool = path.join(root, 'tools/app-frame-check.cjs');
const run = app => {
  try { return { code: 0, out: execFileSync(process.execPath, [tool, path.join(__dirname, 'fixtures/frame-apps', app), '--shell', root], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; }
};
const framed = run('framed'), own = run('own-header');
console.log(`## framed: exit ${framed.code}\n${framed.out.trim()}\n## own-header: exit ${own.code}\n${own.out.trim()}`);
assert.equal(framed.code, 0, 'an app that keeps to the frame passes');
assert.equal(own.code, 1, 'an app that overrides the frame fails');
assert.match(own.out, /FAIL OWN HEADER/, 'names the own-header request');
assert.match(own.out, /FAIL SECOND TITLE/, 'names the second title');
console.log('PASS app frame check');
