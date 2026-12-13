# Phone apps in the stores: version guard, test tracks and the send-to-store button

Proposed by Jan, approved by James on 9 Dec 2026 (wizard-ux#2666). No phone release comes from someone's laptop:
GitHub Actions uploads every new native version to the stores' internal test tracks, and going public in the stores
stays a button a person presses after trying that build on a real phone.

## Native versions move only with native code

Both apps are thin web views over the box's `/wizard-os-home/`, so shell UI changes reach phones through box
updates. Bump the Android `versionName`/`versionCode` (`android/app/build.gradle`) or the iOS `MARKETING_VERSION`
(`ios/native/App/App.xcodeproj/project.pbxproj`) only in a pull request that also changes the native app itself:
`android/**` for Android; `ios/native/**`, `ios/www/**`, `ios/capacitor.config.json` or `ios/package*.json` for
iOS (a README next to the app does not count). The **Native version guard** check
(`.github/workflows/native-version-guard.yml`, `tools/native_version_guard.py check`, compared with the merge base)
fails a pull request that bumps a native version without such a change.

## The automatic test lanes (Jan's)

| Lane | Starts when | Where it is described |
|---|---|---|
| Android sideload (published as the latest release for everyone at once, no tester prerelease) + Google Play internal testing | a new `versionName` on main (`phone-release.yml`; its `play` job uploads the bundle once `WOS_PLAY_RELEASE=on`) | [phone-canonical-release.md](phone-canonical-release.md), "Google Play" |
| TestFlight, internal testers | a new `MARKETING_VERSION` on main (`ios-release.yml`, `fastlane ci_beta`, once `WOS_IOS_RELEASE=on`) | [ios/README.md](../ios/README.md), "From CI" |

Their secrets live in the `play-release` and `ios-release` environments (main only), as those docs list.

## Store releases stay manual: Phone store release

Actions → **Phone store release** → Run workflow on `main` (`.github/workflows/phone-store-release.yml`). Pick
`android` or `ios` and tick the device checklist box; the run refuses an unticked box or a branch other than main.

- **android**: runs Play promote's own job (`play-promote.yml`, called as a reusable workflow; no second Play
  client). It moves a versionCode from internal testing to Play production (empty = the newest internal build;
  rollout below 1 = staged). Google reviews it before owners get it. Actions → Play promote still works on its own.
- **ios**: `fastlane store` (`ios/fastlane/Fastfile`) in the `ios-release` environment with only the App Store
  Connect key (`ASC_KEY_P8`, `ASC_KEY_ID`, `ASC_ISSUER_ID`). It submits the newest TestFlight build of the version
  (empty = `MARKETING_VERSION` on main) to App Store review, with no new binary. After Apple approves it, it is
  released as the version's release setting in App Store Connect says (automatic unless someone changed it there).
  No TestFlight build of that version = it stops. The App Store Connect key needs a role that may submit for review
  (App Manager or Admin).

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
and the App Store join the automatic release train the Mac app and the sideload APK already use, and this button
goes.
