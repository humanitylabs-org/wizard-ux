# Saved Wizards (v1)

`WizWorkspaces` (`web/core/workspaces.js`) is the only saved-Wizard registry client and switcher. This is unrelated to shell desks (`workspace-navigation.js`). Each Wizard owns its own chats, apps, agents and authentication; lists and data are never merged across Wizards.

## Native

Capability: `window.wizardUX.native?.workspaces === true`, injected before scripts run and preserved by `WizCore.bridge.handle`.

Via `WizCore.bridge.call`:

- `workspaces.list {}` → `{active, items:[{id,name,kind,url,status,subtitle?}]}`.
- `workspaces.switch {id}` → `{ok:true}`. Native swaps the shown page and preserves the old page/drafts.
- `workspaces.add {}` → `{ok:true}`. Native owns the add flow.
- `workspaces.rename {id,name}`, `workspaces.remove {id}` → `{ok:true}`. Forgetting never deletes a VM or data; last removal is refused.
- `wizard:workspaces` on `window`, `detail: {active,items}`, refreshes the page on add/switch/rename/remove/status.

Kinds: `this-mac`, `remote`, `company`, `managed`. Status: `ready`, `starting`, `offline`, `unknown`. Roles (`owner`, `technical-admin`, `member`) only label entries; target authentication decides access.

When capability is present the module never falls back to a different saved registry after a native failure.

## Browser / phone / PWA

One read of `/api/system/devices` obtains this box's `devices.json` registry. Existing `WosResources` readings refresh it without another polling loop. Merge order: this Wizard, registry `managed[]`, then the owner's saved Wizards.

Saved Wizards belong to the box, not the device (issue 1237): Agent Service `/wizard/v1/ui-preferences` field `savedWizards` (`[{id,name,url}]`, owner-only, max 100, one entry per origin). `live.js` caches it in `localStorage['wos.workspaces.box.v1']` (offline cache) and every add, rename and forget is an item operation through `WizLive.prefOps` (`{op:'add'|'remove', key:'savedWizards'}`, `{op:'set', key:'savedWizards/<id>/name'}`), so every device signed into the box shows the same switcher, and a stale or simultaneous edit never erases another device's. The device's older list in `localStorage['wos.workspaces.v1']` is uploaded once (`wos.workspaces.moved.v1`) and then left alone. An Agent Service without the field never fills the cache, so that device keeps using `wos.workspaces.v1` exactly as before. Saved entries contain name and address only. Lists and subscriptions cap at 100; text is bounded and rendered as text, not HTML. Corrupt/oversized saved lists are ignored. URLs require HTTP(S), without credentials; private hostnames and ports work.

Registry entries may supply `url`, `kind:'company'|'managed'|'remote'` (`remote` = another Wizard of the same owner, listed under My Wizards; no kind means managed), `role`, and `org`. Entries without an address retain “isn’t running Wizard yet” and are not switchable. `tools/system-devices.mjs` preserves these optional fields on the read path. The installed Agent Service must likewise preserve them; an old service that strips them will honestly show those entries as not connected.

