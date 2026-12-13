# App kit

`wizard-ui.css` is the live Wizard UI kit for hosted apps (look only: frame, rows, sections, empty state, single-line add field,
grid, pills, meters, connector card and the one sheet). `wizard-sheet.js` is the sheet's behaviour (`WzSheet.open(dialog)`:
closes by ×, Esc, tap outside, Back via `window.__wizardCloseOverlay` and swipe down on the grip). `wizard-try-features.js`
is the standard "Try new features" section at the bottom of an app's Settings (`WzTryFeatures.mount(el, { path: 'api/switches' })`,
wizard-os `docs/APP_SWITCHES.md`). `wizard-busy.js` is the one busy state for a button that starts work (wizard-ux#2879):
`WzBusy.run(button, work, { label: 'Importing…' })` disables it in the same tap, sets `aria-busy="true"` (the kit draws a
spinner ring in `currentColor`), ignores taps while it works and brings it back, with the error under it when it fails.
Sources of truth: `wizard-os/style/ui.css`, `style/sheet.js`, `style/try-features.js`, `style/busy.js` and `style/tokens.css`, ruled by `style/APP-DESIGN-RULES.md`
(design: Robert; process: Jan). The copies here stay byte-identical; change the source first, then mirror it here.
Served at `/wizard-os-home/kit/wizard-ui.css`, `wizard-sheet.js`, `wizard-try-features.js`, `wizard-busy.js` and `wizard-tokens.css`.
`WizardApp` (`core/app-client.js`) swaps an app's vendored kit for this file (`wizard-ui.css`, `wizard-layout.css`, or any
same-origin stylesheet that opens with the kit's own header comment, wizard-ux#2523) and layers the active skin
after the app's own styles, so skins and My skin can restyle `.wz-*`. Hosted, the shell also sends opaque `--wz-panel`
and `--wz-panel-raised`: paint every floating text panel with them (`linear-gradient(<tint>, <tint>), var(--wz-panel)`
for a tint). `tools/app-opaque-check.cjs <app repo>` checks an app's pop-ups the way a box hosts them; run it on an
app pull request that changes a stylesheet or page. `wizard-sheet.js`, `wizard-try-features.js` and `wizard-busy.js` are opt-in: an app that uses
them loads them itself. None of these files is shell CSS/JS and the shell never loads them. Settings uses the generated reset-free `controls.css` and `shell-tokens.css` bridge instead; this reuses the same rules without introducing global resets or `--ink`/`--wz-text` alias cycles.

The [canonical app style guide](https://github.com/humanitylabs-org/wizard-os/blob/main/style/APP-DESIGN-RULES.md) owns all visual decisions. Size/type/panel roles are CSS defaults, not an Appearance message extension. CI runs its changed-line style ratchet; existing app debt warns, new/changed violations fail.

CI consumes the byte-identical canonical scanner/policy distribution in `tools/style/` (pin/hashes in `source.json`). The app gate reads it from trusted public wizard-ux main: a caller-scoped GitHub token cannot read private wizard-os. Refresh with the canonical source sync, never edit policy rules here.
