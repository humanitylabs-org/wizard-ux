// The shared reuse gate a caller app runs (reuse-check-app.yml): the workflow is read the way Actions reads it and its
// runner expression, checkout steps and run scripts are evaluated (tests/fixtures/w1-workflow.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWorkflow, runsOn, runStep, expr } from './fixtures/w1-workflow.mjs';

const workflow = readWorkflow(new URL('../.github/workflows/reuse-check-app.yml', import.meta.url));
const input = workflow.on.workflow_call.inputs.runner;
const job = workflow.jobs.reuse;

// Run the workflow's steps in order with the stub programs in `cwd`; each stub appends what it was started with to
// cwd/ran (the run's own output).
function runSteps(steps, opts) {
  const outs = steps.map(st => runStep(workflow, st, opts));
  return { outs, ran: readFileSync(join(opts.cwd, 'ran'), 'utf8').trim().split('\n') };
}

// static-rule: the workflow's declared input (parsed YAML, as Actions reads it) is config; runsOn below evaluates it
test('public app callers retain the GitHub-hosted default', () => {
  assert.equal(input.type, 'string');
  assert.equal(input.required, false);
  assert.equal(runsOn(job, { inputs: { runner: input.default } }), 'ubuntu-latest');
});

test('private app callers can select a self-hosted label array', () => {
  const labels = runsOn(job, { inputs: { runner: '["self-hosted","linux","forum","reuse-check"]' } });
  assert.deepEqual(labels, ['self-hosted', 'linux', 'forum', 'reuse-check']);
});

// static-rule: the declared permissions and checkouts (parsed YAML) are config; the run steps below are executed
test('runner selection preserves trusted, read-only gate execution', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.on.pull_request_target, undefined);
  const checkouts = job.steps.filter(s => /^actions\/checkout@/.test(s.uses || ''));
  assert.equal(checkouts.length, 2);
  for (const c of checkouts) assert.equal(c.with['persist-credentials'], false, c.name);
  const gate = checkouts.find(c => c.with.path === 'wizard-shared');
  assert.equal(gate.with.repository, 'humanitylabs-org/wizard-ux');
  assert.equal(gate.with.ref, 'main');
  // The run steps execute only the trusted checkout's tools: watch which programs they start, with what.
  const dir = mkdtempSync(join(tmpdir(), 'reuse-gate-'));
  try {
    for (const prog of ['node', 'python3', 'npm', 'pnpm', 'npx']) writeFileSync(join(dir, prog), `#!/bin/bash\necho "${prog} $*" >> "${dir}/ran"\n`, { mode: 0o755 });
    const ctx = { github: { workspace: '/w', event: { pull_request: { base: { sha: 'b'.repeat(40) }, head: { sha: 'h'.repeat(40) } } } } };
    for (const s of job.steps.filter(s => s.run)) assert.equal(s.secrets, undefined, s.name);
    const { outs, ran } = runSteps(job.steps.filter(s => s.run), { ctx, cwd: dir, env: { PATH: `${dir}:/usr/bin:/bin` } });
    for (const out of outs) assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(ran, [
      'node wizard-shared/tools/reuse-check-app.mjs',
      `python3 wizard-shared/tools/style/check_style.py app --policy wizard-shared/tools/style/style-policy.json --base ${'b'.repeat(40)}`,
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// wizard-ux#2523: the Opaque pop-ups job runs the trusted check from wizard-ux main on an app PR that changes a
// stylesheet or page, and nothing else.
const opaque = workflow.jobs.opaque;
const sh = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });

// An app checkout at `app/` whose PR head changes `file`; returns the base sha.
function appRepo(dir, file) {
  const app = join(dir, 'app');
  mkdirSync(app, { recursive: true });
  sh(app, 'init', '-q');
  writeFileSync(join(app, 'README.md'), 'app\n'); sh(app, 'add', '.'); sh(app, 'commit', '-qm', 'base');
  const base = sh(app, 'rev-parse', 'HEAD').stdout.trim();
  mkdirSync(join(app, file, '..'), { recursive: true });
  writeFileSync(join(app, file), 'x\n'); sh(app, 'add', '.'); sh(app, 'commit', '-qm', 'head');
  return base;
}

// Run the opaque job's steps the way Actions does: `if:` against the earlier steps' outputs, `working-directory`,
// GITHUB_OUTPUT read back; stub node/npm/npx record what they were started with.
function runOpaque(file, { noBase = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'opaque-gate-'));
  try {
    for (const prog of ['node', 'npm', 'npx']) writeFileSync(join(dir, prog), `#!/bin/bash\necho "${prog} $*" >> "${dir}/ran"\n`, { mode: 0o755 });
    mkdirSync(join(dir, 'wizard-shared'));
    writeFileSync(join(dir, 'ran'), '');
    const base = appRepo(dir, file);
    const steps = {};
    const ctx = { steps, github: { event: { pull_request: { base: { sha: noBase ? '' : base }, head: { sha: 'h' } } } } };
    const ran = [];
    for (const s of opaque.steps) {
      // failure() is a status function: the evidence upload runs only after a failed step, never on these green runs
      if (s.if != null && (/failure\(\)/.test(s.if) || !expr(s.if, ctx))) continue;
      if (!s.run) { ran.push(`uses ${s.uses}${s.with?.path ? ` -> ${s.with.path}` : ''}`); continue; }
      assert.equal(s.secrets, undefined, s.name);
      const out = join(dir, 'out'); writeFileSync(out, '');
      const r = runStep(workflow, s, { ctx, cwd: join(dir, s['working-directory'] || ''), env: { PATH: `${dir}:/usr/bin:/bin`, GITHUB_OUTPUT: out } });
      assert.equal(r.status, 0, r.stderr);
      if (s.id) steps[s.id] = { outputs: Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => l.split('='))) };
      ran.push(...readFileSync(join(dir, 'ran'), 'utf8').trim().split('\n').filter(Boolean));
      writeFileSync(join(dir, 'ran'), '');
    }
    return ran;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const READ_APP = 'uses actions/checkout@v4 -> app';
