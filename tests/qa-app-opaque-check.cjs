/* wizard-ux#2523: the reusable opaque pop-ups check (tools/app-opaque-check.cjs) on small test apps, hosted by this
 * checkout's shell. Done when: a sheet written as var(--wz-panel, var(--wz-surface)) is opaque hosted, a kit vendored as
 * wizard-layout.css gets the opaque sheet hosted, and the check fails a deliberately see-through sheet and passes an
 * opaque one. Needs Playwright (tools/qa-playwright.cjs). */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), tool = path.join(root, 'tools/app-opaque-check.cjs');
const run = app => {
  try { return { code: 0, out: execFileSync(process.execPath, [tool, path.join(__dirname, 'fixtures/opaque-apps', app), '--shell', root], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; }
};
const expect = { translucent: 1, opaque: 0, 'panel-fallback': 0, 'layout-kit': 0 };
for (const [app, code] of Object.entries(expect)) {
  const r = run(app);
  console.log(`## ${app}: exit ${r.code}\n${r.out.trim()}`);
  assert.equal(r.code, code, `${app}: expected exit ${code}`);
  assert.match(r.out, /panel check\(s\) hosted in nebula \+ sepia/, `${app}: checked hosted in Nebula and a light skin`);
}
assert.match(run('translucent').out, /SEE-THROUGH index\.html \[nebula\] \.pick-sheet[\s\S]*SEE-THROUGH index\.html \[sepia\] \.pick-sheet/, 'names the see-through sheet in both skins');
console.log('PASS app opaque check');