In the Android app, switching asks the app first (`WizardOSNative.switchWizard` → `WizardSwitch`: same-tailnet https only; it probes, saves the new address and reopens inside the app, with Back to your previous Wizard in Connect); if the app refuses or is absent, the browser fallback below applies. Switching uses same-window navigation. A target origin inherits the current shell pathname, never the current query/hash or thread id. An explicit target path remains its own root. `add({url,name})` validates/persists; `add()` opens the URL + name sheet. `rename(id,name)` and `remove(id)` change saved entries (the box list, or this device's list on an older service).

The Android app remembers every Wizard it was connected to through Connect / Change Wizard (`KnownWizards`, with the previous one from older installs) and the name each Wizard's own shell reported (`WizardOSNative.nameThisWizard`). The shell reads `WizardOSNative.knownWizards()` (`[{url,name}]`, current one left out) on every list and every switcher open and always lists those Wizards (newest first, source `app`), whatever the box's saved list holds or answers, so the Wizard you came from is one tap away on a brand-new box, a reused address or offline (issue 3043). When the app answers `[]` (its WebView not on the shell yet) the last list it gave (`wos.workspaces.app.v1`) is used. Each one is also saved to the list once per device (`wos.workspaces.auto.v1`), named, or by its host's first label when no name is known; it is marked saved, and the old local list marked uploaded (`wos.workspaces.moved.v1`), only after the box took it, tried once per page load. A Wizard the owner removes on this device stays out (`wos.workspaces.forgot.v1`, by origin) until it is added again; Rename or Change address on an app-only entry saves it to the list. Arriving through the browser switch (`#wzfrom=`) saves the Wizard you came from the same way. Registry entries remain owned by their registry, not silently overridden on this device.

Scan to add a Wizard (wizard-ux#2599, switch `wizard/scan-to-add-wizard`, off by default): in the Android app, `add()` opens a sheet that leads with Scan QR code. `WizardOSNative.scanWizardQr()` ("started" or "refused") opens the zxing scanner Connect uses; the app answers with a `wos-wizard-scan` event whose detail is only `{ok:true,origin}` (checked by `ServerOrigin.parse`) or `{ok:false,why:'not-wizard'|'cancelled'}` (`WizardScan`). A scanned Wizard is added (named from `knownWizards()` when the app knows it, else its host's first label), the current one stays, and a Wizard added sheet offers its name, Done and Switch to it. Without the switch or the app's scanner, `add()` keeps the URL + name sheet.

Switcher always at top left (wizard-ux#2690, on for everyone, phone shell only): the phone control shows on Home and AI Chats with one Wizard too, drawn as the current Wizard's initial and name (`.has-face`), and opens `openPicker()`: a bottom sheet (`.is-picker`, look in `core/workspaces.css`) with every Wizard (check on the current one, a tap switches), Add a Wizard (in the Android app it calls `scanWizardQr()` at once and a scanned Wizard is saved and switched to with no Wizard added sheet; elsewhere it is `add()`), Enter an address instead (camera only) and Manage Wizards with two or more. The desktop shell keeps the icon and anchored menu.

## UX and lifecycle

The stock control is hidden at one Wizard; at two or more it is an icon in desktop `bar-start` and the phone Home/Chats header. The name is only in its tooltip/accessibility label and menu. Group headings appear only when both My Wizards and Managed exist. Managed organizations are separate headings. Settings → Connections → Add a Wizard is reachable even with one entry;

A switch updates active/busy and closes the overlay synchronously before any bridge await; failure restores the previous active Wizard and toasts. An actual scrim catches taps above hosted frames. Menus and sheets use `api.back.push`; shell Back/Esc closes them before underlying navigation and never exits. `--wz-*` roles restyle live and `--wz-panel` is opaque. Standalone consumers load shared `kit/wizard-tokens.css` for dark defaults.

The module has no poll/interval/idle timeout or mutation observer. Three fixed window listeners consume native, storage and already-existing resource events. Per-overlay listeners are AbortController-owned and released on close. The built-in has one subscription and route/render/home handlers owned by `WosSkinHost`; Miguel unsubscribes on teardown.

AI apps view (desktop default): the bar's start slot is the top row over the chat title, so the stock icon is hidden there. With the sidebar showing, its header name (Archimedes ⌄) is the switcher; on the collapsed rail a layers button (`.aad-rws`, two or more Wizards only) opens the same shared menu. Full-screen chat hides both on purpose. ⌥O opens the same menu as the header name, and its own list's Manage workspaces opens Settings › Connections.

Regression checks: `tests/workspaces.test.mjs`, `tests/saved-wizards-box.test.mjs` (two devices on one box, upload once, Android, older service), `android/.../KnownWizardsTest.java`, `tests/james-default-home.test.mjs`, `qa/scripts/qa-workspaces.cjs`. Browser QA uses synthetic fixtures, intercepts all writes, and asserts no `/v1/runs` attempt.
