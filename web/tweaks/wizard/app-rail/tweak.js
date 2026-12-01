/* App rail on the left (wizard-ux issue 2237): run by the desktop shell itself (core/experience.js wears Desks and marks
 * html[data-app-rail]; desktop/desktop-apprail.js draws the rail and the split view). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
