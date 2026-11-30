/* Links wait for a tap (wizard-ux issue 2131): read by web/core/bound-view.js (peekOn: the view a reply links to waits
 * on a card instead of opening beside the thread) and drawn by its peekCard on the desktop shell. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
