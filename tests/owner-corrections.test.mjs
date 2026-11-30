// The owner-correction guard (wizard-ux#1565): a test that quotes an owner's correction can't be deleted, edited,
// weakened or skipped without the `owner-approved-change` label and a link to the owner's own approving comment.
// Runs the real tool against throwaway git repos (base commit → PR commit), the way CI runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, renameSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { guard, scan, approval, linkedIssues, LABEL } from '../tools/owner-corrections.mjs';

const MARK = '// owner-correction: humanitylabs-org/wizard-ux#1472 · 2026-11-15 · "It should pop up."';
const TEST = `import test from 'node:test';
import assert from 'node:assert/strict';
test('something else', () => { assert.ok(true); });

${MARK}
for (const kind of ['offline', 'reconnecting']) {
  test(\`the Troubleshooter pops up on its own (\${kind})\`, () => {
    assert.equal(opened(), 1, 'past the grace the Troubleshooter opens by itself');
    assert.equal(card(), undefined, 'the real Troubleshooter, not the checks card');
  });
}

test('unrelated', () => { assert.equal(1, 1); });
`;
const APPROVAL = 'https://github.com/humanitylabs-org/wizard-ux/issues/1472#issuecomment-123';
const ISSUE = 'humanitylabs-org/wizard-ux#1472', PR = 'humanitylabs-org/wizard-ux#9999';
const comments = {
  123: { login: 'jdefleur', issue: ISSUE, created: '2026-11-20T10:00:00Z' },
  456: { login: 'someone-else', issue: ISSUE, created: '2026-11-20T10:00:00Z' },
  321: { login: 'jdefleur', issue: 'humanitylabs-org/wizard-ux#803', created: '2026-11-20T10:00:00Z' }, // another correction
  654: { login: 'jdefleur', issue: ISSUE, created: '2026-11-01T10:00:00Z' }, // before the correction it would undo
  777: { login: 'jdefleur', issue: PR, created: '2026-11-21T10:00:00Z' }, // on the PR itself
};
const fetchComment = async (o, r, id) => comments[id] || null;
const link = id => APPROVAL.replace('123', String(id));

function repo(files = { 'tests/offline.test.mjs': TEST }) {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'owner-corr-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't');
  const put = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };
  for (const [p, s] of Object.entries(files)) put(p, s);
  g('add', '-A'); g('commit', '-qm', 'base');
  const base = g('rev-parse', 'HEAD');
  return { dir, base, put, read: p => readFileSync(join(dir, p), 'utf8'),
    rm: p => rmSync(join(dir, p)), mv: (a, b) => { mkdirSync(dirname(join(dir, b)), { recursive: true }); renameSync(join(dir, a), join(dir, b)); },
    commit() { g('add', '-A'); g('commit', '-qm', 'pr', '--allow-empty'); return g('rev-parse', 'HEAD'); },
    done() { rmSync(dir, { recursive: true, force: true }); } };
}
const run = (r, head, extra = {}) => guard({ cwd: r.dir, base: r.base, head, fetchComment, pr: PR, ...extra });

test('the marker format parses, and the guarded block is the marked test with its assertions', () => {
  const { found, malformed } = scan('tests/offline.test.mjs', TEST);
  assert.equal(malformed.length, 0);
  assert.equal(found.length, 1);
  assert.equal(found[0].ref, 'humanitylabs-org/wizard-ux#1472');
  assert.equal(found[0].date, '2026-11-15');
  assert.equal(found[0].quote, '"It should pop up."');
  assert.equal(found[0].asserts.length, 2, 'only the marked test, not its neighbours');
  assert.equal(found[0].skipped, false);
});

