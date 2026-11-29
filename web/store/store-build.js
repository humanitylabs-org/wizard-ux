/* Install sheet for an app the owner's agent built on this Wizard (wizard-app-manager issue 997, wizard-ux 1777).
 * The agent's `wam build-link` hands over /wizard-os-home/?view=install&build=<id>&sha256=<hash>; the App Manager
 * finds that build itself and checks exactly that copy. This module reads what the sheet shows
 * (GET store-install/_builds/<id>), decides which of the sheet's states applies and draws it. store.js owns the layer,
 * the taps and the install (installRelease with source `build`). */
import {ownerRequest} from './store-install.js';

// What the App Manager says when the build changed after the link was made (agent_builds.CHANGED).
export const CHANGED = /changed since your agent offered it/i;

// GET _builds/<id>: {info} for the sheet, {unsupported:true} on a Wizard whose App Manager has no such read, or {error}.
export async function getBuild(id, { base = new URL('../', import.meta.url), fetchImpl = fetch } = {}) {
  try {
    const r = await ownerRequest('store-install/_builds/' + encodeURIComponent(id), { base, fetchImpl });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && j.id === id && typeof j.sha256 === 'string') return { info: j };
    if (r.status === 404 && !(await supported({ base, fetchImpl }))) return { unsupported: true };
    return { error: typeof j.error === 'string' && j.error ? j.error : `This app could not be read (${r.status}).` };
  } catch (_) { return { error: 'This Wizard did not answer. Try the link again in a moment.' }; }
}
// The App Manager's feature-switch read names what it can do; `install_agent_builds` is this sheet.
async function supported({ base, fetchImpl }) {
  try {
    const r = await ownerRequest('store-install/_feature-switches', { base, fetchImpl });
    return r.ok && (await r.json().catch(() => ({})))?.install_agent_builds === true;
  } catch (_) { return false; }
}

// Which sheet to show. `link` is {build, sha256} from the link; `entry` holds the read and the tap's progress.
export function buildState(link, entry = {}) {
  if (entry.unsupported) return 'unsupported';
  if (entry.loading) return 'loading';
  if (entry.busy) return 'installing';
  if (entry.stale) return 'stale';
  if (entry.failed) return 'failed';
  const i = entry.info;
  if (!i) return entry.error ? 'failed' : 'loading';
  if (i.installed && i.installed.sha256 === link.sha256) return 'current';
  if (i.sha256 !== link.sha256) return 'stale';
  if (i.check !== 'ok' || i.other_install) return 'failed';
  return i.installed ? 'update' : 'new';
}
// The reason a failed state shows: the tap's error, the read's error, the check's problems or a Store app in the way.
export function failReason(entry = {}) {
  const i = entry.info || {};
  if (entry.failed) return entry.failed;
  if (entry.error) return entry.error;
  if (i.other_install) return `An app called ${i.name || i.id} from the App Store is already on this Wizard, so this one can't replace it.`;
  if (i.check !== 'ok') return (Array.isArray(i.problems) && i.problems.length ? i.problems.join('; ') : 'The app did not pass its check.');
  return '';
}
// What "Ask my agent" puts in a new chat (a draft, never sent on its own).
export const askText = (name, id, reason) =>
  `The app ${name} (${id}) you built didn't install on my Wizard: ${reason} Can you fix it and give me a new install link?`;

const btn = (attr, label, primary) => `<button type="button" class="${primary ? 'get big' : 'mc-btn alt'}" ${attr}>${label}</button>`;
// The sheet's markup for a state, inside the Store's existing install-link layer (#sheet).
export function buildSheet(link, entry, esc) {
  const st = buildState(link, entry), i = entry.info || {}, name = esc(i.name || link.build);
  const head = (title, line) => `<div class="list-head"><button class="back" data-back aria-label="Back">‹</button><div><h2>${title}</h2><p>${line}</p></div></div>`;
  const sum = i.summary ? `<p class="d-sum">${esc(i.summary)}</p>` : '';
  const acts = (...b) => b.length ? `<div class="mc-done build-acts">${b.join('')}</div>` : '';
  const body = {
    loading: () => head('Install app', 'Your agent built this app') + '<p class="mc-lede" role="status">Checking the app…</p>',
    new: () => head(`Install ${name}?`, 'Your agent built this app on your Wizard. It runs here, and only you can open it.') + `<section class="d-sec">${sum}</section>` + acts(btn('data-build-install', 'Install', true), btn('data-back', 'Not now')),
    update: () => head(`Update ${name}?`, 'Your agent changed this app. Your saved data stays.') + `<section class="d-sec">${sum}</section>` + acts(btn('data-build-install', 'Update', true), btn('data-back', 'Not now')),
    installing: () => head(`${entry.operation === 'update' ? 'Updating' : 'Installing'} ${name}…`, 'This takes about a minute.') + '<div class="mc-done"><span class="get wait" role="status" aria-live="polite" data-installing>Installing…</span></div>',
    current: () => head(`${name} is up to date`, 'This is the version you have.') + `<section class="d-sec">${sum}</section>` + acts(btn('data-build-open', 'Open', true)),
    stale: () => head('This link is out of date', 'The app changed after your agent offered it. Ask your agent for a new link.') + acts(btn('data-back', 'OK', true)),
    failed: () => head(`Couldn’t install ${name}`, 'Nothing was installed.') + `<div class="link-error" role="alert">${esc(failReason(entry))}</div>` + acts(btn('data-build-ask', 'Ask my agent', true), btn('data-back', 'Close')),
    unsupported: () => head('This Wizard can’t install apps your agent builds yet', 'It comes with a WizardOS update; nothing to do now.') + acts(btn('data-back', 'OK', true)),
  }[st]();
  return `<div data-build-sheet="${st}">${body}</div>`;
}
