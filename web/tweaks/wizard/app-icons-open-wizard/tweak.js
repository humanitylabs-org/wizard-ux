/* App icons open in Wizard (wizard-ux issue 2713): read by web/core/home-screen-policy.js (an app's icon lands in the
 * full shell at ?open=<id>, or the Android app hands it to its main Wizard) and web/core/android-relay.js (no app's own
 * window). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