test('a PR that deletes the #1472 owner-correction test fails the guard', async () => {
  const r = repo();
  try {
    r.rm('tests/offline.test.mjs');
    const res = await run(r, r.commit());
    assert.equal(res.ok, false);
    assert.match(res.problems[0], /#1472.*deleted/);
  } finally { r.done(); }
});

test('the same deletion passes with the label and a link to the owner’s approving comment', async () => {
  const r = repo();
  try {
    r.rm('tests/offline.test.mjs');
    const head = r.commit();
    assert.equal((await run(r, head, { labels: [LABEL], body: `Owner approval: ${APPROVAL}` })).ok, true);
    // The label alone is not enough, a link alone is not enough, and the comment must be the owner's.
    assert.equal((await run(r, head, { labels: [LABEL], body: 'James said yes' })).ok, false);
    assert.equal((await run(r, head, { labels: [], body: APPROVAL })).ok, false);
    const other = await run(r, head, { labels: [LABEL], body: APPROVAL.replace('123', '456') });
    assert.equal(other.ok, false); assert.match(other.approved.why, /@jdefleur/);
    const unknown = await run(r, head, { labels: [LABEL], body: APPROVAL.replace('123', '789') });
    assert.equal(unknown.ok, false, 'a comment that cannot be read approves nothing');
    assert.equal((await run(r, head, { labels: [LABEL], body: APPROVAL, fetchComment: null })).ok, false, 'no token: fail closed');
    // The owner's comment must be about this correction: on its issue or on this PR, and not older than the correction.
    const unrelated = await run(r, head, { labels: [LABEL], body: link(321) });
    assert.equal(unrelated.ok, false); assert.match(unrelated.approved.why, /on humanitylabs-org\/wizard-ux#1472/);
    assert.equal((await run(r, head, { labels: [LABEL], body: link(654) })).ok, false, 'an approval older than the correction');
    assert.equal((await run(r, head, { labels: [LABEL], body: link(777) })).ok, true, 'James approving on the PR itself');
    assert.equal((await run(r, head, { labels: [LABEL], body: link(777), pr: 'humanitylabs-org/wizard-ux#1' })).ok, false, 'another PR');
  } finally { r.done(); }
});

test('a PR that only moves or renames the file passes', async () => {
  const r = repo();
  try {
    r.mv('tests/offline.test.mjs', 'tests/reach/offline-pill-popup.test.mjs');
    const res = await run(r, r.commit());
    assert.equal(res.ok, true, res.problems.join('\n'));
    assert.equal(res.head, 1);
  } finally { r.done(); }
});

test('editing the quote or the marker fails', async () => {
  for (const edit of [s => s.replace('It should pop up.', 'It may pop up.'), s => s.replace('2026-11-15', '2026-11-16'), s => s.replace(MARK, '// It should pop up.')]) {
    const r = repo();
    try {
      r.put('tests/offline.test.mjs', edit(TEST));
      assert.equal((await run(r, r.commit())).ok, false);
    } finally { r.done(); }
  }
});

test('marking it skip or todo fails', async () => {
  for (const edit of [s => s.replace('  test(`the Troubleshooter', '  test.skip(`the Troubleshooter'), s => s.replace('(${kind})`, () =>', '(${kind})`, { skip: true }, () =>'), s => s.replace('  test(`the Troubleshooter', '  test.todo(`the Troubleshooter'),
    s => s.replace(MARK, 'const opts = { skip: true }; // declared above the marker\n' + MARK).replace('(${kind})`, () =>', '(${kind})`, opts, () =>')]) {
    const r = repo();
    try {
      r.put('tests/offline.test.mjs', edit(TEST));
      const res = await run(r, r.commit());
      assert.equal(res.ok, false); assert.match(res.problems.join('\n'), /skip\/todo/);
    } finally { r.done(); }
  }
});

test('dropping an assertion fails; adding one or editing other tests passes', async () => {
  let r = repo();
  try {
    r.put('tests/offline.test.mjs', TEST.replace(/^    assert\.equal\(card\(\).*\n/m, ''));
    const res = await run(r, r.commit());
    assert.equal(res.ok, false); assert.match(res.problems[0], /lost 1 assertion/);
  } finally { r.done(); }
  r = repo();
  try {
    r.put('tests/offline.test.mjs', TEST.replace("'the real Troubleshooter, not the checks card');", "'the real Troubleshooter, not the checks card');\n    assert.equal(pill(), 'Troubleshoot');")
      .replace("assert.equal(1, 1)", "assert.equal(2, 2)").replace("test('something else', () => { assert.ok(true); });\n", ''));
    const res = await run(r, r.commit());
    assert.equal(res.ok, true, res.problems.join('\n'));
  } finally { r.done(); }
});

test('a copy elsewhere does not hide a weakened original', async () => {
  const r = repo();
  try {
    r.put('tests/copy.test.mjs', TEST);
    r.put('tests/offline.test.mjs', TEST.replace('  test(`the Troubleshooter', '  test.skip(`the Troubleshooter'));
    // One base marker, two head markers: the guard takes the intact copy, so this passes only because the protected
    // assertions still run in full somewhere. Now weaken both.
    assert.equal((await run(r, r.commit())).ok, true);
    r.put('tests/copy.test.mjs', TEST.replace('  test(`the Troubleshooter', '  test.skip(`the Troubleshooter'));
    assert.equal((await run(r, r.commit())).ok, false);
  } finally { r.done(); }
});

test('a malformed new marker fails, a well-formed new one is listed', async () => {
  const r = repo();
  try {
    r.put('tests/new.test.mjs', "// owner-correction: wizard-ux#1 - 15 Nov - It should\ntest('x', () => { assert.ok(1); });\n");
    let res = await run(r, r.commit());
    assert.equal(res.ok, false); assert.match(res.problems[0], /malformed/);
    r.put('tests/new.test.mjs', '// owner-correction: humanitylabs-org/wizard-ux#1 · 2026-11-18 · "Keep it."\ntest(\'x\', () => { assert.ok(1); });\n');
    res = await run(r, r.commit());
    assert.equal(res.ok, true); assert.equal(res.newOnes.length, 1);
  } finally { r.done(); }
});

test('python tests are guarded too', async () => {
  const py = 'import unittest\n\nclass T(unittest.TestCase):\n    pass\n\n# owner-correction: humanitylabs-org/wizard-troubleshooter#37 · 2026-11-08 · "That\'s its sole purpose."\ndef test_repairs():\n    assert repair() == "ok"\n\ndef test_other():\n    assert True\n';
  const r = repo({ 'tests/test_repair.py': py });
  try {
    assert.equal(scan('tests/test_repair.py', py).found[0].asserts.length, 1);
    r.put('tests/test_repair.py', py.replace('def test_repairs', '@unittest.skip("later")\ndef test_repairs'));
    assert.equal((await run(r, r.commit())).ok, false);
  } finally { r.done(); }
});

test('this repo’s own owner-correction markers are well-formed and each guards at least one assertion', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = execFileSync('git', ['grep', '-l', 'owner-correction:', '--', 'tests'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f && f !== 'tests/owner-corrections.test.mjs');
  assert.ok(files.length >= 3, 'the backfilled tests carry markers');
  for (const f of files) {
    const { found, malformed } = scan(f, readFileSync(join(root, f), 'utf8'));
    assert.equal(malformed.length, 0, `${f}: ${JSON.stringify(malformed)}`);
    for (const m of found) assert.ok(m.asserts.length > 0, `${f}:${m.line} guards no assertion`);
  }
});

// wizard-ux#2167: the correction came from a PR (#803), which James's Tracker app can't comment on; his approval sits on
// the issue the PR links (its Tracker card, #1190). Pure approval() with a fake fetchComment.
test('an approver comment on an issue the PR links approves a correction whose source is a PR', async () => {
  const REPO = 'humanitylabs-org/wizard-ux', PR1850 = `${REPO}#1850`;
  const c = {
    1: { login: 'jdefleur', issue: `${REPO}#1190`, created: '2026-11-27T11:54:35Z' },
    2: { login: 'someone-else', issue: `${REPO}#1190`, created: '2026-11-27T11:54:35Z' },
    3: { login: 'jdefleur', issue: `${REPO}#1190`, created: '2026-10-30T11:54:35Z' },
    4: { login: 'jdefleur', issue: `${REPO}#1555`, created: '2026-11-27T11:54:35Z' },
    5: { login: 'jdefleur', issue: `${REPO}#803`, created: '2026-11-27T11:54:35Z' },
    6: { login: 'jdefleur', issue: PR1850, created: '2026-11-27T11:54:35Z' },
  };
  const fetch = async (o, r, id) => c[id] || null;
  const url = id => `https://github.com/${REPO}/issues/${id === 4 ? 1555 : 1190}#issuecomment-${id}`;
  const problems = [{ ref: `${REPO}#803`, date: '2026-11-01', text: 'deleted' }];
  const ask = (id, extra = {}) => approval({ labels: [LABEL], body: `Refs ${REPO}#1190\nApproval: ${url(id)}`, fetchComment: fetch, problems, pr: PR1850, ...extra });

  const ok = await ask(1);
  assert.equal(ok.ok, true, ok.why); assert.equal(ok.login, 'jdefleur'); assert.equal(ok.url, url(1));
  assert.equal((await ask(2)).ok, false, 'author is not an approver');
  assert.equal((await ask(3)).ok, false, 'dated before the correction');
  const unlinked = await ask(4);
  assert.equal(unlinked.ok, false, 'an issue the PR does not link');
  assert.match(unlinked.why, /on humanitylabs-org\/wizard-ux#803, on this PR \(humanitylabs-org\/wizard-ux#1850\), or on an issue this PR links/);
  // Mentioning #1555 in prose (not on a Fixes/Closes/Resolves/Refs line) does not link it.
  assert.equal((await ask(4, { body: `Refs ${REPO}#1190, see also #1555\n${url(4)}` })).ok, false);
  // Short form, other keywords, lists, and the Tracker card branch all link.
  for (const body of [`Fixes #1190\n${url(1)}`, `closes: ${REPO}#7, #1190\n${url(1)}`, `Resolves ${REPO}#7 and #1190 ${url(1)}`])
    assert.equal((await ask(1, { body })).ok, true, body);
  assert.equal((await ask(1, { body: `Approval: ${url(1)}` })).ok, false, 'no link and no card branch');
  assert.equal((await ask(1, { body: `Approval: ${url(1)}`, head: 'builder/1190-skins-look-only-default' })).ok, true, 'Tracker card branch');
  assert.equal((await ask(1, { body: `Approval: ${url(1)}`, head: 'builder/1191-other' })).ok, false, 'another card');
  // The label is still required; the correction's own thread and the PR keep working.
  assert.equal((await ask(1, { labels: [] })).ok, false);
  assert.equal((await ask(5, { body: `https://github.com/${REPO}/pull/803#issuecomment-5` })).ok, true);
  assert.equal((await ask(6, { body: `https://github.com/${REPO}/pull/1850#issuecomment-6` })).ok, true);
  // Several qualifying approvals (#1850 links James's 25 Nov yes and 27 Nov approval on #1190, and a #1816 one): the
  // Tracker card / first linked issue wins over a later link, and on one thread the newest is cited.
  c[7] = { login: 'jdefleur', issue: `${REPO}#1190`, created: '2026-11-25T10:17:34Z' };
  c[8] = { login: 'jdefleur', issue: `${REPO}#1816`, created: '2026-11-27T12:00:00Z' };
  const many = `Refs ${REPO}#1190\nRefs ${REPO}#1816\n${url(7)}\n${url(1)}\nhttps://github.com/${REPO}/issues/1816#issuecomment-8`;
  const both = await ask(7, { body: many, head: 'builder/1190-x' });
  assert.equal(both.ok, true); assert.equal(both.url, url(1));
  assert.deepEqual(linkedIssues({ body: `Refs ${REPO}#1190\nRefs ${REPO}#1816 (same switch)`, pr: PR1850, head: 'builder/1190-x' }), [`${REPO}#1190`, `${REPO}#1816`]);
});
