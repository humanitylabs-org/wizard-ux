/* Messenger always in Recent (wizard-ux issue 2325): the phone's app menu (web/app-appspanel.js) adds the row while this
 * switch is on; tweak.css only fits its row. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
