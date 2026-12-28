# Mobile home-screen apps candidate

## Shape

The normal Wizard launcher and workspace remain on `MainActivity` (`singleTask`). Installed frontend app tiles/rows in mobile Apps gain a 450 ms hold; moving >8 px, scrolling, a second pointer, cancellation or an early lift prevents the action. The opening lift cannot activate the action under the finger. The existing sigil and a single small Add to home screen action are reused; no launcher/window restyle. Ordinary taps retain existing `launch()` placement.

The bounded product direction was obtained **before** UX edits from first-party Claude Fable with tools empty; transcript at `$HOME/context/sources/projects/wizard-os/claude-transcripts/20261014-home-screen-interaction-response.json` (`claude-fable-5-1`, success, no permission denials).

`wizardHomeScreenPort` is an exact-primary-origin WebView message listener. It rejects subframes, non-shell paths, pinned-session callers, malformed IDs/request IDs, oversized messages/icons, and pin requests without a recent native touch and current main-document user activation. Its operations are status, pin, a bounded pinned-candidate query, and refresh. On shell load, app-registry changes and native resume, the web renders current 192px sigils only for native-confirmed pinned apps. Refresh is tap-free but can only update this package's existing pinned identity; it shares pin's PNG MIME/size validation, calls `updateShortcuts` only for changed icon/name preferences, and writes preferences only after success. Re-adding an existing pin uses that same update path while retaining all pin tap/activation checks. Missing bridges, old-APK unknown replies/timeouts and refresh errors are silent no-ops. The payload never includes a launch URL. A stable shortcut ID is SHA-256(box primary origin + newline + app ID). Status reads `ShortcutManager.getPinnedShortcuts`; dispatch acceptance is only pending. The OS-confirmation receiver checks an opaque request token and the actual pinned state. Resume checks pinned status before showing success; canceled OS sheets close silently. Unsupported native launchers say they cannot add on this device. Browsers without the native bridge now offer the per-app install handoff described in [Browser home-screen apps](pwa-app-install.md).

`AppSessionActivity` uses `documentLaunchMode=intoExisting` with a canonical component/data URI per box/app. It inherits the existing native WebView, sharing, capture and safe-inset/Reach behavior. Since Phone 0.10.144 only a link to a page inside the app opens this window; an icon tap opens the main Wizard (below). An icon tap over such a window keeps it, without resetting the WebView, once it has painted; one still waiting gives way to the main Wizard. Recents label/icon comes from the pinned shortcut and its original sigil PNG. Hardware Back is always consumed, including while loading; off-session main-frame navigation cannot reveal the workspace. Renderer recovery restarts the same app-session URL.

The same web entry selects a dedicated single-app session **before first paint**. `app.js` exits before workspace initialization. The session resolves the current registered frontend URL via the existing app registry and mounts exactly one iframe, never a duplicate frontend or nested Wizard shell. Removed/invalid/out-of-route apps show an unavailable view. The session has no desks, dock, orb, launcher, resize/pinch or bottom-edge escape bindings. Shared App Services and Appearance remain attached. SDK Back handles app overlays/routes, with a bounded in-app history fallback; repeated root Back consumes forever.

Durable state uses `wos.single.v1:[origin,appId]`, a distinct frame/window identity, and localStorage for hosted reading checkpoints. Ordinary window reading retains sessionStorage. Current registered-route boundaries gate restored URLs; a route change discards stale incompatible checkpoints. Wisdom also keeps paginated **screen position** in `wisdom:*:pos:*`; the native document-start hook scopes only those presentation keys to the app session. Size/theme, highlights, content/read state and all other app keys remain shared. No normal workspace keys are copied into session state. Recreated frontend history retains domain state with a fresh SDK mark and zero prior depth, allowing app-level parent/root fallback rather than an invalid traversal into the shell.

Sessions do not take ownership of Wizard's global voice/recorder/updater callbacks. Foreground presence is an identity-owner set, so one task stopping cannot make another visible task appear backgrounded.


## App icons open the main Wizard (on for everyone; wizard-ux#2713)

