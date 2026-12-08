/* Short app names in app lists (wizard-ux issue 2621): read by web/core/apps.js (WizCore.listName), which the app
 * lists and navigation call for an app's label. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
