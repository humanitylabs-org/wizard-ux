import { mergeConflicts } from './store-status.js';
/* Store's exact release install transaction, shared with the app setup checklist.
 * IDs select a server-authorized release; never accept arbitrary install URLs or refs. */
// The owner-gated App Manager request every Store write uses: same origin, never cached, JSON with the Store marker.
export function ownerRequest(path, { method = 'GET', body, base = new URL('../', import.meta.url), fetchImpl = fetch, signal } = {}) {
  const write = method !== 'GET';
  return fetchImpl(new URL(path, base).href, { method, credentials: 'same-origin', cache: 'no-store', signal,
    ...(write ? { headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify(body ?? {}) } : {}) });
}
// A Beta row (a private GitHub repository shared with the signed-in account) installs through the existing link
// selection: the App Manager checks the exact repository and commit with this Wizard's GitHub sign-in.
export const selectionSource = source => source === 'beta' ? 'link' : source;
// An app the owner's agent built on this Wizard (wizard-app-manager issue 997): the App Manager finds the build itself;
// its job names it as repository local/<id> with the first 40 characters of the build's sha256 as the commit.
const buildSelection = a => ({ source: 'build', build: a.build, sha256: a.sha256, operation: a.operation || 'install',
  ...(a.operation === 'preview' ? { session: a.session } : {}) });
export const jobSelection = s => s.source === 'build'
  ? { source: 'build', repo: 'local/' + s.build, commit: String(s.sha256).slice(0, 40), operation: s.operation } : s;
// An error that keeps the HTTP status, so a caller can tell a refusal from an outage (core/app-ready.js).
const answered = (r, message) => Object.assign(new Error(message), { status: r.status });
export async function installRelease(a, { base = new URL('../', import.meta.url) } = {}) {
  const selection = a.source === 'build' ? buildSelection(a)
    : { source: selectionSource(a.source), repo: a.repo, commit: a.commit, operation: a.operation || 'install' };
  const endpoint = new URL('store-install/' + encodeURIComponent(a.id), base).href;
  const r = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify(selection) });
  let j = await r.json().catch(() => ({}));
  if (r.status === 404 && !j.error) throw answered(r, 'This Wizard’s App Manager needs updating before Store installs are available.');
  if (r.status === 403 || r.status === 404) throw answered(r, j.error || 'Not allowed.');
  if (!r.ok && r.status !== 202) throw answered(r, j.error || `Install failed (${r.status}).`);
  return followInstall(endpoint, j, selection);
}
// The release the Store would install for an app id: its App Index listing (every page), merged as the Store merges
// them (store-status.js mergeConflicts): listings of one id from two repositories are a conflict the owner settles in
// the Store, never picked here. The chat onboarding's Feedback step installs through it (wizard-ux#2920).
export async function listedRelease(id, { base = new URL('../', import.meta.url), fetchImpl = fetch } = {}) {
  const apps = [];
  for (let offset = 0, i = 0; i < 20; i++) {
    const r = await fetchImpl(new URL(`store-data/wizard/v1/index/search?limit=100&offset=${offset}`, base).href, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw answered(r, 'The App Store is unavailable right now. Try again in a moment.');
    const j = await r.json(); apps.push(...(j.apps || []).filter(a => a?.id === id));
    if (!Number.isSafeInteger(j.next_offset) || j.next_offset <= offset) break;
    offset = j.next_offset;
  }
  const pick = mergeConflicts(apps)[0];
  if (!pick) throw new Error('This app is not in the App Store yet.');
  if (pick.conflict) throw new Error('This app has two App Store listings right now. Install it from the Store.');
  return pick;
}
// Follows a running App Manager job to its end without posting again: a tap and a reload's resume share it (issue 1481).
export async function followInstall(endpoint, job, selection) {
  let j = job;
  // The same build again: the App Manager answers at once that it is the installed one.
  if (selection.source === 'build' && j.state === 'installed' && j.note === 'already current') return j;
  const want = jobSelection(selection);
  for (let i = 0; j.state === 'installing' && i < 360; i++) {
    await new Promise(res => setTimeout(res, 2500));
    const s = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
    j = await s.json().catch(() => ({ state: 'installing' }));
  }
  if (j.state !== 'installed') throw new Error(j.error || 'The App Manager did not finish. Refresh to check its status.');
  if (!j.selection || ['source','repo','commit','operation'].some(k => j.selection[k] !== want[k])) throw new Error('The App Manager returned a different release. Refresh before retrying.');
  return j;
}
// The job the App Manager is running for an app, or null (404 = no job; any other answer reads as none) (issue 1481).
export async function runningInstall(id, { base = new URL('../', import.meta.url) } = {}) {
  const endpoint = new URL('store-install/' + encodeURIComponent(id), base).href;
  try {
    const r = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
    const job = r.ok ? await r.json().catch(() => null) : null;
    return job?.state === 'installing' && job.selection && typeof job.selection === 'object' ? { endpoint, job } : null;
  } catch (_) { return null; }
}
