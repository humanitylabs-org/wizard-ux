/* Same header in every app (wizard-os issue 1205): read by web/core/single-app-session.js (the header of an app opened
 * from its own home-screen icon) and by Messenger (wizard-messenger static/unified.js: no title of its own under this
 * header, its buttons as Search and ⋯). The look is tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
