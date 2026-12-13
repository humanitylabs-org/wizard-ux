# Canonical Android phone release

REUSE: `android-build-thales` source manifests, WOS release signing, aapt2/apksigner audits, shared durable Thales lease, and the existing `qa_phone_release.py` / `qa_upgrade.py` pipeline conventions.
EXTEND: `tools/phone_release.py` adds generic-artifact validation, canonical `phone.json`, draft-only GitHub staging, and `qa_phone_origin_upgrade.py` for real persisted-origin custody.
NEW: no app/runtime capability, UI, origin store, installer, or public feed implementation. The small DEX reader inspects actual encoded BuildConfig static values; it does not infer emptiness from missing strings.

## Source and ownership gates

Use a clean release worktree, and trace the previous APK digest back to its **actual signed build receipt**, not a branch's name. A newer branch with the same version is not necessarily the artifact already installed on phones. Never reset another worker's release branch or merge feature commits into a version-only candidate.

The canonical release keeps the established app ID and signer. Both artifact `ORIGIN` and `HOME_URL` must be empty; `PHOTOS_SERVER` must also be empty. The manifest must contain the placeholder `unconfigured.invalid`. A nonempty origin environment or source Gradle property is refused, including values loaded by the private signing environment.

The Thales shared Gradle home may contain owner-specific `gradle.properties`. The canonical worker sets `-Dgradle.user.home` to a new job-owned directory (higher priority than the runner's `GRADLE_USER_HOME`) and shares **only** the dependency and wrapper caches. It never copies or edits shared properties or init scripts, never sets a blank origin to conceal a configured one, and never edits the private signing environment.

## Prepare, admit, collect

No Gradle, SDK, emulator or signing execution runs on the controller. Set `WIZARD_BUILD_HOST` to the SSH alias of the signing worker for `prepare` and `collect`. Supply the established private WOS signing-env path as an argument; never commit machine paths or credentials.

```sh
python3 tools/phone_release.py prepare \
  --source "$RELEASE_WORKTREE" --output "$PRIVATE_EVIDENCE/build" \
  --signing-env "$PRIVATE_SIGNING_ENV" \
  --previous-apk "$PREVIOUS_SIGNED_APK" --previous-sha256 "$PREVIOUS_SHA256" \
  --notes 'This release pairs on first launch and keeps existing connections.'
```

`prepare` uses `android-build-thales --prepare-only --wait-for-lock`, stages the release tool and origin QA alongside (not inside) the source manifest, and writes `canonical-prepared.json`. Submit its exact `argv` and `cwd` once through the durable heavy worker. Finish the conversational turn on admission; resume from its completion receipt. Do not start a duplicate job or run an untracked SSH build.

The signed worker independently reads aapt2 badging, verifies the APK signature against the pinned established SHA-256 signer, reads BuildConfig directly out of all DEX files, and computes SHA-256 and size from the final bytes. It then exercises those **same** APK bytes on an isolated API35 ARM google_apis emulator.

```sh
python3 tools/phone_release.py collect --job "$REMOTE_JOB" \
  --output "$PRIVATE_EVIDENCE/release" --draft
```

Omit `--draft` for private collection only. Draft staging refuses to overwrite any existing release. It creates `android-v<version>` targeting the 40-hex source commit, reads the release back to check `isDraft` and target, then downloads and hashes both uploaded assets. It never publishes, edits a live pointer, or writes a private box feed.

`phone.json` has precisely these keys: `app`, `versionCode`, `versionName`, `sha256`, `bytes`, `signer`, `asset_url`, `notes`, `min_box_snapshot`, `source_commit`. The default minimum is `0.3.40`. Notes are one plain public sentence. Private origin values are never included.

## Release from CI (off by default, ux#1400)

`.github/workflows/phone-release.yml` does the same release with no step on a personal machine. On every push to `main` that touches `android/` it reads `versionName` from `android/app/build.gradle`; when `android-v<version>` does not exist yet, a Linux runner builds `:app:assembleRelease`, signs it with the WizardOS key from Actions secrets, and runs `python3 tools/phone_release.py ci --publish`. That command applies the same `metadata()` checks as the worker (one signer, `3bf74d0b…d1fd`; empty `ORIGIN`/`HOME_URL`/`PHOTOS_SERVER`; aapt2 and BuildConfig agree; placeholder App Link host), refuses a `versionCode` that does not rise over the last published `phone.json`, refuses to overwrite an existing release, uploads `android-v<version>` as a draft with the APK and `phone.json`, downloads both back and checks their bytes, and only then publishes it as the latest release. A draft left by a failed run stops the next run until someone checks it. Boxes mirror it within the hour and phones update themselves. It can also be started by hand (Actions, Phone release, Run workflow) with optional one-sentence notes.

It stays inert until an admin switches it on:

1. Export the release keystore on the signing host and add these repository secrets: `WOS_KEYSTORE_BASE64` (`base64 -w0` of the keystore file), `WOS_STORE_PASSWORD`, `WOS_KEY_ALIAS`, `WOS_KEY_PASSWORD` (the same values as the private signing env). Never paste them anywhere else.
2. Set the repository variable `WOS_PHONE_CI_RELEASE` to `on`. Remove it (or set anything else) to switch CI releases off again; the Thales path above keeps working either way.

The CI path does not run the emulator upgrade-origin proof below (it needs a rooted test image and the previous owner APK); run that on Thales when a release changes pairing or `ServerSettings`. Pull requests run only the unit fixtures, never the signing job.

## Tester and public lanes (wizard-os#720)

A merge that raises `versionName` still builds, signs and publishes `android-v<version>` automatically, but as a **tester build**: a GitHub prerelease that is never "latest". Boxes mirror only the latest release (`releases/latest`, which GitHub never resolves to a prerelease), and they check the APK's real signer and cap how far `versionCode` may jump (wizard-app-manager#789), so a tester build reaches no box by itself. Testers can install it from the release page.

A tester build becomes **public** through the release train, with no person approving it (Miguel, 21 Nov 2026). Every 6 hours `.github/workflows/phone-promote.yml` runs `python3 tools/phone_release.py promote`, the same rule as WizardOS For everyone (wizard-os `tools/release_train.py promote-soaked`): it takes the newest tester build published **72 hours** or more ago that is newer than the latest release (younger ones wait their turn, older ones are skipped), and it holds (`HELD`) while any issue labelled `release-blocker` is open in the org. It downloads that tester build, checks the APK bytes against its `phone.json`, re-runs the `metadata()` audit on those bytes (one signer, no origin), refuses a `versionCode` that does not rise over the current public release, then marks the release as not a prerelease and latest and reads that back. No rebuild, so boxes get the exact bytes testers ran. Run workflow (Actions, Phone promote) promotes at once when one is due; `python3 tools/phone_release.py promote --check --output <dir>` says what is due without changing anything.

To stop a tester build reaching everyone, open (or label) any org issue `release-blocker`, as for the box train.

Tester builds already published can be promoted by hand with `gh release edit android-v<version> --prerelease=false --latest` if ever needed.

## Google Play (Jan, 10 Dec 2026)

WizardOS is heading to Google Play; during pre-release the sideload channel above keeps running unchanged. Both come
from the same commit:

| | sideload build (debug, release, qanext, qalater) | Google Play build (build type `play`) |
|---|---|---|
| Built with | `:app:assembleRelease` (unchanged) | `:app:bundlePlay` → `app/build/outputs/bundle/play/app-play.aab` |
| Self-updater, APK installer | yes (`android/app/src/sideload`) | no: same-named stubs in `android/app/src/play` (Play's Device and Network Abuse policy forbids updating outside Play) |
| `REQUEST_INSTALL_PACKAGES`, `UPDATE_PACKAGES_WITHOUT_USER_ACTION`, `ENFORCE_UPDATE_OWNERSHIP` | yes (sideload manifest) | removed (`tools:node="remove"`) |
| Android Apps "install" | WizardOS installs the pinned APK | opens the app's Google Play page |
| Settings › update row | the APK updater | "Google Play updates WizardOS · tap to open" |
| versionCode | `versionCode` in `build.gradle` | 1,000,000 + that (Play already holds 1000069) |
| Signed by | WizardOS key `3bf74d0b…d1fd` | the same key: it is both Play's app signing key and its upload key, so a phone moves from sideload to Play without losing anything |

Recording facts the updater used to own (`Updater.recording()` / `takeActive()`, asked by the Wizard switch guard and
the web banner) live in `update/CaptureFence.java`, so both builds answer the same. The inventory sync of Android Apps
is `apps/AppsInventory.java` for the same reason.

**Pipeline.** `phone-release.yml` builds the APK and the unsigned bundle together; `tools/play_bundle_audit.py` reads
the bundle's own bytes (no install permissions in the manifest, no sideload updater classes or feed path in the DEX,
one BuildConfig with build type `play`, empty `ORIGIN`/`HOME_URL`/`PHOTOS_SERVER`, versionCode above 1,000,000). The
`sign` job signs it with jarsigner and checks the certificate is the WizardOS key. The `play` job, the only one in the
`play-release` environment, uploads it to the **internal testing** track with `PLAY_SERVICE_ACCOUNT_JSON` (Google's
Android Publisher API over curl/openssl/jq, no checkout). Internal testers get it without review.

**Production is a button** (Jan and James, 9 Dec 2026): after the device checklist in
[phone-store-release.md](phone-store-release.md), run Actions › Phone store release (`android`, box ticked) or Play
promote on `main` (empty versionCode = the newest internal build; rollout below 1 = staged). A native version rises
only with native code (Native version guard, same doc). It moves that same versionCode to production
and Google reviews it. After 3 clean store releases in a row (device testing found nothing the automated checks
missed), Play joins the 72h train instead.

**Switching it on (admin, once):**

1. Google Cloud: a project with the Google Play Android Developer API enabled and a service account with a JSON key
   (no Cloud roles needed).
2. Play Console › Users and permissions: invite the service account's email; for WizardOS give it *Release apps to
   testing tracks* (and, for Play promote, *Release to production, exclude devices, and use Play App Signing*).
3. GitHub: environment `play-release` limited to `main`, secret `PLAY_SERVICE_ACCOUNT_JSON` = the JSON key; then the
   repository variable `WOS_PLAY_RELEASE=on`. The next `versionName` bump on `main` reaches internal testing.

While the app has never been rolled out anywhere, Play takes only draft releases: the job then uploads a draft and
says so; roll that one out once in Play Console (Test and release › Internal testing).

## Exact upgrade-origin proof

The baseline APK digest is mandatory and the old/new signer is verified before installation. The test:

1. Installs the origin-baked previous **release**, launches MainActivity and reads its real `wizard_server.xml` using root on the isolated test image. It does not seed or restore preferences.
2. Compares the persisted origin with the baseline artifact's encoded `BuildConfig.ORIGIN`.
3. Runs `adb install -r` with the generic signed APK. Reads the same preference file **before launch** and again after launch; requires both values equal the original baked origin.
4. Requires MainActivity, no Connect screen, a live process, no crash buffer exception, the new installed version and Back retaining the app. Captures screenshots, UI XML and activity state.
5. Uninstalls completely, installs the same new APK fresh and requires ConnectActivity plus its rendered Connect title, a live process and no crash.

The receipt records only the origin SHA-256 and equality facts. The original preference XML and screenshots remain **private evidence** because they can expose the paired address. Do not attach that directory to a public PR or release. Copy it back privately with the exact remote build receipt.

## Controller-only regression tests

```sh
python3 -m unittest discover -s tools -p test_canonical_phone_release.py -v
```

These tests use explicitly labeled unit fixtures, never run Gradle, and cover metadata, signer ambiguity, origin refusal, version/source consistency, notes, DEX constants and refusal to overwrite existing releases. They are not a substitute for the signed Thales build and exact-byte emulator proof.

## App Link audit for the first generic release

**Used as an external URL entry mechanism, not needed for native notification or internal shell navigation.** The live source's HTTPS filter explicitly has `android:autoVerify="false"`; it is not a verified App Link deployment. Changing the baked host to the placeholder removes even the owner host's matching URL-handler eligibility. If the owner enabled “Open supported links”, or used a chooser/browser handoff for those URLs, that native entry path is lost. A waiver is needed before promotion; this does not block building or staging a draft.

| Surface | Relevant code | Dependence / effect |
|---|---|---|
| External HTTPS thread and meeting links | `android/app/src/main/AndroidManifest.xml`, MainActivity's VIEW handling | `/wizard-os-home/` and `/mizel-live/` match only the compiled host. Owner-host links tapped outside Wizard now stay in the browser (or fail to offer Wizard); they no longer implicitly open the native app. |
| Chat/session links rendered by the shell | `web/core/chat-kit.js:sessionHtml`, `web/core/deeplink.js`, `web/core/links.js`, `web/core/chats.js`, desktop routing | Relative canonical session links route in the current shell/WebView. No OS App Link resolution. A copied/opened-in-browser version has the external limitation above. |
| Native chat reply notifications | `notify/ReplyWatcher.java:post` | Explicit `MainActivity` plus ACTION_THREAD/EXTRA_THREAD; unaffected. |
| Native meeting recording/problem notifications | `mizel/MeetingRecorderService.java:openMeeting` | HTTPS URL plus explicit `.setClass(...MainActivity.class)`; unaffected by manifest host eligibility. |
| Audio media notification and home-screen app shortcuts | `audio/BackgroundAudioService.java`, `HomeScreenShortcuts.java` | Explicit MainActivity / AppSessionActivity component; unaffected. |
| Recording recovery, shares, Everywhere, Photos, updates and app installs | `recording/RecorderService.java`, `share/ShareNotifier.java`, `everywhere/EverywhereService.java:openApp`, `photos/BackupWorker.java`, `update/Updater.java`, `apps/AppsInstaller.java` | All notification app-open intents name MainActivity explicitly; install confirmation uses the system installer intent. No owner-host matching dependency. |
| Screen selection Ask Wizard | `everywhere/ScreenMode.java:ask` | Explicit MainActivity ACTION_SHARE; unaffected. |
| Open in browser / chooser | `MainActivity.java:openBrowser` / external fallback | Prefers the browser component; fallback implicit owner-host URLs lose Wizard eligibility, as with external links. Play Store URLs in AppsBridge are unrelated hosts. |
| Screen search “open external” | `everywhere/ScreenMode.java:openExternal` | Implicit ACTION_VIEW; an owner-host thread/meeting URL loses its app-handler route and opens in browser. Ordinary other web URLs unaffected. |
| Web scheduled-reminder notifications | `web/core/scheduled-reminders.js` | onclick focuses existing window and calls internal deep-link routing; no App Link requirement. |
| Phone setup / QR | `web/setup/setup.js`, ConnectActivity, manifest `wizard://connect` filter | QR/pair action uses the separate custom scheme; unchanged. Service emits a shell URL / origin, not a package-specific verified App Link. Browser shell remains reachable. |
| Agent Service | `server/phone-setup.mjs`, source-wide notification/assetlinks searches | Supplies shell origin/URL and setup state. No assetlinks publisher, verified-link dependency, browser push notificationclick handler, or app-opening HTTPS notification emitter found in the audited service tree. |

Preserved pairing solves authenticated WebView routing but cannot add a manifest host at runtime. A future shared public host and assetlinks deployment is separate work; do not add one to this version-only release. Browser authentication/cookies may differ from the native shell, and opening an affected link in the browser does not activate native-only controls there.
