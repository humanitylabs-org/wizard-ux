/* Dock position and pinned chats (wizard-ux issue 2147): run by the desktop shell itself (core/experience.js,
 * core/settings.js, desktop/desktop-twin.js, desktop/desktop-steps.js), which read this switch. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
