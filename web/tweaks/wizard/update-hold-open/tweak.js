/* Open the app that holds an update (wizard-ux issue 2192): core/web-update.js adds the Open <app> button and the app's
 * own hold reason while this switch is on; tweak.css styles the button. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
