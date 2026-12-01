/* Desktop keys refresh (wizard-ux issue 2227): run by the desktop shell itself (desktop/desktop-pickany.js keys,
 * desktop/desktop-keys.js guide, desktop/desktop-steps.js ⌥[ ], desktop/desktop-lists.js Ready, desktop/desktop-twin.js
 * title bars), which read this switch. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
