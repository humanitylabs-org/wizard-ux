/* Safe mode's sign (wizard-ux#3469). Safe mode loads no switch code, so the line is core (core/web-update.js readSafe)
 * and reads the owner's saved choice; a normal page has nothing to draw. */
export default function setup(api) {
  return () => {};
}
