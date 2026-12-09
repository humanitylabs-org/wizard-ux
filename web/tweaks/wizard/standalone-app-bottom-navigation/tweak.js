/* Bottom bar in apps on their own icon (wizard-ux issue 2648): read by core/single-app-session.js (draws the bar) and
 * core/app-services.js (hands it the app's tabs) while the switch is on. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
