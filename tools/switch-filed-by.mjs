#!/usr/bin/env node
// Who filed each wizard/* switch (wizard-ux issue 2141). Settings > Try new features labels a row "by <filed_by>"; a
// switch the builder ships lives under tweaks/wizard/ whoever asked for it, so the manifest names the filer itself.
// filed_by is the team member who filed the first issue in the manifest's `issues` that a person filed (builder
// filings are skipped); none left (no issue, or only builder filings) is "Wizard team".
//   node tools/switch-filed-by.mjs            prints id, issue, login, filed_by and whether the manifest agrees
//   node tools/switch-filed-by.mjs --write    sets filed_by in every wizard/* manifest (needs gh signed in)
//   node tools/switch-filed-by.mjs <login>    prints the name one login maps to
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TEAM = { jdefleur: 'James', 'defleur-agents': 'James', mistermizel: 'Miguel', oscarhenrycollins: 'Miguel', janmesaric: 'Jan' };
export const NAMES = [...new Set(Object.values(TEAM)), 'Wizard team'];
export const isBot = login => /\[bot\]$|^wizardos-?builder|^app\//i.test(login || '');
export const nameOf = login => TEAM[String(login || '').toLowerCase()] || '';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'web/tweaks/wizard');

function filer(ref) {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(ref); if (!m) return '';
  return execFileSync('gh', ['api', `repos/${m[1]}/issues/${m[2]}`, '--jq', '.user.login'], { encoding: 'utf8' }).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg && arg !== '--write') { console.log(nameOf(arg) || (isBot(arg) ? 'Wizard team' : '(not on the team)')); process.exit(0); }
  let off = 0;
  for (const d of fs.readdirSync(dir).sort()) {
    const f = path.join(dir, d, 'manifest.json'); if (!fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8'), m = JSON.parse(text);
    let by = '', ref = '', login = '';
    for (const r of m.issues || []) { const who = filer(r); if (!who || isBot(who)) continue; ref = r; login = who; by = nameOf(who); break; }
    by ||= 'Wizard team';
    const ok = m.filed_by === by; if (!ok) off++;
    console.log(`${m.id}\t${ref || '-'}\t${login || '-'}\t${by}${ok ? '' : `\t(manifest: ${m.filed_by ?? 'none'})`}`);
    if (arg === '--write' && !ok) {
      // One added line before "description" (the rest of the file as it was); otherwise rewrite with it last.
      const line = /^( *)"description":/m.exec(text);
      const out = line && !('filed_by' in m) ? text.slice(0, line.index) + `${line[1]}"filed_by": ${JSON.stringify(by)},\n` + text.slice(line.index)
        : JSON.stringify({ ...m, filed_by: by }, null, 2) + (text.endsWith('\n') ? '\n' : '');
      JSON.parse(out); fs.writeFileSync(f, out);
    }
  }
  if (off && arg !== '--write') process.exitCode = 1;
}
