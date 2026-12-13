export default function setup(api) {
  // Read by core/app-services.js (WizardApp.menu, wizard-ux issue 2854) and app-appspanel.js: the Messages tile opens the
  // app's own menu; nothing runs here.
  return () => {};
}
