/* Updates bring approved Hermes (wizard-app-manager issue 1185): a box-side switch. The App Manager
 * (wam/hermes_promotion.py) moves the hermes-agent app on WizardOS updates while it is on. Nothing on screen changes. */
export default function setup(api) {
  // Box-side switch: the App Manager (wizard-app-manager wam/hermes_promotion.py) reads it; nothing runs here.
  return () => {};
}
