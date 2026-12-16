/* Paused reply capsule (humanitylabs-org/wizard-ux#3055): the phone shell (app-arc.js) makes the capsule and the scrim
 * and reads this switch itself; the look is all in tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
