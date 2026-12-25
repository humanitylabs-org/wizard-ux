#!/usr/bin/env bash
# Android emulator smoke (CI): install the debug APK, launch MainActivity, prove it runs without crashing and that
# a native first screen takes over. CI builds carry no owner origin, so MainActivity hands off to Connect
# (first run: the welcome, "I have a Wizard" / "I don't have one yet"). A build with an origin that does not
# resolve shows the native reach screen instead; both are accepted. Then one Back press must leave WizardOS on its
# screen (Back is always a step inside WizardOS, never an exit; ux#3015 checks this on Android 16 too).
# Usage: tools/android_emulator_smoke.sh <apk> <out-dir>
set -euo pipefail
APK="$1"; OUT="$2"
PKG=ai.wizards.os.qa
mkdir -p "$OUT"
fail() { echo "SMOKE FAIL: $*"; echo "SMOKE FAIL: $*" >> "$OUT/result.txt"; exit 1; }

adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
adb shell input keyevent 82 || true   # wake / dismiss keyguard

echo "== install"
adb install -r -g "$APK" | tee "$OUT/install.txt"
adb shell pm path "$PKG" | grep -q package: || fail "$PKG not installed"

adb logcat -c || true
echo "== launch"
adb shell am start -W -n "$PKG/ai.wizards.os.MainActivity" | tee "$OUT/am-start.txt"
grep -q 'Status: ok' "$OUT/am-start.txt" || fail "am start did not report Status: ok"

# Wait for Connect (no origin) or the reach screen (or a painted page); ReachPolicy gives up at 10s.
state=""
for _ in $(seq 1 45); do
  if adb shell dumpsys activity activities | grep -E 'topResumedActivity' | grep -q "$PKG/ai.wizards.os.ConnectActivity"; then
    state="connect"; break
  fi
  line="$(adb logcat -d -s WizardOSReach:I | grep -E 'WizardOSReach.*(offline|reached)' | tail -1 || true)"
  if [ -n "$line" ]; then state="$line"; break; fi
  sleep 1
done
sleep 3   # let it settle, then check it is still alive

adb logcat -d > "$OUT/logcat.txt" || true
adb logcat -d -b crash > "$OUT/logcat-crash.txt" || true
dump_ui() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 || true
}
dump_ui
# Fresh CI emulators sometimes show another app's "isn't responding" dialog (Pixel Launcher during boot) on top
# of ours. Dismiss it with Wait and look again; an ANR dialog for WizardOS itself still fails below.
for _ in 1 2 3; do
  grep -q "isn't responding" "$OUT/ui.xml" 2>/dev/null || break
  grep -q "WizardOS isn't responding" "$OUT/ui.xml" && fail "WizardOS isn't responding (ANR dialog)"
  echo "dismissing a system ANR dialog: $(grep -o "text=\"[^\"]*isn't responding\"" "$OUT/ui.xml" | head -1)"
  cp "$OUT/ui.xml" "$OUT/ui-anr-dialog.xml"
  b="$(grep -o 'text="Wait"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' "$OUT/ui.xml" | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | head -1)"
  [ -n "$b" ] || break
  set -- $(echo "$b" | tr '[],' '   ')
  adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 ))
  sleep 2; dump_ui
done
adb exec-out screencap -p > "$OUT/screen.png" || true

back_stays() {
  adb shell input keyevent 4
  sleep 3
  adb shell dumpsys activity activities | grep -E 'topResumedActivity' | tee "$OUT/resumed-after-back.txt"
  grep -q "$PKG/" "$OUT/resumed-after-back.txt" || fail "Back left WizardOS (see resumed-after-back.txt)"
  adb shell pidof "$PKG" >/dev/null || fail "$PKG process is not running after Back"
  echo "Back stays inside WizardOS"
}

