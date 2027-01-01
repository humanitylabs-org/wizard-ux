/* Set up an external drive (wizard-os#1949). The card and its confirmation are core (web/core/external-drive.js) and show
 * while this switch is on; the App Manager (wam/external_drive.py) reads the same switch and does nothing while it is off. */
export default function setup(api) {
  return () => {};
}
