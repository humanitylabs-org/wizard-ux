/* Phone bar in a narrow window (wizard-ux issue 2238): layouts/ai-apps/desktop-phonebar.js reads this switch and draws
 * the phone's bar with core/phone-bar.js; tweak.css holds the look. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
