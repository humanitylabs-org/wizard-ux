/* Full screen with a visible Exit (wizard-ux issue 2300): web/app-pinch.js adds the top capsule and the bottom hint and drives
 * them only while this switch is on; web/app.js shows the hint instead of the toast; tweak.css draws them. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