An app's own icon is a way into the main Wizard, not a separate app. `core/home-screen-policy.js`
sees `?app-session=<id>` (every existing icon, shortcut and installed web app) and, before anything is drawn, moves the
page to the shell's own `?open=<id>&iw=1` link (`core/deeplink.js`; `core/shell.js` then picks phone or desktop), so
the app opens in the app slot / panel with the shell's bar, orb and Chats; nothing has to be reinstalled. In the
Android app the icon's `AppSessionActivity` goes there itself, before it makes a page or asks the box for anything
(`handToWizard`, Phone 0.10.144, wizard-ux#3161: loading `?app-session=` first left the icon on Connecting while the box
was out of reach). Phone 0.10.124 to 0.10.143 loaded that page, which called `WizardOSNative.openAppInWizard(id)`. Either
way it starts the one `MainActivity` task (while nothing has painted there, a load an icon started begins again as soon as
the box answers or the network changes, as a pinned window's does) (singleTask, so an open Wizard is reused, or freshly booted when Android evicted
its task) at that link and removes its own task. The `iw=1` marker (`AppWindowsPolicy.inWizardPath`) tells
`core/deeplink.js` this boot came from an app's icon, not a true outside link (a notification's Open), so it never
also asks the native bridge for the app's own window (Codex P1, wizard-ux#2778): without it a fresh boot (the task
evicted from Recents) looked exactly like a notification Open and reopened a separate window instead of landing in
the shell. A Wizard page already showing opens the app through `WizCore.deeplink.route` (no reload, so an app
holding unsaved work keeps it). An older Android app without the call keeps its app window until it updates. A
session opened by a tapped link to a page of this app (`?app-session=<id>&app-path=<path>`, `AppWindows.EXTRA_PATH`,
wizard-os#650) is not handed off: the main Wizard has no way yet to open an app inline at a specific page, so that
link keeps its own window and its destination (Codex finding on wizard-ux#2778); only a plain icon tap (no
`app-path`) hands off. QA: `tests/qa-app-icons-open-wizard.cjs`.

The hand-off is a jump, not a navigation (wizard-ux#2791): for an `iw=1` link `core/deeplink.js` gives the shell's
`app()` handler a `jump(shown)` that holds `<html data-icon-jump>` until the app is the window in front (0.5 s more,
so no entrance animation restarts; 3 s at most). While it is set the phone's desk move paints in one frame (the bar tile
rule, `core/phone-sections.css`) and the desktop's workspaces and windows move without transitions
(`desktop/desktop.css`); a cold boot at the link starts it as `cold`, which also keeps the whole page transparent
until then (`core/base.css`), so the first screen shown is the app, never the screen or app Wizard was last on. Plain `?open=` links, tab taps and swipes still animate.
QA: `tests/qa-icon-handoff-direct.cjs` (every frame of the hand-off).

## Candidate release boundaries

- Default production package/version/origin remain `ai.wizards.os`, `0.9.12` / 36, `https://wizard.example.ts.net`.
- Preview: `ai.wizards.os.preview`, code 1001, `0.9.12-homescreen.1-preview`; its ordinary-launch home was `/wizard-os-home/` on the retired custom domain.
- Preview updater does not read/install the production feed; preview cannot fall back to the production legacy origin.
- Music production37 and Shared Services38 remain outside this branch; no merge, live service/feed write, publication or physical-phone install.

## Tests and verification gates

Lightweight source/unit checks: `node --test tests/*.test.mjs`, `git diff --check`, manifest XML parse. `tests/home-screen-apps.test.mjs` exercises identity/route boundaries, no workspace boot/global shell preference mutation, durable presentation isolation, movement/cancellation/release guards, pending-vs-confirmed pin UI and root/overlay/in-app Back. These use explicit VM/DOM/port fixtures; **they are not real Android, real browser gesture, launcher or signing proof**.

Native rules: `HomeScreenPolicyTest` under the normal JUnit runner. Gradle test/lint/build/signing **only** through `android-build-thales --wait-for-lock --java 17 --gradle-dir android`, expected signer `3bf74d0b597bc170761079909d3692428702ba057f753ee1ffd62da3c76ed1fd`, Thales private signing env `$HOME/.hermes/secure/wizard-os/signing.env`. Signed preview tasks `:app:testPreviewUnitTest :app:lintPreview :app:assemblePreview`; debug signing is a separate job.

`qa/scripts/qa-home-screen-apps.cjs` is a Thales-only focused browser suite against real staging GET data (optional exact candidate/baseline **shell-only** overlay, no app fixtures). All non-GET/HEAD requests are aborted and recorded, never accepted as fabricated write successes. It records session/fullscreen/root/nested Back, registered routes, shell-refresh route restore, original workspace isolation, trusted hold/release/unsupported-OS behavior, screenshots and errors. Run candidate and daily negative control, then affected `qa/scripts/qa-immersive.cjs`, `qa/scripts/qa-launcher-still.cjs`, `qa/scripts/qa-hosted-back.cjs`, `qa/scripts/qa-app-reading-position.cjs` regressions under the shared Thales lease.

Actual API35 emulator acceptance remains separate: exact signed-preview ordinary launcher to durable staging/real Wisdom and Signal, OS pin confirmation/icons, three independent Recents tasks/re-taps/Home switching, nested/root Back, force-stop/process recreation/frame refresh/position, camera/IME, removed-app/recovery and source/artifact identity. Debug WebView inspection can aid diagnosis but cannot substitute for the signed-preview launch check.

## Known verification limits / checkpoint

See `CHECKPOINT.md` and the external evidence directory for actual execution. The Thales filesystem route was blocked on existing lock open, new-file open, and a reversible rename attempt; the attempt was canceled and the original inode read back unchanged. No sibling workload was killed or lock bypassed. Until remote compile, lint, real browser and API35 checks complete, this is a **source candidate, not a verified signed Preview**. A document-start WebView capability is required for early Wisdom paginated-position isolation; browsers without that hook are not used as proof of Android position isolation. Legacy-origin production fallback behavior also needs a dedicated device regression before later production promotion.

## Independent source repair review

Reviewed input `baa5a2027a210e20992ee7c2d83db08b26d58b08`. Corrections stay in this candidate; production36, sibling37/38, desktop boot and normal workspace storage remain unchanged.

- Native pin now claims one fresh, unmoved, uncanceled single-pointer tap and rechecks focus/page/generation along with transient `userActivation`, the selected pending pin action and current registered frontend. Boot time, a scroll's ACTION_UP, repeated messages, arbitrary IDs/shell routes and canceled/multi-touch gestures do not qualify. New JUnit cases require Thales execution; Java compilation is not implied by source inspection. A lightweight test executes the actual embedded activation expression, not a surrogate Java compile.
- Home icon/task and pin sheet use **Signal**, leaving registry/desk `Wizard Signal` unchanged. JS port exceptions clear pending state; a canceled fresh action press cannot fall through to its click.
- Exported session intents drop assistant/share/settings extras; reused tasks reject noncanonical or different app data before `super.onNewIntent`. Rejected same-box/custom-scheme/gestureless main-frame navigation is consumed, not forwarded to a Wizard deep link. Intentional public http(s) links retain the external browser utility.
- Signal's hash is **not** its route decoder: its frontend initializes feed state and reconstructs Sources/Saved/filters from `popstate.state`. Every frame load now restores the latest checkpoint, rather than only the first mount. Wisdom does decode its hash, so it avoids a second synthetic reader rerender. Route changes checkpoint synchronously; loading/stale frame events cannot overwrite another frame's checkpoint. Removed registry entries can recover when reinstalled.
- The old dock-based screenshot crop became one pixel with a hidden dock; capture ignores zero-sized dock geometry. Single-app sessions retain shared media/link overlays and the hosted frame link guard (Wisdom selection Search), but hide Keep-as-desk and reject nested Wizard shell routes, including index/desktop/preview variants. Shared capture/share/appearance/reading modules stay loaded; real device interactions remain a remote acceptance gate.

`qa/scripts/qa-home-screen-apps.cjs` now requires a clean exact `QA_WEB_DIR`/`QA_SHA`, records served shell hashes, and has `QA_MODE=baseline` expected-failure checks for both isolated surfaces and the trusted hold. Ordinary boot/tap/workspace refresh, actual Wisdom reader refresh, touch move/cancel, runtime errors are regression controls. Candidate paths compare actual live Wisdom chapter ID/title/page/transform across switching, shell/frame/fresh-document recreation and separate ordinary page-two versus pinned page-three checkpoints; Signal Sources content/state is checked across shell/frame refresh and nested/root Back. The shared utility overlay and forbidden nested-shell negative are exercised. App removal is explicitly a **read-only registry metadata response overlay**, not a backend uninstall. App HTML/data are not fixtures. All non-GET/HEAD requests are aborted, not faked as successful writes.

Browser position checks now run with `QA_NATIVE_DOCUMENT_START=0`: the scoped shared SDK hook executes before frontend scripts on every document load, including iframe refresh. The native document-start hook remains an extra fence; the document-identity marker prevents a stale window flag from skipping reconstruction. Browser document recreation is not actual process death. Run both exact baseline and candidate on Thales under the lease, plus the existing immersive/launcher/hosted-back/reading suites. Native QA uses the actual signed Preview home icons, visible app content, live unread chapter titles and page counts for Home/re-tap/death/nested Back—not Activity names as route/position assertions. It records the parent staging proxy's known boot-script injection separately from byte-exact normalized shell source and exits incomplete until every acceptance gate has evidence. `previewqa` is a separate signed same-source debuggable inspection companion; the non-debuggable signed `preview` UI/XML/screenshot proof remains separate.

**Frontend boundary:** production Wisdom still uses `!entry.read && 0 < savedPosition < 1`. Parent supplies an isolated staging-only Wisdom overlay that opts into read/finished restoration when `__wosPresentationStorage === true`; normal/daily behaviour and the original app checkout/backend remain unchanged. The native companion exercises actual already-read and finished chapters, renderer/process death and recovery; those gates remain unaccepted until real receipts show execution.

## Real acceptance repairs

- Thales compiled/tested/linted and signed Preview after moving `ShortcutManager.getPinnedShortcuts()` task labeling off the UI thread (actual lint `ShortcutUsage` failure), with lifecycle-fenced task label application.
- Actual browser and API35 data exposed Wisdom iframe-refresh/unscoped pagination leakage; the shared client now invokes the scoped hook before every frontend load. Ordinary page-two and pinned page-three isolation/refresh were then observed with real data and no browser early-hook emulation.
- Actual Sources scroll 232 was being restored to 0 by a sticky title anchor. Capture and restoration now reject sticky/fixed ancestors and use the saved numerical position for old sticky records. An actual API35 native swipe then retained **258.28570556640625** before/after real iframe refresh, with Sources content and service readiness intact.
- Connected frontend `atRoot` is authoritative in app-only tasks; generic history fallback no longer revisits older nested routes or changes a legitimate root hash.
- Native proof scripts use real launcher/search/row roles, cancel and repeat OS pin requests, dismiss actual Android immersive education, and wait for hydrated frontend content. Signal content proof compares actual source IDs/names and positive scroll; elapsed backend health text remains raw evidence, not a presentation invariant.
- Scope is isolated source + preview package(s), remote emulators and read-only staging GETs. No daily/production/feed/shared frontend checkout/physical-phone changes.

Actual independent-review lightweight results: **26 tests passed, 0 failed**; all **48 ordinary-entry script syntax checks**, focused QA JavaScript syntax, Python QA AST, manifest XML and `git diff --check` passed. Against exact input `baa5a20` source, the updated VM tests produce **9 expected repair failures / 12 passes** (21 tests), including screenshot crop, Signal refresh, Wisdom rerender, missing utilities and the synchronous checkpoint race. This is an input-source **VM** negative control, not the still-unexecuted daily baseline real-browser negative control. Receipts: `$HERMES_HOME/state/home-screen-apps-20261014-evidence/independent-review/`.
