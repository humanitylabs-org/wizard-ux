/* Messenger on every new Wizard (wizard-app-manager issue 1281): a box-side switch. The App Manager
 * (wam/fresh_apps.py) installs Messenger once while it is on. Nothing on screen changes. */
export default function setup(api) {
  // Box-side switch: the App Manager (wizard-app-manager wam/fresh_apps.py) reads it; nothing runs here.
  return () => {};
}