# A chat held in the real shell shows its preview card, 20 holds of 20, at two short Touch and hold delays (wizard-ux
# issue 3181; the default delay runs in RowHoldScenario). The WebView reads the delay once per process, so each is its
# own run. Leaves the app freshly installed, as it found it.
row_peek() {
  local tests="android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk" ms was log
  [ -f "$tests" ] || { echo "row peek: no test APK built, skipped"; return 0; }
  adb install -r -g -t "$tests" >/dev/null
  # The whole shell is heavier than the other tests' pages: raster it on the CPU, not on the emulator's software GPU.
  adb shell "echo '_ --disable-gpu-rasterization' > /data/local/tmp/webview-command-line" || true
  was="$(adb shell settings get secure long_press_timeout | tr -d '\r')"
  for ms in 300 250; do
    adb shell settings put secure long_press_timeout "$ms"
    adb shell am force-stop "$PKG"
    adb shell pm clear "$PKG" >/dev/null
    sleep 12   # Android ends the cleared app's old window up to 10 s later, and would take a run started before that with it
    adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
    adb logcat -c || true
    adb logcat > "$OUT/row-peek-$ms-logcat.txt" 2>/dev/null & log=$!   # as it goes: a dead emulator leaves its last lines
    adb shell am instrument -w -e class ai.wizards.os.RowPeekShellTest -e longPressMs "$ms" "$PKG.test/androidx.test.runner.AndroidJUnitRunner" | tee "$OUT/row-peek-$ms.txt" || true
    kill "$log" 2>/dev/null || true
    grep RowPeekShell "$OUT/row-peek-$ms-logcat.txt" | cut -c1-600 || true
    if ! grep -q '^OK (1 test)' "$OUT/row-peek-$ms.txt"; then
      adb exec-out screencap -p > "$OUT/row-peek-$ms.png" || true
      fail "a held chat did not always show its card (Touch and hold delay $ms ms)"
    fi
    echo "row peek: 20 of 20 holds show the card at Touch and hold delay $ms ms" | tee -a "$OUT/row-peek.txt"
  done
  if [ "$was" = null ] || [ -z "$was" ]; then adb shell settings delete secure long_press_timeout; else adb shell settings put secure long_press_timeout "$was"; fi
  adb shell rm -f /data/local/tmp/webview-command-line || true
  adb uninstall "$PKG.test" >/dev/null || true
  adb uninstall "$PKG" >/dev/null || true
  adb install -r -g "$APK" >/dev/null
}

echo "== assertions"
if grep -q "Process: ai\.wizards\.os" "$OUT/logcat-crash.txt"; then
  grep -A30 'FATAL EXCEPTION' "$OUT/logcat-crash.txt" | head -60
  fail "crash buffer has a crash from ai.wizards.os"
fi
if grep -A2 'FATAL EXCEPTION' "$OUT/logcat.txt" | grep -q "ai\.wizards\.os"; then
  grep -A30 'FATAL EXCEPTION' "$OUT/logcat.txt" | head -60
  fail "logcat has a FATAL EXCEPTION from ai.wizards.os"
fi
grep -q "ANR in $PKG" "$OUT/logcat.txt" && fail "ANR in $PKG"
adb shell pidof "$PKG" >/dev/null || fail "$PKG process is not running after launch"
adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' | tee "$OUT/resumed.txt"
[ -n "$state" ] || fail "neither Connect nor a WizardOSReach offline/reached log within 45s"
if [ "$state" = connect ]; then
  grep -q "$PKG/ai.wizards.os.ConnectActivity" "$OUT/resumed.txt" || fail "Connect is not the resumed activity"
  grep -q 'Welcome to Wizard' "$OUT/ui.xml" || fail "First-run welcome is not on screen (see ui.xml)"
  grep -q 'I have a Wizard' "$OUT/ui.xml" || fail "First-run welcome has no I have a Wizard button"
  grep -q "I don't have one yet" "$OUT/ui.xml" || grep -q "I don&apos;t have one yet" "$OUT/ui.xml" || fail "First-run welcome has no I don't have one yet button"
  echo "native Connect screen is showing"
  back_stays
  grep -q "$PKG/ai.wizards.os.ConnectActivity" "$OUT/resumed-after-back.txt" || fail "Back moved off Connect"
  row_peek
  echo "SMOKE OK: installed, launched, alive, no crash; no origin -> Connect; Back stays; held chats show their card" | tee "$OUT/result.txt"
  exit 0
fi
grep -q "$PKG/ai.wizards.os.MainActivity" "$OUT/resumed.txt" || fail "MainActivity is not the resumed activity"
echo "reach log: $state"
if echo "$state" | grep -q offline; then
  grep -qE "Tailscale is off|Can&apos;t reach your Wizard|Can't reach your Wizard|You&apos;re offline|You're offline" "$OUT/ui.xml" \
    || fail "reach screen logged offline but its title is not on screen (see ui.xml)"
  grep -q 'Try again' "$OUT/ui.xml" || fail "reach screen has no Try again button on screen"
  echo "native reach screen is showing"
fi
back_stays
row_peek
echo "SMOKE OK: installed, launched, alive, no crash; $state; Back stays; held chats show their card" | tee "$OUT/result.txt"
