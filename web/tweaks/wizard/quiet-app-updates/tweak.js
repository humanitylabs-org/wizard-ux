export default function setup(api) {
  // Box-side switch: the App Manager (wizard-app-manager wam/app_updates.py, issue 1618) sends no Notifications item for
  // app updates that worked, and web/core/os-updates.js lists them under Settings > About & updates as Recently updated.
  return () => {};
}
