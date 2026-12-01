/* Menu points at its slot (wizard-ux issue 2272): the phone shell measures the slot (core/phone-bar.js point(), called
 * by app-appspanel.js and app-chatsswitch.js while this switch is on); tweak.css draws the pointer. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
