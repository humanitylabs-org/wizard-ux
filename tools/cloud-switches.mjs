// Cloud switches stay off until the owner turns them on (wizard-os DECISIONS #118, humanitylabs-org/wizard-os#1617).
// A tweak manifest or built-in feature (web/core/core-features.json) whose feature sends personal data off the box
// declares `cloud: {sends, to}` (wizard-os docs/APP_SWITCHES.md "Cloud switches"); such a switch is never a
// release-wide default. Run by tests/cloud-switches-off.test.mjs over the shipped catalog.
// Every problem with the shell's cloud switches: a bad declaration, or one that starts on without the owner's own
// flip: a catalog default or promoted default, a default-on core feature, or a skin profile's preset (profile.json
// `tweaks` minus `off`, which experience.js turns on and then flattens into the owner's own switches).
export function cloudProblems(cat, packages, core, profiles = {}) {
  const problems = [];
  const on = new Set([...(cat?.defaults || []), ...(cat?.promotedDefaults || []),
    ...Object.keys(core).filter(id => core[id]?.default === true),
    ...Object.values(profiles).flatMap(p => (Array.isArray(p?.tweaks) ? p.tweaks : []).filter(id => !(p.off || []).includes(id)))]);
  for (const [id, m] of [...Object.entries(packages), ...Object.entries(core)]) {
    if (!m || !Object.hasOwn(m, 'cloud')) continue;
    const c = m.cloud;
    const ok = c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).every(k => k === 'sends' || k === 'to')
      && ['sends', 'to'].every(k => typeof c[k] === 'string' && c[k].trim());
    if (!ok) problems.push(`${id}: cloud needs sends and to (one line each)`);
    if (on.has(id)) problems.push(`${id}: sends personal data to a cloud, so it is never on by default (DECISIONS #118)`);
  }
  return problems;
}
