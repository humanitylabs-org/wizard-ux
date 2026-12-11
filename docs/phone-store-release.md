# Phone apps in the stores: Play internal testing, TestFlight, store releases

Proposed by Jan, approved by James on 9 Dec 2026 (wizard-ux#2666). No phone release comes from someone's laptop:
GitHub Actions builds and uploads to the stores' internal test tracks on every native version bump on main. Going
public in the stores stays a button a person presses after trying the build on a real phone.

## Native versions move only with native code

Both apps are thin web views over the box's `/wizard-os-home/`, so shell UI changes reach phones through box
updates. Bump the Android `versionName`/`versionCode` (`android/app/build.gradle`) or the iOS `MARKETING_VERSION`
(`ios/native/App/App.xcodeproj/project.pbxproj`) only in a pull request that also changes the native app itself:
`android/**` for Android; `ios/native/**`, `ios/www/**`, `ios/capacitor.config.json` or `ios/package*.json` for
iOS (a README next to the app does not count). The **Native version guard** check
(`.github/workflows/native-version-guard.yml`, `tools/native_version_guard.py check`) fails a pull request that
bumps a native version without such a change.

## The automatic lanes

| Lane | Starts when | Workflow | Goes to |
|---|---|---|---|
| Android sideload (unchanged) | a new `versionName` on main with an `android/**` change | `phone-release.yml`, then `phone-promote.yml` after 72h | `android-v<version>` GitHub release that boxes mirror |
| Play internal testing | each Phone release run that published `android-v<version>` from its own commit | `play-internal.yml` | Play internal testing track of `ai.wizards.os` (Play app 4974663473316638754) |
| TestFlight internal | a push to main that raises `MARKETING_VERSION` together with a native iOS change | `ios-testflight.yml` (hosted `macos-15`, `fastlane beta`) | TestFlight, internal testers only (`distribute_external: false`) |

`play-internal.yml` keeps `phone-release.yml`'s split (ux#1551, wizard-os#680): Gradle builds the unsigned AAB with
no secrets; `sign-bundle` signs it with `jarsigner` in the `phone-release` environment and runs no project code;
`upload` runs `tools/play_publish.py upload` in the `play-store` environment with only the Play service account. A
versionCode Play already has is a no-op, so a rerun is safe. **Run workflow** on main with a version sends a tester
build that is already published (for example one released before the secrets were added). On a Play app that was never published, Play accepts
only draft releases: the upload then lands as a draft on the internal track, and someone rolls it out once in Play
Console.

`ios-testflight.yml`'s **Run workflow** on main uploads the current iOS version by hand (a new TestFlight build
number, the same version).

## Secrets an admin adds (never in the repo)

Each lane warns and skips until its secrets exist, so nothing fails before then. Restrict both new environments to
`main` (Settings → Environments → Deployment branches).

| Environment | Secret | What |
|---|---|---|
| `play-store` | `PLAY_SERVICE_ACCOUNT_JSON` | the whole JSON key of a Google Cloud service account invited in Play Console with release rights for the app |
| `phone-release` (optional) | `PLAY_UPLOAD_KEYSTORE_BASE64`, `PLAY_UPLOAD_STORE_PASSWORD`, `PLAY_UPLOAD_KEY_ALIAS`, `PLAY_UPLOAD_KEY_PASSWORD` | Play's upload key, only if it is not the WOS release key; without them the AAB is signed with the existing `WOS_*` key |

Play accepts only bundles signed with the upload key registered for the app (Play Console → Test and release →
App integrity). If that is not the WOS release key, add the `PLAY_UPLOAD_*` secrets: without them the AAB is signed
with the WOS key and Play rejects the upload with a signature error.
| `ios-release` | `ASC_KEY_P8`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `APPLE_DEVELOPMENT_TEAM` | the App Store Connect API key (`.p8` contents, role Admin for cloud signing), its IDs, and the Apple team ID |

## Store releases stay manual

Actions → **Phone store release** → Run workflow on main (`phone-store-release.yml`): pick `android` or `ios`, give
the version testers had and tick the device checklist box. Android promotes that internal-track release to Play
production (the same bytes). iOS submits the newest TestFlight build of that version to App Store review and
releases it once Apple approves.

### Device checklist (before pressing the button)

Install the exact build from Play internal testing or TestFlight on a real phone, then check what can break a thin
client:

1. Connect by QR code: scan Setup's code on a fresh install; the home screen opens.
2. Connect by address: type the Wizard's HTTPS address instead; it connects.
3. Microphone: dictate or record in chat; the permission prompt appears once and sound arrives.
4. Push notifications: a message from the Wizard shows as a push notification with the app closed; tapping it opens
   the right chat.
5. Music and Podcasts player on the lock screen: start playback, lock the phone; the lock screen controls play,
   pause and skip.
6. Back: the system Back gesture/button goes back inside the app and never closes it by surprise.
7. Tailscale: with Wi-Fi off (mobile data), the app reaches the box over Tailscale.

## Exit rule (recorded, not automated)

After three store releases in a row where device testing found nothing the automated checks missed, Play production
and the App Store join the 72h release train the Mac app and the sideload APK already use, and this button goes.

## Open point: Play signing

Play re-signs with its own app-signing key, so Play installs and sideloaded APK installs have different signatures
and people can't switch between them without uninstalling. For now Play internal testing is a separate tester
channel and the sideload APK stays the main Android channel. Which one becomes the main Android channel gets decided
before the first Play production release: flag it then.
