/* Links open in Apps (wizard-ux issue 2197): read by the phone shell (web/app-linkdesk.js, app-search.js, app-bound.js and
 * app-back.js), which open a tapped link's app in the Apps section instead of a review desk. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
