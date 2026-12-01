/* Choose what buzzes your phone (wizard-os issue 1197): read by web/core/notif-bell.js (the phone levels and the
 * On your phone group in Settings › Notifications), web/core/android-relay.js (copies the switch to the Android app),
 * and web/device.js / notif-bell.js (who hands a chat's reply to the box). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
