/* Centred top dock (wizard-ux issue 2228): core/experience.js (one dock place: dials.docks is
 * ['top']), core/settings.js, desktop/desktop-steps.js and core/skin-host-host.js read this switch; tweak.css lays out
 * the bar. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