const CHECK = 'node wizard-shared/tools/app-opaque-check.cjs app --shell wizard-shared --shots opaque-evidence';
// Every step in order when the check runs: the trusted shell, Node, Playwright and Chromium, then the check.
const FULL = [
  READ_APP,
  'uses actions/checkout@v4 -> wizard-shared',
  'uses actions/setup-node@v4',
  'npm install --no-save --package-lock=false playwright@1.64.1',
  'npx playwright install --only-shell chromium',
  CHECK,
];

// static-rule: the job's checkouts (parsed YAML) are config; its run steps are executed in the tests below
test('opaque pop-ups job reads the app and the trusted check from wizard-ux main, without credentials', () => {
  const checkouts = opaque.steps.filter(s => /^actions\/checkout@/.test(s.uses || ''));
  assert.equal(checkouts.length, 2);
  for (const c of checkouts) assert.equal(c.with['persist-credentials'], false, c.name);
  const gate = checkouts.find(c => c.with.path === 'wizard-shared');
  assert.equal(gate.with.repository, 'humanitylabs-org/wizard-ux');
  assert.equal(gate.with.ref, 'main');
});

test('a PR that changes a stylesheet or page runs the opacity check', () => {
  for (const file of ['static/ui.css', 'web/index.html', 'public/page.HTM']) assert.deepEqual(runOpaque(file), FULL, file);
});

test('a PR that changes no stylesheet or page skips the check', () => {
  assert.deepEqual(runOpaque('server/app.js'), [READ_APP]);
});

test('with no base commit known the check runs anyway', () => {
  assert.deepEqual(runOpaque('server/app.js', { noBase: true }), FULL);
});
